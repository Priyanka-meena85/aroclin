"use strict";

const crypto = require("crypto");
const { JWT_SECRET } = require("./config");

const MAX_RATE_LIMIT_ENTRIES = 10000;
const MAX_CSRF_TOKENS = 5000;

const rateLimits = new Map();
const csrfTokens = new Set();

function pruneRateLimits(now) {
  if (rateLimits.size < MAX_RATE_LIMIT_ENTRIES) return;
  for (const [key, entry] of rateLimits.entries()) {
    if (entry.expiresAt <= now && entry.lockedUntil <= now) {
      rateLimits.delete(key);
    }
  }
  if (rateLimits.size >= MAX_RATE_LIMIT_ENTRIES) {
    const oldestKey = rateLimits.keys().next().value;
    if (oldestKey !== undefined) rateLimits.delete(oldestKey);
  }
}

function checkRateLimit(ip, maxRequests = 80, windowMs = 60000) {
  const now = Date.now();
  pruneRateLimits(now);
  const record = rateLimits.get(ip) || { count: 0, expiresAt: now + windowMs, lockedUntil: 0 };
  if (record.lockedUntil > now) {
    return { allowed: false, error: "Too many requests. Please wait a moment and try again." };
  }
  if (now > record.expiresAt) {
    record.count = 1;
    record.expiresAt = now + windowMs;
  } else {
    record.count += 1;
    if (record.count > maxRequests) {
      record.lockedUntil = now + 5 * 60 * 1000;
      rateLimits.set(ip, record);
      return { allowed: false, error: "Rate limit exceeded. Temporary 5 min cooldown active." };
    }
  }
  rateLimits.set(ip, record);
  return { allowed: true };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derivedKey = crypto.pbkdf2Sync(password, salt, 100000, 64, "sha512").toString("hex");
  return { salt, hash: derivedKey };
}

function verifyPassword(password, salt, storedHash) {
  const { hash } = hashPassword(password, salt);
  const expected = Buffer.from(String(storedHash || ""), "hex");
  const actual = Buffer.from(hash, "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
}

function createJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const now = Date.now();
  const claims = Buffer.from(JSON.stringify({
    ...payload,
    jti: payload.jti || crypto.randomBytes(12).toString("hex"),
    iat: payload.iat ?? now,
    exp: payload.exp ?? (now + 86400000)
  })).toString("base64url");
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${claims}`).digest("base64url");
  return `${header}.${claims}.${sig}`;
}

function verifyJwt(token) {
  try {
    const [h, c, s] = token.split(".");
    const expected = crypto.createHmac("sha256", JWT_SECRET).update(`${h}.${c}`).digest("base64url");
    if (!crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected))) return null;
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    if (Date.now() > claims.exp) return null;
    return claims;
  } catch (_) {
    return null;
  }
}

function safeSecretEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function issueCsrfToken() {
  const nonce = crypto.randomBytes(16).toString("hex");
  const exp = Date.now() + 24 * 60 * 60 * 1000;
  const payload = `${nonce}.${exp}`;
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(`csrf:${payload}`).digest("hex");
  return `${payload}.${sig}`;
}

function verifyCsrfToken(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return false;
    const [nonce, expStr, sig] = parts;
    const exp = Number(expStr);
    if (!nonce || !Number.isFinite(exp) || Date.now() > exp) return false;
    const expected = crypto.createHmac("sha256", JWT_SECRET).update(`csrf:${nonce}.${expStr}`).digest("hex");
    return safeSecretEqual(sig, expected);
  } catch (_) {
    return false;
  }
}

module.exports = {
  checkRateLimit,
  hashPassword,
  verifyPassword,
  createJwt,
  verifyJwt,
  safeSecretEqual,
  issueCsrfToken,
  verifyCsrfToken
};
