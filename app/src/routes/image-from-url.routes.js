const dns = require("node:dns").promises;
const net = require("node:net");
const https = require("node:https");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const pool = require("../config/database");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const router = require("express").Router();
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

function isPublicIPv4(ip) {
    if (net.isIP(ip) !== 4) return false;
    const p = ip.split(".").map(Number);
    const [a, b] = p;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0) return false;
    if (a === 192 && b === 2) return false;
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return false;
    if (a === 203 && b === 0) return false;
    return true;
}

async function resolvePinnedIPv4(hostname) {
    const records = await dns.resolve4(hostname);
    if (!records.length || records.some(ip => !isPublicIPv4(ip))) {
        throw new Error("Host resolves to a non-public address");
    }
    return records[0];
}

function downloadHttps(url, ip) {
    return new Promise((resolve, reject) => {
        const req = https.request({
            protocol: "https:",
            hostname: ip,
            family: 4,
            port: 443,
            method: "GET",
            path: `${url.pathname}${url.search}`,
            servername: url.hostname,
            headers: { Host: url.host, Accept: "image/jpeg,image/png,image/webp" },
            agent: false,
            rejectUnauthorized: true,
            timeout: 8000
        }, response => {
            if (response.statusCode >= 300 && response.statusCode < 400) {
                response.resume();
                return reject(new Error("Redirects are not permitted"));
            }
            if (response.statusCode !== 200) {
                response.resume();
                return reject(new Error("Image host returned a non-200 response"));
            }
            const mime = String(response.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
            if (!ALLOWED_MIME.has(mime)) {
                response.resume();
                return reject(new Error("Unsupported image content type"));
            }
            const declared = Number(response.headers["content-length"] || 0);
            if (declared > MAX_BYTES) {
                response.destroy();
                return reject(new Error("Image exceeds 5 MB"));
            }
            const chunks = [];
            let size = 0;
            response.on("data", chunk => {
                size += chunk.length;
                if (size > MAX_BYTES) {
                    response.destroy(new Error("Image exceeds 5 MB"));
                    return;
                }
                chunks.push(chunk);
            });
            response.on("end", () => resolve({ buffer: Buffer.concat(chunks), mime }));
            response.on("error", reject);
        });
        req.on("timeout", () => req.destroy(new Error("Image request timed out")));
        req.on("error", reject);
        req.end();
    });
}

router.post("/:productId/image-from-url", requireAuth, requireRole("VENDOR"), async (req, res) => {
    let savedPath = null;
    try {
        const rawId = req.params.productId;
        if (!/^[1-9]\d*$/.test(rawId) || !Number.isSafeInteger(Number(rawId))) {
            return res.status(400).json({ success: false, message: "Invalid product ID" });
        }
        const productId = Number(rawId);
        const [vendors] = await pool.execute(
            "SELECT vendor_id FROM VENDORS WHERE user_id = ? AND approval_status = ?",
            [req.session.user.user_id, "APPROVED"]
        );
        if (!vendors.length) {
            return res.status(403).json({ success: false, message: "Approved vendor account required" });
        }
        const vendorId = vendors[0].vendor_id;
        const [owned] = await pool.execute(
            "SELECT product_id FROM PRODUCTS WHERE product_id = ? AND vendor_id = ?",
            [productId, vendorId]
        );
        if (!owned.length) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }

        if (!req.body || typeof req.body.image_url !== "string" || req.body.image_url.length > 2048) {
            return res.status(400).json({ success: false, message: "A valid image_url is required" });
        }
        const url = new URL(req.body.image_url);
        if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") {
            return res.status(400).json({ success: false, message: "Only HTTPS URLs on port 443 are permitted" });
        }
        const allowlist = String(process.env.IMAGE_FETCH_ALLOWED_HOSTS || "")
            .split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
        if (!allowlist.includes(url.hostname.toLowerCase()) || net.isIP(url.hostname)) {
            return res.status(403).json({ success: false, message: "Image hostname is not allowlisted" });
        }

        const pinnedIp = await resolvePinnedIPv4(url.hostname);
        const downloaded = await downloadHttps(url, pinnedIp);
        const { fileTypeFromBuffer } = await import("file-type");
        const detected = await fileTypeFromBuffer(downloaded.buffer);
        if (!detected || !ALLOWED_MIME.has(detected.mime) || detected.mime !== downloaded.mime) {
            return res.status(400).json({ success: false, message: "Image content does not match its declared type" });
        }

        const extension = detected.mime === "image/jpeg" ? "jpg" : detected.mime.split("/")[1];
        const filename = `${crypto.randomUUID()}.${extension}`;
        const uploadDir = path.resolve(__dirname, "../../uploads/products");
        await fs.mkdir(uploadDir, { recursive: true });
        savedPath = path.join(uploadDir, filename);
        await fs.writeFile(savedPath, downloaded.buffer, { flag: "wx", mode: 0o644 });

        const localUrl = `/uploads/products/${filename}`;
        const [updated] = await pool.execute(
            "UPDATE PRODUCTS SET image_url = ? WHERE product_id = ? AND vendor_id = ?",
            [localUrl, productId, vendorId]
        );
        if (!updated.affectedRows) {
            await fs.unlink(savedPath).catch(() => {});
            savedPath = null;
            return res.status(404).json({ success: false, message: "Product not found or unchanged" });
        }
        return res.status(200).json({ success: true, message: "Product image imported safely", product_id: productId, image_url: localUrl });
    } catch (error) {
        if (savedPath) await fs.unlink(savedPath).catch(() => {});
        const clientErrors = [
            "Invalid URL", "Host resolves to a non-public address", "Redirects are not permitted",
            "Image host returned a non-200 response", "Unsupported image content type",
            "Image exceeds 5 MB", "Image request timed out", "Only HTTPS URLs on port 443 are permitted",
            "Image content does not match its declared type"
        ];
        const message = clientErrors.includes(error.message) ? error.message : "Image URL could not be fetched safely";
        const status = message === "Image URL could not be fetched safely" ? 502 : 400;
        return res.status(status).json({ success: false, message });
    }
});

module.exports = router;
