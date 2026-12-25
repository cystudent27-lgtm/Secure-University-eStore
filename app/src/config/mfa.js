const crypto = require("crypto");

function getKey() {
  const value = process.env.MFA_ENCRYPTION_KEY;

  if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error("MFA_ENCRYPTION_KEY must be a 64-character hex key");
  }

  return Buffer.from(value, "hex");
}

function encryptSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);

  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final()
  ]);

  const tag = cipher.getAuthTag();

  return [
    "v1",
    iv.toString("hex"),
    tag.toString("hex"),
    encrypted.toString("hex")
  ].join(":");
}

function decryptSecret(value) {
  const parts = String(value || "").split(":");

  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted MFA secret");
  }

  const [, ivHex, tagHex, encryptedHex] = parts;

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getKey(),
    Buffer.from(ivHex, "hex")
  );

  decipher.setAuthTag(Buffer.from(tagHex, "hex"));

  return Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, "hex")),
    decipher.final()
  ]).toString("utf8");
}

function base32(buffer) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += alphabet[(value << (5 - bits)) & 31];
  }

  return output;
}

function generateSecret() {
  return base32(crypto.randomBytes(20));
}

function decodeBase32(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = String(secret || "").replace(/=+$/g, "").toUpperCase();

  let bits = 0;
  let value = 0;
  const output = [];

  for (const char of clean) {
    const index = alphabet.indexOf(char);

    if (index < 0) {
      throw new Error("Invalid Base32 secret");
    }

    value = (value << 5) | index;
    bits += 5;

    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(output);
}

function generateTotp(secret, time = Date.now()) {
  const key = decodeBase32(secret);
  const counter = Math.floor(time / 30000);

  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));

  const digest = crypto
    .createHmac("sha1", key)
    .update(message)
    .digest();

  const offset = digest[digest.length - 1] & 0x0f;

  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  return String(binary % 1000000).padStart(6, "0");
}

function verifyTotp(secret, token) {
  if (!/^\d{6}$/.test(String(token || ""))) {
    return false;
  }

  const now = Date.now();

  for (const offset of [-30000, 0, 30000]) {
    const expected = generateTotp(secret, now + offset);

    const a = Buffer.from(expected);
    const b = Buffer.from(String(token));

    if (crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }

  return false;
}

module.exports = {
  encryptSecret,
  decryptSecret,
  generateSecret,
  generateTotp,
  verifyTotp
};