"use strict";

const { acquireDb } = require("../db");
const { applySecurityAndCorsHeaders, sendJson } = require("../http");
const { checkRateLimit } = require("../security");
const { serveStaticAsset } = require("../static");
const { handleAdminAndAutomationRoutes } = require("./admin");
const { handleAppointmentRoutes } = require("./appointments");
const { handleAuthRoutes } = require("./auth");
const { handleClinicalRoutes } = require("./clinical");
const { handleDoctorAndQueueRoutes } = require("./doctors");
const { handlePatientRoutes } = require("./patients");
const { handlePublicRoutes } = require("./public");

// Public health/config/feedback/cron routes evaluated before generic per-IP API rate limits.
const PRE_LIMIT_ROUTES = new Set([
  "/api/health",
  "/api/public-config",
  "/api/cron/process-messages",
  "/api/feedback",
  "/api/admin/feedback"
]);

const API_ROUTE_HANDLERS = [
  handleAuthRoutes,
  handleDoctorAndQueueRoutes,
  handleAppointmentRoutes,
  handlePatientRoutes,
  handleClinicalRoutes,
  handleAdminAndAutomationRoutes,
  handlePublicRoutes
];

function resolveClientIp(req) {
  const trustProxy = Boolean(process.env.VERCEL || process.env.TRUST_PROXY === "1");
  if (trustProxy) {
    const realIp = String(req.headers["x-vercel-forwarded-for"] || req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "")
      .split(",")[0]
      .trim()
      .slice(0, 64);
    if (realIp) return realIp;
  }
  return req.socket?.remoteAddress || "127.0.0.1";
}

async function handleHttpRequest(req, res) {
  const parsedUrl = new URL(req.url || "/", "http://localhost");
  const pathname = parsedUrl.pathname;
  const searchParams = parsedUrl.searchParams;
  const clientIp = resolveClientIp(req);
  const { db, release } = await acquireDb();
  req._clinicDb = db;
  // Hold the response until database writes are done (serverless may freeze after responding).
  const originalEnd = res.end.bind(res);
  res.end = (...args) => {
    release()
      .catch((error) => console.error("DB persist error:", error.message))
      .then(() => originalEnd(...args));
    return res;
  };
  res.once("close", () => { release().catch(() => {}); });

  applySecurityAndCorsHeaders(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const ctx = { req, res, pathname, searchParams, clientIp, db };
  const isApiPath = pathname.startsWith("/api/");
  const isPortalStaticProxy = pathname === "/api/index" && searchParams.has("portal");

  if (!isApiPath) {
    if (await handlePublicRoutes(ctx)) return;
    serveStaticAsset(req, res, pathname, searchParams);
    return;
  }

  if (PRE_LIMIT_ROUTES.has(pathname)) {
    if (await handlePublicRoutes(ctx)) return;
    if (await handleAdminAndAutomationRoutes(ctx)) return;
  }

  if (!isPortalStaticProxy) {
    const rateCheck = checkRateLimit(clientIp, 80, 60000);
    if (!rateCheck.allowed) {
      sendJson(res, 429, { error: rateCheck.error });
      return;
    }
    for (const handler of API_ROUTE_HANDLERS) {
      if (await handler(ctx)) return;
    }
  }

  serveStaticAsset(req, res, pathname, searchParams);
}

module.exports = { handleHttpRequest, resolveClientIp };
