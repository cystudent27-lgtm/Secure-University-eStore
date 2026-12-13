
const express = require("express");
const pool = require("../config/database");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const router = express.Router();

// List pending vendor applications
router.get(
    "/vendors/pending",
    requireAuth,
    requireRole("STORE_ADMIN"),
    async (req, res) => {
        try {
            const [applications] = await pool.execute(
                `SELECT
                    v.vendor_id,
                    v.user_id,
                    v.store_name,
                    v.store_description,
                    v.approval_status,
                    v.created_at,
                    u.full_name,
                    u.email
                FROM VENDORS v
                INNER JOIN USERS u ON u.user_id = v.user_id
                WHERE v.approval_status = 'PENDING'
                ORDER BY v.created_at ASC`
            );

            return res.status(200).json({
                success: true,
                count: applications.length,
                applications
            });
        } catch (error) {
            console.error("Pending applications error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve vendor applications"
            });
        }
    }
);

// Approve or reject a vendor application
router.patch(
    "/vendors/:vendorId/approval",
    requireAuth,
    requireRole("STORE_ADMIN"),
    async (req, res) => {
        const vendorId = Number(req.params.vendorId);

        const decision =
            typeof req.body.decision === "string"
                ? req.body.decision.trim().toUpperCase()
                : "";

        if (!Number.isSafeInteger(vendorId) || vendorId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid vendor ID"
            });
        }

        if (!["APPROVED", "REJECTED"].includes(decision)) {
            return res.status(400).json({
                success: false,
                message: "Decision must be APPROVED or REJECTED"
            });
        }

        let connection;
        let transactionStarted = false;

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();
            transactionStarted = true;

            const [applications] = await connection.execute(
                `SELECT
                    vendor_id,
                    user_id,
                    approval_status
                FROM VENDORS
                WHERE vendor_id = ?
                FOR UPDATE`,
                [vendorId]
            );

            if (applications.length === 0) {
                await connection.rollback();
                transactionStarted = false;

                return res.status(404).json({
                    success: false,
                    message: "Vendor application not found"
                });
            }

            const application = applications[0];

            if (application.approval_status !== "PENDING") {
                await connection.rollback();
                transactionStarted = false;

                return res.status(409).json({
                    success: false,
                    message: "This application has already been reviewed",
                    approval_status: application.approval_status
                });
            }

            const [users] = await connection.execute(
                `SELECT user_id, role, is_active
                FROM USERS
                WHERE user_id = ?
                FOR UPDATE`,
                [application.user_id]
            );

            if (
                users.length === 0 ||
                users[0].is_active !== 1 ||
                users[0].role !== "CUSTOMER"
            ) {
                await connection.rollback();
                transactionStarted = false;

                return res.status(409).json({
                    success: false,
                    message: "Applicant account is not eligible for approval"
                });
            }

            await connection.execute(
                `UPDATE VENDORS
                SET approval_status = ?,
                    approved_by = ?,
                    approved_at = CURRENT_TIMESTAMP
                WHERE vendor_id = ?`,
                [
                    decision,
                    req.session.user.user_id,
                    vendorId
                ]
            );

            if (decision === "APPROVED") {
                await connection.execute(
                    `UPDATE USERS
                    SET role = 'VENDOR'
                    WHERE user_id = ?`,
                    [application.user_id]
                );
            }

            // Record the admin action in the same transaction.
            await connection.execute(
                `INSERT INTO AUDIT_LOG
                    (admin_id, action, entity_type, entity_id, reason, ip_address)
                VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    req.session.user.user_id,
                    `VENDOR_APPLICATION_${decision}`,
                    "VENDOR",
                    vendorId,
                    `Vendor application status changed from PENDING to ${decision}`,
                    req.ip || null
                ]
            );

            await connection.commit();
            transactionStarted = false;

            return res.status(200).json({
                success: true,
                message: `Vendor application ${decision.toLowerCase()} successfully`,
                application: {
                    vendor_id: vendorId,
                    user_id: application.user_id,
                    approval_status: decision,
                    user_role: decision === "APPROVED" ? "VENDOR" : "CUSTOMER"
                }
            });
        } catch (error) {
            if (connection && transactionStarted) {
                await connection.rollback();
                transactionStarted = false;
            }

            console.error("Vendor approval error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to process vendor application"
            });
        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);

// List products waiting for admin review
router.get(
    "/products/pending",
    requireAuth,
    requireRole("STORE_ADMIN"),
    async (req, res) => {
        try {
            const [products] = await pool.execute(
                `SELECT
                    p.product_id,
                    p.product_name,
                    p.description,
                    p.price,
                    p.stock_quantity,
                    p.image_url,
                    p.created_at,
                    v.vendor_id,
                    v.store_name,
                    c.category_name
                FROM PRODUCTS p
                INNER JOIN VENDORS v
                    ON p.vendor_id = v.vendor_id
                INNER JOIN CATEGORIES c
                    ON p.category_id = c.category_id
                WHERE p.product_status = 'DRAFT'
                ORDER BY p.created_at ASC`
            );

            return res.status(200).json({
                success: true,
                count: products.length,
                products
            });
        } catch (error) {
            console.error("Pending products error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve pending products"
            });
        }
    }
);

// Publish, unpublish, or suspend a product
router.patch(
    "/products/:productId/status",
    requireAuth,
    requireRole("STORE_ADMIN"),
    async (req, res) => {
        const productId = Number(req.params.productId);

        const productStatus =
            typeof req.body.product_status === "string"
                ? req.body.product_status.trim().toUpperCase()
                : "";

        if (!Number.isSafeInteger(productId) || productId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID"
            });
        }

        if (!["PUBLISHED", "UNPUBLISHED", "SUSPENDED"].includes(productStatus)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product status"
            });
        }

        let connection;
        let transactionStarted = false;

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();
            transactionStarted = true;

            const [products] = await connection.execute(
                `SELECT
                    p.product_id,
                    p.product_status,
                    c.is_active,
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
                LIMIT 1
                FOR UPDATE`,
                [productId]
            );

            if (products.length === 0) {
                await connection.rollback();
                transactionStarted = false;

                return res.status(404).json({
                    success: false,
                    message: "Product not found"
                });
            }

            const product = products[0];

            if (productStatus === "PUBLISHED") {
                if (
                    product.is_active !== 1 ||
                    product.approval_status !== "APPROVED" ||
                    product.vendor_active !== 1
                ) {
                    await connection.rollback();
                    transactionStarted = false;

                    return res.status(409).json({
                        success: false,
                        message: "Product category or vendor is not eligible for publication"
                    });
                }
            }

            await connection.execute(
                `UPDATE PRODUCTS
                SET product_status = ?
                WHERE product_id = ?`,
                [productStatus, productId]
            );

            // Record the admin action in the same transaction.
            await connection.execute(
                `INSERT INTO AUDIT_LOG
                    (admin_id, action, entity_type, entity_id, reason, ip_address)
                VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    req.session.user.user_id,
                    `PRODUCT_STATUS_${productStatus}`,
                    "PRODUCT",
                    productId,
                    `Product status changed from ${product.product_status} to ${productStatus}`,
                    req.ip || null
                ]
            );

            await connection.commit();
            transactionStarted = false;

            return res.status(200).json({
                success: true,
                message: `Product status changed to ${productStatus}`,
                product: {
                    product_id: productId,
                    product_status: productStatus
                }
            });
        } catch (error) {
            if (connection && transactionStarted) {
                await connection.rollback();
                transactionStarted = false;
            }

            console.error("Product status update error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to update product status"
            });
        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);

module.exports = router;
