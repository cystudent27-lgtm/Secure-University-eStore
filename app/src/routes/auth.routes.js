
const express = require("express");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const pool = require("../config/database");

const router = express.Router();

const transporter = nodemailer.createTransport({
  host: process.env.MAIL_HOST || "mailpit",
  port: Number(process.env.MAIL_PORT || 1025),
  secure: false
});

router.post("/register", async (req, res) => {
  try {
    const { full_name, email, password } = req.body;

    if (!full_name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Full name, email, and password are required"
      });
    }

    const normalizedName = full_name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (normalizedName.length < 2 || normalizedName.length > 150) {
      return res.status(400).json({
        success: false,
        message: "Full name must be between 2 and 150 characters"
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address"
      });
    }

    if (typeof password !== "string" || password.length < 8 || password.length > 72) {
      return res.status(400).json({
        success: false,
        message: "Password must be between 8 and 72 characters"
      });
    }

    const [existingUsers] = await pool.execute(
      "SELECT user_id FROM USERS WHERE email = ? LIMIT 1",
      [normalizedEmail]
    );

    if (existingUsers.length > 0) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists"
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const [result] = await pool.execute(
      `INSERT INTO USERS
       (full_name, email, password_hash, role)
       VALUES (?, ?, ?, 'CUSTOMER')`,
      [normalizedName, normalizedEmail, passwordHash]
    );

    return res.status(201).json({
      success: true,
      message: "Customer account created successfully",
      user: {
        user_id: result.insertId,
        full_name: normalizedName,
        email: normalizedEmail,
        role: "CUSTOMER"
      }
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists"
      });
    }

    console.error("Registration error:", error.code || "UNKNOWN_ERROR");

    return res.status(500).json({
      success: false,
      message: "An internal server error occurred"
    });
  }
});

router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required"
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const [users] = await pool.execute(
      `SELECT user_id, full_name, email, password_hash, role
       FROM USERS
       WHERE email = ?
       LIMIT 1`,
      [normalizedEmail]
    );

    if (users.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password"
      });
    }

    const user = users[0];
    const passwordMatches = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password"
      });
    }

    req.session.regenerate((sessionError) => {
      if (sessionError) {
        console.error("Session error:", sessionError.code || "UNKNOWN_ERROR");

        return res.status(500).json({
          success: false,
          message: "Unable to create a session"
        });
      }

      req.session.user = {
        user_id: user.user_id,
        full_name: user.full_name,
        email: user.email,
        role: user.role
      };

      req.session.save((saveError) => {
        if (saveError) {
          console.error("Session save error:", saveError.code || "UNKNOWN_ERROR");

          return res.status(500).json({
            success: false,
            message: "Unable to save the session"
          });
        }

        return res.status(200).json({
          success: true,
          message: "Login successful",
          user: req.session.user
        });
      });
    });
  } catch (error) {
    console.error("Login error:", error.code || "UNKNOWN_ERROR");

    return res.status(500).json({
      success: false,
      message: "An internal server error occurred"
    });
  }
});

