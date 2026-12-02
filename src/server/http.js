"use strict";

const { ALLOWED_ORIGINS } = require("./config");
const { verifyCsrfToken, verifyJwt } = require("./security");

function parseJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const declaredLength = Number(req.headers?.["content-length"]);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      req.pause();
      if (req.res) req.res.once("finish", () => req.destroy());
      reject(Object.assign(new Error("Payload too large."), { statusCode: 413 }));
      return;
    }
    const chunks = [];
    let totalBytes = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        settled = true;
        req.pause();
        if (req.res) req.res.once("finish", () => req.destroy());
        reject(Object.assign(new Error("Payload too large."), { statusCode: 413 }));
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      if (settled) return;
      try {
        const raw = chunks.length ? Buffer.concat(chunks).toString("utf8") : "";
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        reject(Object.assign(new Error("Invalid JSON body."), { statusCode: 400 }));
      }
    });
    req.on("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function isTokenActiveInDb(claims, db) {
  if (!claims) return false;
  if (!db) return true;
  if (claims.jti && Array.isArray(db.revokedTokens)) {
    if (db.revokedTokens.some((entry) => entry && entry.jti === claims.jti)) return false;
  }
  if (claims.staffId && ["doctor", "receptionist", "admin"].includes(claims.role) && Array.isArray(db.staffAccounts)) {
    const account = db.staffAccounts.find((item) => item.id === claims.staffId);
    if (account && account.active === false) return false;
  }
  return true;
}

function extractAuthContext(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    const claims = verifyJwt(authHeader.slice(7).trim());
    return { claims: isTokenActiveInDb(claims, req._clinicDb) ? claims : null, viaCookie: false };
  }
  const cookieHeader = String(req.headers.cookie || "");
  const sessionCookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("carewell_session="));
  if (!sessionCookie) return { claims: null, viaCookie: false };
  const claims = verifyJwt(decodeURIComponent(sessionCookie.slice("carewell_session=".length)));
  return { claims: isTokenActiveInDb(claims, req._clinicDb) ? claims : null, viaCookie: true };
}

function getAuthClaims(req) {
  return extractAuthContext(req).claims;
}

function setSessionCookie(req, res, token) {
  const parts = [`carewell_session=${encodeURIComponent(token)}`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=86400"];
  if (process.env.VERCEL || req.socket?.encrypted || req.headers["x-forwarded-proto"] === "https") {
    parts.push("Secure");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", "carewell_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
}

function requireAuth(req, res, allowedRoles = []) {
  const { claims, viaCookie } = extractAuthContext(req);
  if (!claims) {
    sendJson(res, 401, { error: "Authentication required. Valid session missing or expired." });
    return null;
  }
  const method = String(req.method || "GET").toUpperCase();
  if (viaCookie && !["GET", "HEAD", "OPTIONS"].includes(method)) {
    const csrfHeader = req.headers["x-csrf-token"];
    if (!verifyCsrfToken(csrfHeader)) {
      sendJson(res, 403, { error: "Invalid or missing CSRF token. Refresh the page and try again." });
      return null;
    }
  }
  if (allowedRoles.length && !allowedRoles.includes(claims.role)) {
    sendJson(res, 403, { error: "Forbidden: Insufficient role permissions." });
    return null;
  }
  return claims;
}

function applySecurityAndCorsHeaders(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  res.setHeader("X-XSS-Protection", "1; mode=block");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://unpkg.com https://www.gstatic.com https://apis.google.com https://www.clarity.ms https://scripts.clarity.ms https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-src https://maps.google.com https://www.google.com https://*.firebaseapp.com https://accounts.google.com; img-src 'self' data: https:; connect-src 'self' https://apis.google.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://firestore.googleapis.com https://api.resend.com https://www.clarity.ms https://b.clarity.ms https://www.google-analytics.com;"
  );

  const reqOrigin = req.headers.origin;
  if (reqOrigin && ALLOWED_ORIGINS.has(reqOrigin)) {
    res.setHeader("Access-Control-Allow-Origin", reqOrigin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
  }
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CSRF-Token, X-CareWell-Signature");
}

module.exports = {
  parseJsonBody,
  sendJson,
  getAuthClaims,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  applySecurityAndCorsHeaders
};
