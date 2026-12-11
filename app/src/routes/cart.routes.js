
const express = require("express");
const pool = require("../config/database");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const router = express.Router();

// Get the authenticated customer's cart
router.get(
    "/",
    requireAuth,
    requireRole("CUSTOMER"),
    async (req, res) => {
        try {
            const [carts] = await pool.execute(
                `SELECT cart_id
                 FROM CARTS
                 WHERE customer_id = ?
                 LIMIT 1`,
                [req.session.user.user_id]
            );

            if (carts.length === 0) {
                return res.status(200).json({
                    success: true,
                    cart: {
                        cart_id: null,
                        items: [],
                        total_items: 0,
                        subtotal: 0
                    }
                });
            }

            const [items] = await pool.execute(
                `SELECT
                    ci.product_id,
                    p.product_name,
                    p.price,
                    p.stock_quantity,
                    p.product_status,
                    c.category_name,
                    ci.quantity,
                    (p.price * ci.quantity) AS line_total,
                    ci.added_at
                 FROM CART_ITEMS ci
                 INNER JOIN PRODUCTS p
                    ON ci.product_id = p.product_id
                 INNER JOIN CATEGORIES c
                    ON p.category_id = c.category_id
                 WHERE ci.cart_id = ?
                 ORDER BY ci.added_at DESC`,
                [carts[0].cart_id]
            );

            const subtotal = items.reduce(
                (sum, item) => sum + Number(item.line_total),
                0
            );

            const totalItems = items.reduce(
                (sum, item) => sum + item.quantity,
                0
            );

            return res.status(200).json({
                success: true,
                cart: {
                    cart_id: carts[0].cart_id,
                    items,
                    total_items: totalItems,
                    subtotal: Number(subtotal.toFixed(2))
                }
            });
        } catch (error) {
            console.error("Get cart error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve cart"
            });
        }
    }
);

// Add a product to the authenticated customer's cart
router.post(
    "/items",
    requireAuth,
    requireRole("CUSTOMER"),
    async (req, res) => {
        const productId = Number(req.body.product_id);
        const quantity = req.body.quantity;

        if (!Number.isSafeInteger(productId) || productId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID"
            });
        }

        if (!Number.isSafeInteger(quantity) || quantity <= 0) {
            return res.status(400).json({
                success: false,
                message: "Quantity must be a positive integer"
            });
        }

        let connection;

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            const [products] = await connection.execute(
                `SELECT
                    p.product_id,
                    p.product_name,
                    p.price,
                    p.stock_quantity,
                    p.product_status,
                    c.is_active AS category_active,
                    v.approval_status,
                    u.is_active AS vendor_active
                 FROM PRODUCTS p
                 INNER JOIN CATEGORIES c
                    ON p.category_id = c.category_id
                 INNER JOIN VENDORS v
                    ON p.vendor_id = v.vendor_id
                 INNER JOIN USERS u
                    ON v.user_id = u.user_id
                 WHERE p.product_id = ?
                 FOR UPDATE`,
                [productId]
            );

            if (products.length === 0) {
                await connection.rollback();

                return res.status(404).json({
                    success: false,
                    message: "Product not found"
                });
            }

            const product = products[0];

            if (
                product.product_status !== "PUBLISHED" ||
                product.category_active !== 1 ||
                product.approval_status !== "APPROVED" ||
                product.vendor_active !== 1
            ) {
                await connection.rollback();

                return res.status(409).json({
                    success: false,
                    message: "This product is not available for purchase"
                });
            }

            if (product.stock_quantity < quantity) {
                await connection.rollback();

                return res.status(409).json({
                    success: false,
                    message: "Requested quantity exceeds available stock",
                    available_stock: product.stock_quantity
                });
            }

            await connection.execute(
                `INSERT INTO CARTS (customer_id)
                 VALUES (?)
                 ON DUPLICATE KEY UPDATE
                    cart_id = LAST_INSERT_ID(cart_id)`,
                [req.session.user.user_id]
            );

            const cartIdResult = await connection.execute(
                `SELECT cart_id
                 FROM CARTS
                 WHERE customer_id = ?
                 FOR UPDATE`,
                [req.session.user.user_id]
            );

            const cartId = cartIdResult[0][0].cart_id;

            const [existingItems] = await connection.execute(
                `SELECT quantity
                 FROM CART_ITEMS
                 WHERE cart_id = ? AND product_id = ?
                 FOR UPDATE`,
                [cartId, productId]
            );

            const currentQuantity =
                existingItems.length > 0 ? existingItems[0].quantity : 0;

            const newQuantity = currentQuantity + quantity;

            if (newQuantity > product.stock_quantity) {
                await connection.rollback();

                return res.status(409).json({
                    success: false,
                    message: "Total cart quantity exceeds available stock",
                    available_stock: product.stock_quantity,
                    current_quantity: currentQuantity
                });
            }

            if (existingItems.length > 0) {
                await connection.execute(
                    `UPDATE CART_ITEMS
                     SET quantity = ?
                     WHERE cart_id = ? AND product_id = ?`,
                    [newQuantity, cartId, productId]
                );
            } else {
                await connection.execute(
                    `INSERT INTO CART_ITEMS
                        (cart_id, product_id, quantity)
                     VALUES (?, ?, ?)`,
                    [cartId, productId, quantity]
                );
            }

            await connection.commit();

            return res.status(201).json({
                success: true,
                message: "Product added to cart successfully",
                cart_item: {
                    product_id: productId,
                    product_name: product.product_name,
                    price: Number(product.price),
                    quantity: newQuantity
                }
            });
        } catch (error) {
            if (connection) {
                await connection.rollback();
            }

            console.error("Add to cart error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to add product to cart"
            });
        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);

