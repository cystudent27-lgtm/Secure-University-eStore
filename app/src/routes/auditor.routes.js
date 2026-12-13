
const express = require("express");
const pool = require("../config/database");
const {
    requireAuth,
    requireRole
} = require("../middleware/auth.middleware");

const router = express.Router();

// Read audit logs - SECURITY_AUDITOR only
router.get(
    "/audit-logs",
    requireAuth,
    requireRole("SECURITY_AUDITOR"),
    async (req, res) => {
        try {
            const limit = Math.min(
                Math.max(Number.parseInt(req.query.limit, 10) || 50, 1),
                100
            );

            const offset = Math.max(
                Number.parseInt(req.query.offset, 10) || 0,
                0
            );

            const [logs] = await pool.execute(
                `SELECT
                    a.audit_id,
                    a.admin_id,
                    u.full_name AS admin_name,
                    a.action,
                    a.entity_type,
                    a.entity_id,
                    a.reason,
                    a.ip_address,
                    a.created_at
                FROM AUDIT_LOG a
                LEFT JOIN USERS u ON u.user_id = a.admin_id
                ORDER BY a.created_at DESC, a.audit_id DESC
                LIMIT ? OFFSET ?`,
                [limit, offset]
            );

            return res.status(200).json({
                success: true,
                count: logs.length,
                limit,
                offset,
                logs
            });
        } catch (error) {
            console.error("Audit logs error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve audit logs"
            });
        }
    }
);

// Read security events - SECURITY_AUDITOR only
router.get(
    "/security-events",
    requireAuth,
    requireRole("SECURITY_AUDITOR"),
    async (req, res) => {
        try {
            const limit = Math.min(
                Math.max(Number.parseInt(req.query.limit, 10) || 50, 1),
                100
            );

            const offset = Math.max(
                Number.parseInt(req.query.offset, 10) || 0,
                0
            );

            const [events] = await pool.execute(
                `SELECT
                    e.event_id,
                    e.user_id,
                    u.full_name AS user_name,
                    e.event_type,
                    e.severity,
                    e.source_ip,
                    e.description,
                    e.endpoint,
                    e.created_at
                FROM SECURITY_EVENTS e
                LEFT JOIN USERS u ON u.user_id = e.user_id
                ORDER BY e.created_at DESC, e.event_id DESC
                LIMIT ? OFFSET ?`,
                [limit, offset]
            );

            return res.status(200).json({
                success: true,
                count: events.length,
                limit,
                offset,
                events
            });
        } catch (error) {
            console.error("Security events error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve security events"
            });
        }
    }
);

module.exports = router;
