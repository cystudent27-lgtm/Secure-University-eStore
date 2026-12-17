const express = require("express");
const crypto = require("crypto");
const pool = require("../config/database");
const { notifyOrderStatus } = require("../order-socket");

const router = express.Router();

const WEBHOOK_WINDOW_MS = 5 * 60 * 1000;

function toCents(value) {
    return Math.round(Number(value) * 100);
}

function isFreshTimestamp(value) {
    if (!value || typeof value !== "string") {
        return false;
    }

    let timestamp;

    if (/^\d+$/.test(value)) {
        timestamp = Number(value);

        // Unix timestamp in seconds.
        if (timestamp < 100000000000) {
            timestamp *= 1000;
        }
    } else {
        timestamp = Date.parse(value);
    }

    if (!Number.isFinite(timestamp)) {
        return false;
    }

    return Math.abs(Date.now() - timestamp) <= WEBHOOK_WINDOW_MS;
}

function verifySignature(rawBody, signature, secret) {
    if (!Buffer.isBuffer(rawBody) || !signature || !secret) {
        return false;
    }

    const suppliedSignature = signature
        .replace(/^sha256=/i, "")
        .toLowerCase();

    if (!/^[a-f0-9]{64}$/.test(suppliedSignature)) {
        return false;
    }

    const expectedSignature = crypto
        .createHmac("sha256", secret)
        .update(rawBody)
        .digest("hex");

    const suppliedBuffer = Buffer.from(suppliedSignature, "hex");
    const expectedBuffer = Buffer.from(expectedSignature, "hex");

    return (
        suppliedBuffer.length === expectedBuffer.length &&
        crypto.timingSafeEqual(suppliedBuffer, expectedBuffer)
    );
}