// Update the quantity of a product in the customer's cart
router.patch(
    "/items/:productId",
    requireAuth,
    requireRole("CUSTOMER"),
    async (req, res) => {
        const productId = Number(req.params.productId);
        const quantity = req.body.quantity;

        if (!Number.isSafeInteger(productId) || productId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID"
            });
        }

        if (!Number.isSafeInteger(quantity) || quantity <= 0) {
            return res.status(400).json({
                success: false,
                message: "Quantity must be a positive integer"
            });
        }

        let connection;

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            const [carts] = await connection.execute(
                `SELECT cart_id
                 FROM CARTS
                 WHERE customer_id = ?
                 FOR UPDATE`,
                [req.session.user.user_id]
            );

            if (carts.length === 0) {
                await connection.rollback();

                return res.status(404).json({
                    success: false,
                    message: "Cart not found"
                });
            }

            const cartId = carts[0].cart_id;

            const [items] = await connection.execute(
                `SELECT cart_item_id
                 FROM CART_ITEMS
                 WHERE cart_id = ? AND product_id = ?
                 FOR UPDATE`,
                [cartId, productId]
            );

            if (items.length === 0) {
                await connection.rollback();

                return res.status(404).json({
                    success: false,
                    message: "Product is not in your cart"
                });
            }

            const [products] = await connection.execute(
                `SELECT
                    p.stock_quantity,
                    p.product_status,
                    c.is_active AS category_active,
                    v.approval_status,
                    u.is_active AS vendor_active
                 FROM PRODUCTS p
                 INNER JOIN CATEGORIES c
                    ON p.category_id = c.category_id
                 INNER JOIN VENDORS v
                    ON p.vendor_id = v.vendor_id
                 INNER JOIN USERS u
                    ON v.user_id = u.user_id
                 WHERE p.product_id = ?
                 FOR UPDATE`,
                [productId]
            );

            if (
                products.length === 0 ||
                products[0].product_status !== "PUBLISHED" ||
                products[0].category_active !== 1 ||
                products[0].approval_status !== "APPROVED" ||
                products[0].vendor_active !== 1
            ) {
                await connection.rollback();

                return res.status(409).json({
                    success: false,
                    message: "This product is no longer available"
                });
            }

            if (quantity > products[0].stock_quantity) {
                await connection.rollback();

                return res.status(409).json({
                    success: false,
                    message: "Requested quantity exceeds available stock",
                    available_stock: products[0].stock_quantity
                });
            }

            await connection.execute(
                `UPDATE CART_ITEMS
                 SET quantity = ?
                 WHERE cart_id = ? AND product_id = ?`,
                [quantity, cartId, productId]
            );

            await connection.commit();

            return res.status(200).json({
                success: true,
                message: "Cart quantity updated successfully",
                product_id: productId,
                quantity
            });
        } catch (error) {
            if (connection) {
                await connection.rollback();
            }

            console.error("Update cart error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to update cart"
            });
        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);

// Remove one product from the customer's cart
router.delete(
    "/items/:productId",
    requireAuth,
    requireRole("CUSTOMER"),
    async (req, res) => {
        const productId = Number(req.params.productId);

        if (!Number.isSafeInteger(productId) || productId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID"
            });
        }

        try {
            const [result] = await pool.execute(
                `DELETE ci
                 FROM CART_ITEMS ci
                 INNER JOIN CARTS c
                    ON ci.cart_id = c.cart_id
                 WHERE c.customer_id = ?
                   AND ci.product_id = ?`,
                [req.session.user.user_id, productId]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Product is not in your cart"
                });
            }

            return res.status(200).json({
                success: true,
                message: "Product removed from cart successfully"
            });
        } catch (error) {
            console.error("Remove cart item error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to remove product from cart"
            });
        }
    }
);

// Clear the authenticated customer's cart
router.delete(
    "/",
    requireAuth,
    requireRole("CUSTOMER"),
    async (req, res) => {
        try {
            const [result] = await pool.execute(
                `DELETE ci
                 FROM CART_ITEMS ci
                 INNER JOIN CARTS c
                    ON ci.cart_id = c.cart_id
                 WHERE c.customer_id = ?`,
                [req.session.user.user_id]
            );

            return res.status(200).json({
                success: true,
                message: "Cart cleared successfully",
                removed_items: result.affectedRows
            });
        } catch (error) {
            console.error("Clear cart error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to clear cart"
            });
        }
    }
);

module.exports = router;
