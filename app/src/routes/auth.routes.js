
const express = require("express");
const bcrypt = require("bcrypt");
const pool = require("../config/database");

const router = express.Router();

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
        const passwordMatches = await bcrypt.compare(
            password,
            user.password_hash
        );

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
            secure: process.env.NODE_ENV === "production",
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
