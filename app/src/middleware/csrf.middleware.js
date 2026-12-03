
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

function requireCsrfToken(req, res, next) {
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
