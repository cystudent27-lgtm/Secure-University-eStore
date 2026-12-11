
const express = require("express");
const crypto = require("crypto");
const pool = require("../config/database");

const router = express.Router();

function verifyServiceToken(req) {
  const expected = process.env.INTERNAL_SERVICE_TOKEN;
  const supplied = req.get("X-Internal-Service-Token");

  if (!expected || !supplied) {
    return false;
  }

  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);

  if (expectedBuffer.length !== suppliedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, suppliedBuffer);
}

// Internal endpoint used by the separate PayLab service.
router.get("/payment", async (req, res) => {
  if (!verifyServiceToken(req)) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized internal service."
    });
  }

  const reference = req.query.reference;

  if (
    typeof reference !== "string" ||
    reference.length < 1 ||
    reference.length > 100
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid payment reference."
    });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT
         p.payment_reference,
         p.payment_status,
         p.amount,
         p.currency,
         p.provider,
         o.order_id,
         o.order_status
       FROM PAYMENTS p
       INNER JOIN ORDERS o ON o.order_id = p.order_id
       WHERE p.payment_reference = ?
       LIMIT 1`,
      [reference]
    );

    if (rows.length !== 1) {
      return res.status(404).json({
        success: false,
        message: "Payment not found."
      });
    }

    const payment = rows[0];

    if (
      payment.payment_status !== "PENDING" ||
      payment.order_status !== "PENDING_PAYMENT" ||
      payment.provider !== "PayLab"
    ) {
      return res.status(409).json({
        success: false,
        message: "Payment is not pending."
      });
    }

    return res.status(200).json({
      success: true,
      payment: {
        payment_reference: payment.payment_reference,
        order_id: Number(payment.order_id),
        amount: Number(payment.amount),
        currency: payment.currency,
        status: payment.payment_status
      }
    });
  } catch (error) {
    console.error("Internal payment lookup failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to verify payment."
    });
  }
});

module.exports = router;
