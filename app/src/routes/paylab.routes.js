
const express = require("express");
const crypto = require("crypto");
const pool = require("../config/database");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const router = express.Router();

router.get("/checkout.js", (req, res) => {
    if (process.env.NODE_ENV === "production") {
        return res.status(404).send("Not found.");
    }

    res.type("application/javascript").send(`
document.addEventListener("DOMContentLoaded", () => {
    const card = document.querySelector(".card[data-reference]");
    const message = document.getElementById("message");
    const buttons = document.querySelectorAll("button");
    
    if (!card || !message || buttons.length !== 2) {
        return;
    }

    async function simulate(status) {
        buttons.forEach(button => button.disabled = true);
        message.textContent = "Processing test payment...";

        try {
            const csrfResponse = await fetch("/api/v1/csrf-token", {
                credentials: "same-origin"
            });

            const csrfData = await csrfResponse.json();

            if (!csrfResponse.ok || !csrfData.csrfToken) {
                throw new Error("Could not obtain CSRF token.");
            }

            const response = await fetch("/paylab/simulate", {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/json",
                    "X-CSRF-Token": csrfData.csrfToken
                },
                body: JSON.stringify({
                    reference: card.dataset.reference,
                    status
                })
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.message || "Payment simulation failed.");
            }

            message.textContent = result.message;
        } catch (error) {
            message.textContent = error.message;
            buttons.forEach(button => button.disabled = false);
        }
    }

    document.getElementById("simulate-success")
        .addEventListener("click", () => simulate("SUCCESS"));

    document.getElementById("simulate-failure")
        .addEventListener("click", () => simulate("FAILED"));
});
    `);
});

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

// Development-only PayLab checkout simulator.
router.get("/checkout", requireAuth, requireRole("CUSTOMER"), async (req, res) => {
    if (process.env.NODE_ENV === "production") {
        return res.status(404).send("Not found.");
    }

    const reference = req.query.reference;

    if (typeof reference !== "string" || reference.length > 100) {
        return res.status(400).send("Invalid payment reference.");
    }

    try {
        const [rows] = await pool.execute(
            `SELECT
                p.payment_reference,
                p.payment_status,
                p.amount,
                p.currency,
                o.order_id,
                o.order_status
             FROM PAYMENTS p
             INNER JOIN ORDERS o ON o.order_id = p.order_id
             WHERE p.payment_reference = ?
               AND o.customer_id = ?
             LIMIT 1`,
            [reference, req.session.user.user_id]
        );

        if (rows.length !== 1) {
            return res.status(404).send("Payment not found.");
        }

        const payment = rows[0];

        if (
            payment.payment_status !== "PENDING" ||
            payment.order_status !== "PENDING_PAYMENT"
        ) {
            return res.status(409).send("This payment is no longer pending.");
        }

        return res.status(200).type("html").send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PayLab - Test Checkout</title>
<style>
body{font-family:Arial,sans-serif;background:#f3f4f6;margin:0;padding:35px 15px;color:#202938}
.card{max-width:480px;margin:35px auto;background:white;padding:30px;border-radius:14px;box-shadow:0 5px 25px #00000012}
h1{margin-top:0;color:#263b68}
.amount{font-size:32px;font-weight:bold;margin:20px 0}
.info{padding:12px;background:#f7f8fa;border-radius:8px;overflow-wrap:anywhere}
button{width:100%;padding:14px;margin-top:12px;border:0;border-radius:8px;font-size:16px;cursor:pointer;color:white}
.success{background:#16834a}
.failure{background:#bd3434}
button:disabled{opacity:.6;cursor:not-allowed}
#message{margin-top:18px;white-space:pre-wrap}
.notice{color:#8a5a00;background:#fff6df;padding:12px;border-radius:8px;font-size:14px}
</style>
</head>
<body>
<div class="card" data-reference="${escapeHtml(payment.payment_reference)}">
<h1>PayLab Test Checkout</h1>
<p class="notice">Development simulator only. No real payment will be charged.</p>
<p>Order number: <strong>${escapeHtml(payment.order_id)}</strong></p>
<p>Payment reference:</p>
<div class="info">${escapeHtml(payment.payment_reference)}</div>
<div class="amount">${escapeHtml(payment.amount)} ${escapeHtml(payment.currency)}</div>
<button type="button" class="success" id="simulate-success">Simulate successful payment</button>
<button type="button" class="failure" id="simulate-failure">Simulate failed payment</button>
<div id="message"></div>
</div>
<script src="/paylab/checkout.js" defer></script>
</body>
</html>`);
    } catch (error) {
        console.error("PayLab checkout error:", error.message);
        return res.status(500).send("Unable to load checkout.");
    }
});

// The server creates and signs the simulated webhook.
// The browser never receives the webhook secret.
router.post("/simulate", requireAuth, requireRole("CUSTOMER"), async (req, res) => {
    if (process.env.NODE_ENV === "production") {
        return res.status(404).json({
            success: false,
            message: "Not found."
        });
    }

    const { reference, status } = req.body || {};

    if (
        typeof reference !== "string" ||
        reference.length < 1 ||
        reference.length > 100 ||
        !["SUCCESS", "FAILED"].includes(status)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid simulation request."
        });
    }

    try {
        const [rows] = await pool.execute(
            `SELECT
                p.payment_reference,
                p.amount,
                p.currency,
                o.order_id
             FROM PAYMENTS p
             INNER JOIN ORDERS o ON o.order_id = p.order_id
             WHERE p.payment_reference = ?
               AND o.customer_id = ?
               AND p.payment_status = 'PENDING'
               AND o.order_status = 'PENDING_PAYMENT'
             LIMIT 1`,
            [reference, req.session.user.user_id]
        );

        if (rows.length !== 1) {
            return res.status(409).json({
                success: false,
                message: "Pending payment not found."
            });
        }

        const payment = rows[0];
        const eventId = `evt-sim-${crypto.randomUUID()}`;
        const timestamp = Math.floor(Date.now() / 1000).toString();

        const payload = {
            event_id: eventId,
            payment_reference: payment.payment_reference,
            order_id: Number(payment.order_id),
            amount: Number(payment.amount),
            currency: payment.currency,
            status
        };

        const rawBody = JSON.stringify(payload);
        const secret = process.env.PAYLAB_WEBHOOK_SECRET;

        if (!secret) {
            throw new Error("PAYLAB_WEBHOOK_SECRET is not configured.");
        }

        const signature = crypto
            .createHmac("sha256", secret)
            .update(rawBody)
            .digest("hex");

        const port = Number(process.env.PORT || 3000);

        const webhookResponse = await fetch(
            `http://127.0.0.1:${port}/api/v1/payments/webhook`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-PayLab-Signature": signature,
                    "X-PayLab-Timestamp": timestamp,
                    "X-PayLab-Event-Id": eventId
                },
                body: rawBody
            }
        );

        const result = await webhookResponse.json();

        if (!webhookResponse.ok) {
            return res.status(webhookResponse.status).json(result);
        }

        return res.status(200).json({
            success: true,
            message: status === "SUCCESS"
                ? "Test payment succeeded. Your order is now paid."
                : "Test payment failed. Your order was cancelled and reserved stock was restored."
        });
    } catch (error) {
        console.error("PayLab simulation error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to simulate payment."
        });
    }
});

module.exports = router;
