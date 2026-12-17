
const express = require("express");
const crypto = require("crypto");
const pool = require("../config/database");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const router = express.Router();
async function logIdorAttempt(req, id) {
    try {
        await pool.execute("INSERT INTO SECURITY_EVENTS (user_id,event_type,severity,source_ip,description,endpoint) VALUES (?,?,?,?,?,?)", [req.session?.user?.user_id || null,"IDOR_ATTEMPT","HIGH",req.ip,"Unauthorized order access attempt: "+id,req.originalUrl]);
    } catch (e) { console.error("IDOR log failed:",e.message); }
}

const PAYMENT_CURRENCY = process.env.PAYMENT_CURRENCY || "JOD";
const PAYMENT_PROVIDER = "PayLab";

function validateShippingAddress(address) {
    if (!address || typeof address !== "object" || Array.isArray(address)) {
        return "Shipping address is required.";
    }

    const fields = {
        recipient_name: { min: 2, max: 150 },
        phone: { min: 1, max: 30 },
        address_line: { min: 5, max: 500 },
        city: { min: 1, max: 100 },
        country: { min: 1, max: 100 }
    };

    const normalized = {};

    for (const [field, limits] of Object.entries(fields)) {
        if (typeof address[field] !== "string") {
            return `${field} must be a string.`;
        }

        const value = address[field].trim();

        if (value.length < limits.min || value.length > limits.max) {
            return `${field} must contain between ${limits.min} and ${limits.max} characters.`;
        }

        normalized[field] = value;
    }

    return normalized;
}

function toCents(value) {
    const amount = String(value);

    if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
        throw new Error("INVALID_MONEY_VALUE");
    }

    const [whole, fraction = ""] = amount.split(".");
    return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}

/*
 * Create an order from the authenticated customer's cart.
 */
