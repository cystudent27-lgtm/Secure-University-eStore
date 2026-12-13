const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const nodemailer = require("nodemailer");
const pool = require("../config/database");

const router = express.Router();

const transporter = nodemailer.createTransport({
  host: process.env.MAIL_HOST || process.env.SMTP_HOST || "mailpit",
  port: Number(process.env.MAIL_PORT || process.env.SMTP_PORT || 1025),
  secure: false
});

async function ensureResetTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS PASSWORD_RESETS (
      reset_id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT NOT NULL,
      token_hash CHAR(64) NOT NULL UNIQUE,
      expires_at DATETIME NOT NULL,
      used_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_password_reset_user (user_id),
      CONSTRAINT fk_password_reset_user
        FOREIGN KEY (user_id) REFERENCES USERS(user_id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB
  `);
}

router.post("/forgot-password", async (req, res) => {
  try {
    await ensureResetTable();

    const email = typeof req.body.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        success: false,
        message: "A valid email address is required."
      });
    }

    const [users] = await pool.execute(
      "SELECT user_id, full_name, email FROM USERS WHERE email = ? AND is_active = 1 LIMIT 1",
      [email]
    );

    const message =
      "If an active account exists, password reset instructions have been sent.";

    if (users.length === 0) {
      return res.status(200).json({ success: true, message });
    }

    const user = users[0];
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

    await pool.execute(
      "DELETE FROM PASSWORD_RESETS WHERE user_id = ?",
      [user.user_id]
    );

    await pool.execute(
      `INSERT INTO PASSWORD_RESETS
       (user_id, token_hash, expires_at)
       VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))`,
      [user.user_id, tokenHash]
    );

    const resetUrl =
      `${process.env.APP_BASE_URL || "http://localhost:8080"}/reset-password?token=${token}`;

    await transporter.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_FROM || "Secure eStore <no-reply@estore.local>",
      to: user.email,
      subject: "Secure eStore - Password Reset",
      text:
        `Hello ${user.full_name},\n\n` +
        `Use this one-time link to reset your password:\n${resetUrl}\n\n` +
        "This link expires in 15 minutes. If you did not request this, ignore this email."
    });

    return res.status(200).json({ success: true, message });
  } catch (error) {
    console.error("Password reset request failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to process password reset."
    });
  }
});

router.post("/reset-password", async (req, res) => {
  try {
    await ensureResetTable();

    const { token, new_password } = req.body || {};

    if (
      typeof token !== "string" ||
      token.length !== 64 ||
      typeof new_password !== "string" ||
      new_password.length < 8 ||
      new_password.length > 72
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid token and password of 8-72 characters are required."
      });
    }

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

    const [rows] = await pool.execute(
      `SELECT reset_id, user_id
       FROM PASSWORD_RESETS
       WHERE token_hash = ?
         AND used_at IS NULL
         AND expires_at > NOW()
       LIMIT 1`,
      [tokenHash]
    );

    if (rows.length !== 1) {
      return res.status(400).json({
        success: false,
        message: "Reset link is invalid or expired."
      });
    }

    const passwordHash = await bcrypt.hash(new_password, 12);

    const connection = await pool.getConnection();

    try {
      await connection.beginTransaction();

      await connection.execute(
        "UPDATE USERS SET password_hash = ? WHERE user_id = ?",
        [passwordHash, rows[0].user_id]
      );

      await connection.execute(
        "UPDATE PASSWORD_RESETS SET used_at = NOW() WHERE reset_id = ? AND used_at IS NULL",
        [rows[0].reset_id]
      );

      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    return res.status(200).json({
      success: true,
      message: "Password has been reset successfully."
    });
  } catch (error) {
    console.error("Password reset failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to reset password."
    });
  }
});

module.exports = router;