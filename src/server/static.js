"use strict";

const fs = require("fs");
const path = require("path");
const { ROOT_DIR } = require("./config");
const { getAuthClaims } = require("./http");

// Static file allowlist: only browser assets are served, never server code, data, docs or tooling.
const PUBLIC_STATIC_EXTENSIONS = new Set([".html", ".js", ".css", ".png", ".jpg", ".jpeg", ".svg", ".webmanifest", ".txt", ".xml"]);
const PRIVATE_STATIC_DIRS = new Set(["node_modules", "generated", "prisma", "supabase", "tests", "scripts", "agyp", "uploads", "api", "src"]);
const PRIVATE_STATIC_FILES = new Set(["server.js", "demo-auth.js", "firebase-otp.js", "firebase-patient.js", "vercel.json", "package.json", "package-lock.json", "clinic_db.json"]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml"
};

const PORTAL_NAMES = new Set(["patient", "doctor", "receptionist", "admin"]);
const STATIC_ROLE_BY_FILE = {
  "patient.html": "patient",
  "patient.js": "patient",
  "doctor.html": "doctor",
  "doctor.js": "doctor",
  "receptionist.html": "receptionist",
  "receptionist.js": "receptionist",
  "admin.html": "admin",
  "admin.js": "admin"
};

function isPublicStaticFile(relativePath) {
  const parts = String(relativePath || "").split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return false;
  if (parts.some((part) => part.startsWith("."))) return false;
  if (parts.length > 1 && PRIVATE_STATIC_DIRS.has(parts[0])) return false;
  if (parts.length === 1 && PRIVATE_STATIC_FILES.has(parts[0])) return false;
  return PUBLIC_STATIC_EXTENSIONS.has(path.extname(parts[parts.length - 1]).toLowerCase());
}

function injectDynamicSeoTags(htmlContent) {
  const googleVerification = String(process.env.GOOGLE_SEARCH_CONSOLE_VERIFICATION || "").trim();
  const bingVerification = String(process.env.BING_SITE_VERIFICATION || "").trim();
  const clarityProjectId = String(process.env.MICROSOFT_CLARITY_PROJECT_ID || "").trim();
  const googleAnalyticsId = String(process.env.GOOGLE_ANALYTICS_ID || "").trim();
  const verificationTags = [
    googleVerification ? `<meta name="google-site-verification" content="${googleVerification.replace(/[<>"']/g, "")}">` : "",
    bingVerification ? `<meta name="msvalidate.01" content="${bingVerification.replace(/[<>"']/g, "")}">` : ""
  ].filter(Boolean).join("\n");
  const clarityScript = clarityProjectId
    ? `<script type="text/javascript">(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)})(window,document,"clarity","script","${clarityProjectId.replace(/[^a-zA-Z0-9]/g, "")}");</script>`
    : "";
  const googleAnalyticsScript = /^G-[A-Z0-9]+$/.test(googleAnalyticsId)
    ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${googleAnalyticsId}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${googleAnalyticsId}',{anonymize_ip:true});</script>`
    : "";
  return Buffer.from(
    String(htmlContent).replace("<!-- SEO_DYNAMIC_TAGS -->", `${verificationTags}\n${googleAnalyticsScript}\n${clarityScript}`)
  );
}

function serveStaticAsset(req, res, pathname, searchParams) {
  const portalName = String(searchParams.get("portal") || "");
  const portalRoute = pathname === "/api/index" && PORTAL_NAMES.has(portalName);
  const portalAsset = portalRoute ? String(searchParams.get("asset") || "") : "";

  if (portalRoute && portalAsset && portalAsset !== `${portalName}.js`) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403 Forbidden");
    return;
  }
  if (!portalRoute && pathname.startsWith("/api/")) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 Not Found");
    return;
  }

  let targetPath = portalRoute
    ? (portalAsset || `${portalName}.html`)
    : pathname === "/"
      ? "index.html"
      : pathname === "/tv-display"
        ? "tv.html"
        : pathname.replace(/^\/+/, "");
  if (!path.extname(targetPath) && fs.existsSync(path.join(ROOT_DIR, targetPath + ".html"))) {
    targetPath += ".html";
  }
  const filePath = path.resolve(ROOT_DIR, targetPath);

  if (!filePath.startsWith(ROOT_DIR + path.sep) && filePath !== path.join(ROOT_DIR, "index.html")) {
    res.writeHead(403);
    res.end("Forbidden Path Traversal Attempt Blocked.");
    return;
  }
  if (!isPublicStaticFile(path.relative(ROOT_DIR, filePath))) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403 Forbidden");
    return;
  }

  const requiredRole = STATIC_ROLE_BY_FILE[path.basename(filePath)];
  if (requiredRole) {
    const claims = getAuthClaims(req);
    if (!claims) {
      res.writeHead(302, { Location: `/login?role=${requiredRole}`, "Cache-Control": "no-store" });
      res.end();
      return;
    }
    if (claims.role !== requiredRole) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      res.end("Forbidden: staff or patient role required.");
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
  }

  if (filePath.endsWith(".map")) {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }

  const extname = String(path.extname(filePath)).toLowerCase();
  const contentType = MIME_TYPES[extname] || "application/octet-stream";

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === "ENOENT") {
        res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<h1>404 Not Found - aroclin</h1>");
      } else {
        res.writeHead(500);
        res.end("Internal Server Error");
      }
      return;
    }

    const output = filePath.endsWith(".html") ? injectDynamicSeoTags(content) : content;
    const isImmutableAsset = [".js", ".css", ".png", ".jpg", ".svg", ".webmanifest"].includes(extname);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": isImmutableAsset ? "public, max-age=86400" : "public, max-age=300"
    });
    res.end(output);
  });
}

module.exports = {
  isPublicStaticFile,
  serveStaticAsset
};
