const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");

test("T10 - Order security", () => { const s = read("app/src/routes/orders.routes.js"); assert.match(s, /FOR UPDATE/i); assert.match(s, /PENDING_PAYMENT/); assert.match(s, /item\.price/); });
test("T11 - Webhook security", () => { const s = read("app/src/routes/payments.routes.js"); assert.match(s, /createHmac/); assert.match(s, /timingSafeEqual/); assert.match(s, /WEBHOOK_WINDOW_MS/); assert.match(s, /webhook_event_id/); assert.match(s, /PAYMENT_DETAILS_MISMATCH/); });
test("T12a - Login protection", () => { const s = read("app/src/routes/auth.routes.js"); assert.match(s, /rateLimit/); assert.match(s, /LOGIN_ATTEMPTS/); assert.match(s, /locked_until/); assert.match(s, /LOGIN_LOCKED/); });
test("T12b - MFA encryption", () => { const s = read("app/src/config/mfa.js"); assert.match(s, /aes-256-gcm/i); assert.match(s, /createCipheriv/); assert.match(s, /createDecipheriv/); });
test("T12b - MFA routes", () => { const s = read("app/src/routes/mfa.routes.js"); assert.match(s, /\/mfa\/setup/); assert.match(s, /\/mfa\/verify/); });
test("CSRF protection", () => { const s = read("app/src/app.js"); assert.match(s, /requireCsrfToken/); assert.match(s, /csrf-token/); });
