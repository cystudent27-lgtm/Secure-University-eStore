
const express = require("express");
const helmet = require("helmet");

const pool = require("./config/database");
const sessionMiddleware = require("./config/session");

const authRoutes = require("./routes/auth.routes");
const vendorRoutes = require("./routes/vendor.routes");
const adminRoutes = require("./routes/admin.routes");

const {
    requireAuth,
    requireRole
} = require("./middleware/auth.middleware");

const {
    issueCsrfToken,
    requireCsrfToken
} = require("./middleware/csrf.middleware");

const app = express();

app.disable("x-powered-by");

app.use(helmet());
app.use(express.json({ limit: "1mb" }));

// Session management
app.use(sessionMiddleware);

// CSRF token endpoint
app.get("/api/v1/csrf-token", issueCsrfToken);

// Global CSRF protection
app.use((req, res, next) => {
    const safeMethods = ["GET", "HEAD", "OPTIONS"];

    if (safeMethods.includes(req.method)) {
        return next();
    }

    return requireCsrfToken(req, res, next);
});

// Authentication routes
app.use("/api/v1/auth", authRoutes);

// Vendor application routes
app.use("/api/v1/vendors", vendorRoutes);

// Store administrator routes
app.use("/api/v1/admin", adminRoutes);

// Application health check
app.get("/api/v1/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Secure University e-Store API is running"
    });
});

// Database health check
app.get("/api/v1/health/database", async (req, res) => {
    try {
        await pool.query("SELECT 1");

        res.status(200).json({
            success: true,
            database: "connected"
        });
    } catch (error) {
        console.error("Database health check failed:", error.code);

        res.status(503).json({
            success: false,
            database: "unavailable"
        });
    }
});

// Protected route: any authenticated user
app.get("/api/v1/protected", requireAuth, (req, res) => {
    res.status(200).json({
        success: true,
        message: "Authenticated access granted",
        user: req.session.user
    });
});

// Protected route: STORE_ADMIN only
app.get("/api/v1/admin/test", requireRole("STORE_ADMIN"), (req, res) => {
    res.status(200).json({
        success: true,
        message: "Admin access granted"
    });
});

module.exports = app;
