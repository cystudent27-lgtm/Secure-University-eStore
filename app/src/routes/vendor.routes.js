
const express = require("express");
const pool = require("../config/database");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const router = express.Router();

// Submit a vendor application
router.post(
    "/apply",
    requireAuth,
    requireRole("CUSTOMER"),
    async (req, res) => {
        try {
            const storeName =
                typeof req.body.storeName === "string"
                    ? req.body.storeName.trim()
                    : "";

            const storeDescription =
                typeof req.body.storeDescription === "string"
                    ? req.body.storeDescription.trim()
                    : null;

            if (storeName.length < 2 || storeName.length > 150) {
                return res.status(400).json({
                    success: false,
                    message: "Store name must be between 2 and 150 characters"
                });
            }

            if (storeDescription && storeDescription.length > 5000) {
                return res.status(400).json({
                    success: false,
                    message: "Store description must not exceed 5000 characters"
                });
            }

            const [users] = await pool.execute(
                `SELECT user_id, role, is_active
                 FROM USERS
                 WHERE user_id = ?
                 LIMIT 1`,
                [req.session.user.user_id]
            );

            if (
                users.length === 0 ||
                users[0].is_active !== 1 ||
                users[0].role !== "CUSTOMER"
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Active customer account required"
                });
            }

            const [existingApplications] = await pool.execute(
                `SELECT vendor_id, approval_status
                 FROM VENDORS
                 WHERE user_id = ?
                 LIMIT 1`,
                [req.session.user.user_id]
            );

            if (existingApplications.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "A vendor application already exists",
                    application: existingApplications[0]
                });
            }

            const [result] = await pool.execute(
                `INSERT INTO VENDORS
                    (user_id, store_name, store_description)
                 VALUES (?, ?, ?)`,
                [
                    req.session.user.user_id,
                    storeName,
                    storeDescription
                ]
            );

            return res.status(201).json({
                success: true,
                message: "Vendor application submitted successfully",
                application: {
                    vendor_id: result.insertId,
                    store_name: storeName,
                    approval_status: "PENDING"
                }
            });
        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    success: false,
                    message: "A vendor application already exists"
                });
            }

            console.error("Vendor application error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to submit vendor application"
            });
        }
    }
);

module.exports = router;