// Request a password reset email.
router.post("/forgot-password", async (req, res) => {
  try {
    const email =
      typeof req.body.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address"
      });
    }

    const [users] = await pool.execute(
      "SELECT user_id, email, full_name FROM USERS WHERE email = ? AND is_active = 1 LIMIT 1",
      [email]
    );

    // Always return the same response to prevent account enumeration.
    if (users.length === 0) {
      return res.status(200).json({
        success: true,
        message: "If the account exists, a password reset email has been sent."
      });
    }

    const user = users[0];
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

    await pool.execute(
      "DELETE FROM PASSWORD_RESET_TOKENS WHERE user_id = ?",
      [user.user_id]
    );

    await pool.execute(
      `INSERT INTO PASSWORD_RESET_TOKENS
       (user_id, token_hash, expires_at)
       VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))`,
      [user.user_id, tokenHash]
    );

    const baseUrl = (process.env.PUBLIC_APP_URL || "http://localhost:8080").replace(/\/$/, "");
    const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;

    await transporter.sendMail({
      from: process.env.MAIL_FROM || "Secure University e-Store <no-reply@estore.local>",
      to: user.email,
      subject: "Secure e-Store - Password Reset",
      text:
        `Hello ${user.full_name},\n\n` +
        `A password reset was requested for your account.\n` +
        `Use this link within 15 minutes:\n${resetUrl}\n\n` +
        `If you did not request this, ignore this email.`,
      html:
        `<p>Hello ${user.full_name},</p>` +
        `<p>A password reset was requested for your account.</p>` +
        `<p><a href="${resetUrl}">Reset your password</a></p>` +
        `<p>This link expires in 15 minutes. If you did not request this, ignore this email.</p>`
    });

    return res.status(200).json({
      success: true,
      message: "If the account exists, a password reset email has been sent."
    });
  } catch (error) {
    console.error("Forgot-password error:", error.code || "UNKNOWN_ERROR");

    return res.status(500).json({
      success: false,
      message: "Unable to process the password reset request"
    });
  }
});

// Complete a password reset using a valid, one-time token.
router.post("/reset-password", async (req, res) => {
  const { token, new_password } = req.body;

  if (
    typeof token !== "string" ||
    token.length !== 64 ||
    typeof new_password !== "string" ||
    new_password.length < 8 ||
    new_password.length > 72
  ) {
    return res.status(400).json({
      success: false,
      message: "A valid reset token and a password of 8 to 72 characters are required"
    });
  }

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [tokens] = await connection.execute(
      `SELECT token_id, user_id, expires_at, used_at
       FROM PASSWORD_RESET_TOKENS
       WHERE token_hash = ?
       LIMIT 1
       FOR UPDATE`,
      [tokenHash]
    );

    if (
      tokens.length === 0 ||
      tokens[0].used_at !== null ||
      new Date(tokens[0].expires_at).getTime() <= Date.now()
    ) {
      await connection.rollback();

      return res.status(400).json({
        success: false,
        message: "The password reset link is invalid or has expired"
      });
    }

    const passwordHash = await bcrypt.hash(new_password, 12);

    await connection.execute(
      "UPDATE USERS SET password_hash = ? WHERE user_id = ?",
      [passwordHash, tokens[0].user_id]
    );

    await connection.execute(
      "UPDATE PASSWORD_RESET_TOKENS SET used_at = NOW() WHERE token_id = ?",
      [tokens[0].token_id]
    );

    await connection.execute(
      "DELETE FROM PASSWORD_RESET_TOKENS WHERE user_id = ? AND token_id <> ?",
      [tokens[0].user_id, tokens[0].token_id]
    );

    await connection.commit();

    return res.status(200).json({
      success: true,
      message: "Password has been reset successfully. Please log in with your new password."
    });
  } catch (error) {
    await connection.rollback();

    console.error("Reset-password error:", error.code || "UNKNOWN_ERROR");

    return res.status(500).json({
      success: false,
      message: "Unable to reset the password"
    });
  } finally {
    connection.release();
  }
});

router.get("/me", (req, res) => {
  if (!req.session || !req.session.user) {
    return res.status(401).json({
      success: false,
      message: "Authentication required"
    });
  }

  return res.status(200).json({
    success: true,
    user: req.session.user
  });
});

router.post("/logout", (req, res) => {
  if (!req.session) {
    return res.status(401).json({
      success: false,
      message: "No active session"
    });
  }

  req.session.destroy((error) => {
    if (error) {
      console.error("Logout error:", error.code || "UNKNOWN_ERROR");

      return res.status(500).json({
        success: false,
        message: "Unable to log out"
      });
    }

    res.clearCookie("estore.sid", {
      httpOnly: true,
      secure: req.secure,
      sameSite: "lax",
      path: "/"
    });

    return res.status(200).json({
      success: true,
      message: "Logout successful"
    });
  });
});

module.exports = router;