// PayLab webhook endpoint.
router.post("/webhook", async (req, res) => {
    const signature = req.get("X-PayLab-Signature");
    const timestamp = req.get("X-PayLab-Timestamp");
    const headerEventId = req.get("X-PayLab-Event-Id");
    const secret = process.env.PAYLAB_WEBHOOK_SECRET;

    // Validate the original request body.
    if (
        !Buffer.isBuffer(req.rawBody) ||
        !req.is("application/json") ||
        !secret
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid webhook request."
        });
    }

    // Validate timestamp freshness.
    if (!isFreshTimestamp(timestamp)) {
        return res.status(400).json({
            success: false,
            message: "Invalid or expired webhook timestamp."
        });
    }

    // Verify HMAC-SHA256 signature.
    if (!verifySignature(req.rawBody, signature, secret)) {
        return res.status(401).json({
            success: false,
            message: "Invalid webhook signature."
        });
    }

    const {
        event_id,
        payment_reference,
        order_id,
        amount,
        currency,
        status
    } = req.body || {};

    // Validate webhook payload.
    if (
        typeof event_id !== "string" ||
        event_id.length < 1 ||
        event_id.length > 100 ||
        event_id !== headerEventId ||
        typeof payment_reference !== "string" ||
        payment_reference.length < 1 ||
        payment_reference.length > 100 ||
        !Number.isSafeInteger(order_id) ||
        order_id <= 0 ||
        typeof amount !== "number" ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !Number.isInteger(toCents(amount)) ||
        typeof currency !== "string" ||
        !/^[A-Z]{3}$/.test(currency) ||
        !["SUCCESS", "FAILED"].includes(status)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid webhook payload."
        });
    }

    let connection;
    let transactionActive = false;

    try {
        connection = await pool.getConnection();

        await connection.beginTransaction();
        transactionActive = true;

        // Reject an event that has already been processed.
        const [duplicateEvents] = await connection.execute(
            `SELECT payment_id
             FROM PAYMENTS
             WHERE webhook_event_id = ?
             LIMIT 1
             FOR UPDATE`,
            [event_id]
        );

        if (duplicateEvents.length > 0) {
            await connection.rollback();
            transactionActive = false;

            return res.status(409).json({
                success: false,
                message: "Webhook event has already been processed."
            });
        }

        // Lock the payment and its associated order.
        const [payments] = await connection.execute(
            `SELECT
                p.payment_id,
                p.order_id,
                p.payment_reference,
                p.payment_status,
                p.amount,
                p.currency,
                p.provider,
                o.order_status,
                                       o.customer_id,
                o.coupon_id
             FROM PAYMENTS p
             INNER JOIN ORDERS o ON o.order_id = p.order_id
             WHERE p.payment_reference = ?
               AND p.order_id = ?
             FOR UPDATE`,
            [payment_reference, order_id]
        );

        if (payments.length !== 1) {
            throw new Error("PAYMENT_NOT_FOUND");
        }

        const payment = payments[0];
        const paymentCustomerId = payment.customer_id;

        // Only pending PayLab payments can be processed.
        if (
            payment.payment_status !== "PENDING" ||
            payment.order_status !== "PENDING_PAYMENT" ||
            payment.provider !== "PayLab"
        ) {
            throw new Error("PAYMENT_NOT_PENDING");
        }

        // Verify amount and currency against the database.
        if (
            toCents(payment.amount) !== toCents(amount) ||
            payment.currency !== currency
        ) {
            throw new Error("PAYMENT_DETAILS_MISMATCH");
        }

        if (status === "SUCCESS") {
            // A verified successful payment marks the order as paid.
            const [paymentUpdate] = await connection.execute(
                `UPDATE PAYMENTS
                 SET payment_status = 'VERIFIED',
                     webhook_event_id = ?,
                     paid_at = CURRENT_TIMESTAMP
                 WHERE payment_id = ?
                   AND payment_status = 'PENDING'`,
                [event_id, payment.payment_id]
            );

            if (paymentUpdate.affectedRows !== 1) {
                throw new Error("PAYMENT_UPDATE_FAILED");
            }

            const [orderUpdate] = await connection.execute(
                `UPDATE ORDERS
                 SET order_status = 'PAID'
                 WHERE order_id = ?
                   AND order_status = 'PENDING_PAYMENT'`,
                [order_id]
            );

            if (orderUpdate.affectedRows !== 1) {
                throw new Error("ORDER_UPDATE_FAILED");
            }
        } else {
            // Read purchased items so reserved stock can be restored.
            const [items] = await connection.execute(
                `SELECT product_id, quantity
                 FROM ORDER_ITEMS
                 WHERE order_id = ?`,
                [order_id]
            );

            // Restore product stock.
            for (const item of items) {
                await connection.execute(
                    `UPDATE PRODUCTS
                     SET stock_quantity = stock_quantity + ?
                     WHERE product_id = ?`,
                    [item.quantity, item.product_id]
                );
            }

            // Release the coupon usage reserved by this order.
            if (payment.coupon_id !== null) {
                await connection.execute(
                    `UPDATE COUPONS
                     SET used_count = GREATEST(used_count - 1, 0)
                     WHERE coupon_id = ?`,
                    [payment.coupon_id]
                );
            }

            const [paymentUpdate] = await connection.execute(
                `UPDATE PAYMENTS
                 SET payment_status = 'FAILED',
                     webhook_event_id = ?
                 WHERE payment_id = ?
                   AND payment_status = 'PENDING'`,
                [event_id, payment.payment_id]
            );

            if (paymentUpdate.affectedRows !== 1) {
                throw new Error("PAYMENT_UPDATE_FAILED");
            }

            const [orderUpdate] = await connection.execute(
                `UPDATE ORDERS
                 SET order_status = 'CANCELLED'
                 WHERE order_id = ?
                   AND order_status = 'PENDING_PAYMENT'`,
                [order_id]
            );

            if (orderUpdate.affectedRows !== 1) {
                throw new Error("ORDER_UPDATE_FAILED");
            }
        }

        await connection.commit();
        transactionActive = false;
        notifyOrderStatus(paymentCustomerId, order_id, status === "SUCCESS" ? "PAID" : "CANCELLED");

        return res.status(200).json({
            success: true,
            message: "Webhook processed successfully."
        });

    } catch (error) {
        if (connection && transactionActive) {
            await connection.rollback();
            transactionActive = false;
        }

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "Webhook event has already been processed."
            });
        }

        if (error.message === "PAYMENT_NOT_FOUND") {
            return res.status(404).json({
                success: false,
                message: "Pending payment not found."
            });
        }

        if (
            error.message === "PAYMENT_NOT_PENDING" ||
            error.message === "PAYMENT_DETAILS_MISMATCH"
        ) {
            return res.status(409).json({
                success: false,
                message: "Payment does not match a pending transaction."
            });
        }

        console.error("PayLab webhook error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to process payment webhook."
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});

module.exports = router;


