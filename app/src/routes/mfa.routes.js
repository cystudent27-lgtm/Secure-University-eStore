const express = require("express");
const { rateLimit } = require("express-rate-limit");
const pool = require("../config/database");
const {
  encryptSecret,
  decryptSecret,
  generateSecret,
  verifyTotp
} = require("../config/mfa");

const router = express.Router();

const MFA_SESSION_MINUTES = 5;

async function logMfaEvent(req, userId, eventType, severity, description) {
  await pool.execute(
    `INSERT INTO SECURITY_EVENTS
      (user_id, event_type, severity, source_ip, description, endpoint)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      userId || null,
      eventType,
      severity,
      req.ip || null,
      description,
      req.originalUrl
    ]
  );
}

function getPendingUser(req, res) {
  const pending = req.session && req.session.pendingMfa;

  if (
    !pending ||
    !pending.user_id ||
    !["STORE_ADMIN", "VENDOR"].includes(pending.role) ||
    !Number.isFinite(pending.expiresAt) ||
    pending.expiresAt <= Date.now()
  ) {
    return res.status(401).json({
      success: false,
      message: "MFA verification session is invalid or expired"
    });
  }

  return pending;
}

const mfaVerifyLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many MFA attempts. Please try again later."
  },
  handler: async (req, res, next, options) => {
    try {
      const pending = req.session && req.session.pendingMfa;

      await logMfaEvent(
        req,
        pending ? pending.user_id : null,
        "MFA_IP_RATE_LIMITED",
        "HIGH",
        "MFA verification requests exceeded the rate limit"
      );
    } catch (error) {
      console.error("MFA rate-limit logging failed:", error.code || "UNKNOWN_ERROR");
    }

    return res.status(options.statusCode).json(options.message);
  }
});

// Start MFA setup for a vendor or store administrator.
router.post("/mfa/setup", async (req, res) => {
  try {
    const pending = getPendingUser(req, res);
    if (!pending || pending.statusCode) return;

    const [users] = await pool.execute(
      `SELECT user_id, email, role, mfa_enabled, mfa_secret_encrypted
       FROM USERS
       WHERE user_id = ? AND is_active = 1
       LIMIT 1`,
      [pending.user_id]
    );

    if (
      users.length === 0 ||
      users[0].role !== pending.role
    ) {
      return res.status(401).json({
        success: false,
        message: "MFA setup is not available for this session"
      });
    }

    const user = users[0];

    if (Number(user.mfa_enabled) === 1) {
      return res.status(409).json({
        success: false,
        message: "MFA is already enabled. Enter your authenticator code."
      });
    }

    let secret;

    if (user.mfa_secret_encrypted) {
      secret = decryptSecret(user.mfa_secret_encrypted);
    } else {
      secret = generateSecret();

      await pool.execute(
        `UPDATE USERS
         SET mfa_secret_encrypted = ?
         WHERE user_id = ? AND mfa_enabled = 0`,
        [encryptSecret(secret), user.user_id]
      );
    }

    const issuer = "Secure University e-Store";
    const label = `${issuer}:${user.email}`;

    const otpauthUrl =
      `otpauth://totp/${encodeURIComponent(label)}` +
      `?secret=${encodeURIComponent(secret)}` +
      `&issuer=${encodeURIComponent(issuer)}` +
      "&algorithm=SHA1&digits=6&period=30";

    return res.status(200).json({
      success: true,
      message: "Scan or manually enter this secret in your authenticator app, then verify the code.",
      secret,
      otpauthUrl,
      expiresIn: MFA_SESSION_MINUTES * 60
    });
  } catch (error) {
    console.error("MFA setup error:", error.code || "UNKNOWN_ERROR");

    return res.status(500).json({
      success: false,
      message: "Unable to start MFA setup"
    });
  }
});

// Verify the authenticator code and establish the authenticated session.
router.post("/mfa/verify", mfaVerifyLimiter, async (req, res) => {
  try {
    const pending = getPendingUser(req, res);
    if (!pending || pending.statusCode) return;

    const code =
      typeof req.body.code === "string"
        ? req.body.code.trim()
        : "";

    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({
        success: false,
        message: "A valid six-digit authenticator code is required"
      });
    }

    const [users] = await pool.execute(
      `SELECT user_id, full_name, email, role,
              mfa_enabled, mfa_secret_encrypted
       FROM USERS
       WHERE user_id = ? AND is_active = 1
       LIMIT 1`,
      [pending.user_id]
    );

    if (
      users.length === 0 ||
      users[0].role !== pending.role ||
      !users[0].mfa_secret_encrypted
    ) {
      return res.status(401).json({
        success: false,
        message: "MFA setup is required before login"
      });
    }

    const user = users[0];
    const secret = decryptSecret(user.mfa_secret_encrypted);

    if (!verifyTotp(secret, code)) {
      await logMfaEvent(
        req,
        user.user_id,
        "MFA_FAILED",
        "HIGH",
        "Invalid authenticator verification code"
      );

      return res.status(401).json({
        success: false,
        message: "Invalid authenticator code"
      });
    }

    if (Number(user.mfa_enabled) !== 1) {
      await pool.execute(
        `UPDATE USERS
         SET mfa_enabled = 1
         WHERE user_id = ? AND mfa_enabled = 0`,
        [user.user_id]
      );

      await logMfaEvent(
        req,
        user.user_id,
        "MFA_ENABLED",
        "MEDIUM",
        "Multi-factor authentication was successfully enabled"
      );
    } else {
      await logMfaEvent(
        req,
        user.user_id,
        "MFA_SUCCESS",
        "LOW",
        "Multi-factor authentication verification succeeded"
      );
    }

    req.session.regenerate((sessionError) => {
      if (sessionError) {
        console.error("MFA session error:", sessionError.code || "UNKNOWN_ERROR");

        return res.status(500).json({
          success: false,
          message: "Unable to create an authenticated session"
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
          console.error("MFA session save error:", saveError.code || "UNKNOWN_ERROR");

          return res.status(500).json({
            success: false,
            message: "Unable to save the authenticated session"
          });
        }

        return res.status(200).json({
          success: true,
          message: "MFA verification successful. Login completed.",
          user: req.session.user
        });
      });
    });
  } catch (error) {
    console.error("MFA verification error:", error.code || "UNKNOWN_ERROR");

    return res.status(500).json({
      success: false,
      message: "Unable to verify the authenticator code"
    });
  }
});

module.exports = router;