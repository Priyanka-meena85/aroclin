"use strict";

const { ALLOWED_ORIGINS } = require("./config");
const { verifyJwt } = require("./security");

function parseJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = "";
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      body += chunk;
      if (body.length > maxBytes) {
        settled = true;
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      if (settled) return;
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (_) {
        reject(new Error("Invalid JSON body"));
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

function getAuthClaims(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) return verifyJwt(authHeader.slice(7).trim());
  const cookieHeader = String(req.headers.cookie || "");
  const sessionCookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("carewell_session="));
  return sessionCookie ? verifyJwt(decodeURIComponent(sessionCookie.slice("carewell_session=".length))) : null;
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
  const claims = getAuthClaims(req);
  if (!claims) {
    sendJson(res, 401, { error: "Authentication required. Valid Bearer token missing or expired." });
    return null;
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
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://unpkg.com https://www.gstatic.com https://apis.google.com https://www.clarity.ms https://scripts.clarity.ms https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-src https://maps.google.com https://www.google.com https://*.firebaseapp.com https://accounts.google.com; img-src 'self' data: https:; connect-src 'self' https://apis.google.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://firestore.googleapis.com https://www.clarity.ms https://b.clarity.ms https://www.google-analytics.com;"
  );

  const reqOrigin = req.headers.origin;
  if (reqOrigin && ALLOWED_ORIGINS.has(reqOrigin)) {
    res.setHeader("Access-Control-Allow-Origin", reqOrigin);
  } else if (!reqOrigin) {
    res.setHeader("Access-Control-Allow-Origin", "http://localhost:3000");
  }
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CSRF-Token, X-CareWell-Signature");
  res.setHeader("Access-Control-Allow-Credentials", "true");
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
