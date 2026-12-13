
const express = require("express");
const path = require("path");
const helmet = require("helmet");

const pool = require("./config/database");
const sessionMiddleware = require("./config/session");

const authRoutes = require("./routes/auth.routes");
const passwordResetRoutes = require("./routes/password-reset.routes");
const vendorRoutes = require("./routes/vendor.routes");
const adminRoutes = require("./routes/admin.routes");
const auditorRoutes = require("./routes/auditor.routes");
const categoryRoutes = require("./routes/category.routes");
const productRoutes = require("./routes/product.routes");
const cartRoutes = require("./routes/cart.routes");
const orderRoutes = require("./routes/orders.routes");
const paymentsRoutes = require("./routes/payments.routes");
const paylabRoutes = require("./routes/paylab.routes");
const internalPaymentsRoutes = require("./routes/internal-payments.routes");

const {
    requireAuth,
    requireRole
} = require("./middleware/auth.middleware");

const {
    issueCsrfToken,
    requireCsrfToken
} = require("./middleware/csrf.middleware");

const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(helmet());

app.use(
    "/uploads",
    express.static(path.join(__dirname, "../uploads"), {
        dotfiles: "deny",
        index: false
    })
);

app.use(express.json({
    limit: "1mb",
    verify: (req, res, buf) => {
        if (req.originalUrl === "/api/v1/payments/webhook") {
            req.rawBody = Buffer.from(buf);
        }
    }
}));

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

    if (
        req.method === "POST" &&
        req.path === "/api/v1/payments/webhook"
    ) {
        return next();
    }

    return requireCsrfToken(req, res, next);
});

// Authentication routes
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/auth", passwordResetRoutes);

// Vendor application routes
app.use("/api/v1/vendors", vendorRoutes);

// Store administrator routes
app.use("/api/v1/admin", adminRoutes);

// Security auditor routes
app.use("/api/v1/auditor", auditorRoutes);

app.use("/api/v1/categories", categoryRoutes);
app.use("/api/v1/products", productRoutes);
app.use("/api/v1/cart", cartRoutes);
app.use("/api/v1/orders", orderRoutes);
app.use("/api/v1/payments", paymentsRoutes);
app.use("/paylab", paylabRoutes);
app.use("/internal", internalPaymentsRoutes);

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