router.post(
    "/",
    requireAuth,
    requireRole("CUSTOMER"),
    async (req, res) => {
        const body = req.body || {};

        const shippingAddress = validateShippingAddress(
            body.shipping_address
        );

        if (typeof shippingAddress === "string") {
            return res.status(400).json({
                success: false,
                message: shippingAddress
            });
        }

        let couponCode = null;

        if (body.coupon_code != null) {
            if (typeof body.coupon_code !== "string") {
                return res.status(400).json({
                    success: false,
                    message: "Invalid coupon code."
                });
            }

            couponCode = body.coupon_code.trim().toUpperCase();

            if (couponCode.length < 1 || couponCode.length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid coupon code."
                });
            }
        }

        let connection;
        let transactionActive = false;

        try {
            connection = await pool.getConnection();

            await connection.beginTransaction();
            transactionActive = true;

            const customerId = req.session.user.user_id;

            // Lock the customer's cart.
            const [carts] = await connection.execute(
                `SELECT cart_id
                 FROM CARTS
                 WHERE customer_id = ?
                 FOR UPDATE`,
                [customerId]
            );

            if (carts.length === 0) {
                throw new Error("EMPTY_CART");
            }

            const cartId = carts[0].cart_id;

            // Lock cart items and related product records.
            const [items] = await connection.execute(
                `SELECT
                    ci.product_id,
                    ci.quantity,
                    p.product_name,
                    p.price,
                    p.stock_quantity,
                    p.product_status,
                    p.category_id,
                    p.vendor_id,
                    c.is_active AS category_active,
                    v.approval_status,
                    u.is_active AS vendor_active
                 FROM CART_ITEMS ci
                 INNER JOIN PRODUCTS p
                    ON p.product_id = ci.product_id
                 INNER JOIN CATEGORIES c
                    ON c.category_id = p.category_id
                 INNER JOIN VENDORS v
                    ON v.vendor_id = p.vendor_id
                 INNER JOIN USERS u
                    ON u.user_id = v.user_id
                 WHERE ci.cart_id = ?
                 ORDER BY ci.product_id
                 FOR UPDATE`,
                [cartId]
            );

            if (items.length === 0) {
                throw new Error("EMPTY_CART");
            }

            let subtotalCents = 0;

            for (const item of items) {
                if (
                    item.product_status !== "PUBLISHED" ||
                    Number(item.category_active) !== 1 ||
                    item.approval_status !== "APPROVED" ||
                    Number(item.vendor_active) !== 1
                ) {
                    throw new Error("PRODUCT_UNAVAILABLE");
                }

                if (item.quantity > item.stock_quantity) {
                    throw new Error("INSUFFICIENT_STOCK");
                }

                const priceCents = toCents(item.price);
                subtotalCents += priceCents * item.quantity;
            }

            // Validate and reserve the optional coupon.
            let couponId = null;
            let discountCents = 0;

            if (couponCode) {
                const [coupons] = await connection.execute(
                    `SELECT *
                     FROM COUPONS
                     WHERE coupon_code = ?
                     FOR UPDATE`,
                    [couponCode]
                );

                if (coupons.length === 0) {
                    throw new Error("INVALID_COUPON");
                }

                const coupon = coupons[0];
                const now = new Date();

                if (
                    Number(coupon.is_active) !== 1 ||
                    Number(coupon.used_count) >= Number(coupon.max_uses) ||
                    new Date(coupon.start_at) > now ||
                    new Date(coupon.expires_at) <= now
                ) {
                    throw new Error("INVALID_COUPON");
                }

                couponId = coupon.coupon_id;

                if (coupon.discount_type === "PERCENTAGE") {
                    discountCents = Math.round(
                        subtotalCents *
                        Number(coupon.discount_value) / 100
                    );
                } else if (coupon.discount_type === "FIXED_AMOUNT") {
                    discountCents = toCents(coupon.discount_value);
                } else {
                    throw new Error("INVALID_COUPON");
                }

                discountCents = Math.min(discountCents, subtotalCents);

                await connection.execute(
                    `UPDATE COUPONS
                     SET used_count = used_count + 1
                     WHERE coupon_id = ?`,
                    [couponId]
                );
            }

            const totalCents = subtotalCents - discountCents;

            if (totalCents <= 0) {
                throw new Error("INVALID_ORDER_TOTAL");
            }

            const subtotal = (subtotalCents / 100).toFixed(2);
            const discountAmount = (discountCents / 100).toFixed(2);
            const totalAmount = (totalCents / 100).toFixed(2);

            // Create the pending order.
            const [orderResult] = await connection.execute(
                `INSERT INTO ORDERS (
                    customer_id,
                    coupon_id,
                    order_status,
                    subtotal,
                    discount_amount,
                    total_amount,
                    shipping_address_snapshot
                )
                VALUES (?, ?, 'PENDING_PAYMENT', ?, ?, ?, ?)`,
                [
                    customerId,
                    couponId,
                    subtotal,
                    discountAmount,
                    totalAmount,
                    JSON.stringify(shippingAddress)
                ]
            );

            const orderId = orderResult.insertId;

            // Save order item snapshots and reserve stock.
            for (const item of items) {
                const unitPriceCents = toCents(item.price);
                const unitPrice = (unitPriceCents / 100).toFixed(2);

                const lineTotal = (
                    unitPriceCents * item.quantity / 100
                ).toFixed(2);

                await connection.execute(
                    `INSERT INTO ORDER_ITEMS (
                        order_id,
                        product_id,
                        product_name_snapshot,
                        quantity,
                        unit_price,
                        line_total
                    )
                    VALUES (?, ?, ?, ?, ?, ?)`,
                    [
                        orderId,
                        item.product_id,
                        item.product_name,
                        item.quantity,
                        unitPrice,
                        lineTotal
                    ]
                );

                const [stockResult] = await connection.execute(
                    `UPDATE PRODUCTS
                     SET stock_quantity = stock_quantity - ?
                     WHERE product_id = ?
                       AND stock_quantity >= ?`,
                    [
                        item.quantity,
                        item.product_id,
                        item.quantity
                    ]
                );

                if (stockResult.affectedRows !== 1) {
                    throw new Error("STOCK_UNAVAILABLE");
                }
            }

            // Remove purchased items from the cart.
            await connection.execute(
                `DELETE FROM CART_ITEMS
                 WHERE cart_id = ?`,
                [cartId]
            );

            // Create a pending payment record.
            const paymentReference = `PAY-${crypto.randomUUID()}`;

            const [paymentResult] = await connection.execute(
                `INSERT INTO PAYMENTS (
                    order_id,
                    payment_reference,
                    payment_status,
                    amount,
                    currency,
                    provider
                )
                VALUES (?, ?, 'PENDING', ?, ?, ?)`,
                [
                    orderId,
                    paymentReference,
                    totalAmount,
                    PAYMENT_CURRENCY,
                    PAYMENT_PROVIDER
                ]
            );

            // Read the complete order response before committing.
            const [orderRows] = await connection.execute(
                `SELECT
                    order_id,
                    customer_id,
                    coupon_id,
                    order_status AS status,
                    subtotal,
                    discount_amount,
                    total_amount,
                    shipping_address_snapshot AS shipping_address,
                    created_at,
                    updated_at
                 FROM ORDERS
                 WHERE order_id = ?`,
                [orderId]
            );

            const [orderItems] = await connection.execute(
                `SELECT
                    order_item_id,
                    product_id,
                    product_name_snapshot AS product_name,
                    quantity,
                    unit_price,
                    line_total
                 FROM ORDER_ITEMS
                 WHERE order_id = ?
                 ORDER BY order_item_id`,
                [orderId]
            );

            const order = {
                ...orderRows[0],
                shipping_address:
                    typeof orderRows[0].shipping_address === "string"
                        ? JSON.parse(orderRows[0].shipping_address)
                        : orderRows[0].shipping_address,
                items: orderItems
            };

            await connection.commit();
            transactionActive = false;

            return res.status(201).json({
                success: true,
                order,
                payment_id: paymentResult.insertId,
                checkout_url:
                    `${process.env.PAYLAB_CHECKOUT_BASE_URL || "http://127.0.0.1:3000/paylab/checkout"}?reference=${encodeURIComponent(paymentReference)}`
            });

        } catch (error) {
            if (connection && transactionActive) {
                await connection.rollback();
                transactionActive = false;
            }

            const errors = {
                EMPTY_CART: {
                    status: 400,
                    message: "Your cart is empty."
                },
                PRODUCT_UNAVAILABLE: {
                    status: 409,
                    message: "One or more products are no longer available."
                },
                INSUFFICIENT_STOCK: {
                    status: 409,
                    message: "There is insufficient stock for one or more products."
                },
                STOCK_UNAVAILABLE: {
                    status: 409,
                    message: "Product stock is unavailable."
                },
                INVALID_COUPON: {
                    status: 409,
                    message: "Coupon is invalid or unavailable."
                },
                INVALID_ORDER_TOTAL: {
                    status: 400,
                    message: "Order total must be greater than zero."
                },
                INVALID_MONEY_VALUE: {
                    status: 500,
                    message: "Invalid monetary value in the database."
                }
            };

            const knownError = errors[error.message];

            if (knownError) {
                return res.status(knownError.status).json({
                    success: false,
                    message: knownError.message
                });
            }

            console.error("Order creation error:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to create order."
            });

        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);


