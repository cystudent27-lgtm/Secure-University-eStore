
const crypto = require("crypto");

function issueCsrfToken(req, res) {
    if (!req.session) {
        return res.status(500).json({
            success: false,
            message: "Session is not available"
        });
    }

    if (!req.session.csrfToken) {
        req.session.csrfToken = crypto.randomBytes(32).toString("hex");
    }

    req.session.save((error) => {
        if (error) {
            console.error(
                "CSRF token save error:",
                error.code || "UNKNOWN_ERROR"
            );

            return res.status(500).json({
                success: false,
                message: "Unable to create CSRF token"
            });
        }

        return res.status(200).json({
            success: true,
            csrfToken: req.session.csrfToken
        });
    });
}

function isTrustedRequestOrigin(req) {
    const configuredOrigins = [
        process.env.PUBLIC_APP_URL,
        ...(process.env.CSRF_TRUSTED_ORIGINS || "").split(",")
    ].filter(Boolean);

    const trustedOrigins = new Set();

    for (const value of configuredOrigins) {
        try {
            trustedOrigins.add(new URL(value.trim()).origin);
        } catch {
            // Ignore invalid configured origins.
        }
    }

    const origin = req.get("Origin");
    const referer = req.get("Referer");

    if (!origin && !referer) {
        return false;
    }

    for (const value of [origin, referer].filter(Boolean)) {
        try {
            const parsed = new URL(value);

            if (!trustedOrigins.has(parsed.origin)) {
                return false;
            }
        } catch {
            return false;
        }
    }

    return true;
}

function requireCsrfToken(req, res, next) {
    if (!isTrustedRequestOrigin(req)) {
        return res.status(403).json({
            success: false,
            message: "Untrusted or missing request origin"
        });
    }

    const sessionToken = req.session?.csrfToken;
    const requestToken = req.get("X-CSRF-Token");

    if (
        typeof sessionToken !== "string" ||
        typeof requestToken !== "string"
    ) {
        return res.status(403).json({
            success: false,
            message: "Invalid or missing CSRF token"
        });
    }

    const sessionBuffer = Buffer.from(sessionToken);
    const requestBuffer = Buffer.from(requestToken);

    if (
        sessionBuffer.length !== requestBuffer.length ||
        !crypto.timingSafeEqual(sessionBuffer, requestBuffer)
    ) {
        return res.status(403).json({
            success: false,
            message: "Invalid or missing CSRF token"
        });
    }

    next();
}

module.exports = {
    issueCsrfToken,
    requireCsrfToken
};