/*
 * List orders belonging to the authenticated customer.
 */
router.get(
    "/",
    requireAuth,
    requireRole("CUSTOMER"),
    async (req, res) => {
        try {
            const customerId = req.session.user.user_id;

            const [orders] = await pool.execute(
                `SELECT
                    order_id,
                    customer_id,
                    coupon_id,
                    order_status AS status,
                    subtotal,
                    discount_amount,
                    total_amount,
                    shipping_address_snapshot AS shipping_address,
                    created_at,
                    updated_at
                 FROM ORDERS
                 WHERE customer_id = ?
                 ORDER BY created_at DESC, order_id DESC`,
                [customerId]
            );

            return res.status(200).json({
                success: true,
                count: orders.length,
                orders: orders.map(order => ({
                    ...order,
                    shipping_address:
                        typeof order.shipping_address === "string"
                            ? JSON.parse(order.shipping_address)
                            : order.shipping_address
                }))
            });
        } catch (error) {
            console.error("List customer orders error:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve orders."
            });
        }
    }
);

/*
 * Get details of one order belonging to the authenticated customer.
 */
router.get(
    "/:orderId",
    requireAuth,
    requireRole("CUSTOMER"),
    async (req, res) => {
        try {
            const orderId = Number(req.params.orderId);

            if (!Number.isSafeInteger(orderId) || orderId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid order ID."
                });
            }

            const customerId = req.session.user.user_id;

            const [orders] = await pool.execute(
                `SELECT
                    order_id,
                    customer_id,
                    coupon_id,
                    order_status AS status,
                    subtotal,
                    discount_amount,
                    total_amount,
                    shipping_address_snapshot AS shipping_address,
                    created_at,
                    updated_at
                 FROM ORDERS
                 WHERE order_id = ?
                   AND customer_id = ?`,
                [orderId, customerId]
            );

            if (orders.length === 0) {
                await logIdorAttempt(req, orderId);
                return res.status(404).json({
                    success: false,
                    message: "Order not found."
                });
            }

            const [items] = await pool.execute(
                `SELECT
                    order_item_id,
                    product_id,
                    product_name_snapshot AS product_name,
                    quantity,
                    unit_price,
                    line_total
                 FROM ORDER_ITEMS
                 WHERE order_id = ?
                 ORDER BY order_item_id`,
                [orderId]
            );

            const [payments] = await pool.execute(
                `SELECT
                    payment_id,
                    order_id,
                    payment_reference,
                    payment_status AS status,
                    amount,
                    currency,
                    provider,
                    paid_at,
                    created_at
                 FROM PAYMENTS
                 WHERE order_id = ?
                 ORDER BY payment_id DESC`,
                [orderId]
            );

            const order = orders[0];

            return res.status(200).json({
                success: true,
                order: {
                    ...order,
                    shipping_address:
                        typeof order.shipping_address === "string"
                            ? JSON.parse(order.shipping_address)
                            : order.shipping_address,
                    items,
                    payments
                }
            });
        } catch (error) {
            console.error("Get order details error:", error.message);

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve order details."
            });
        }
    }
);

module.exports = router;

