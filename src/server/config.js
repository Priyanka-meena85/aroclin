"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { isDemoAuthEnabled, isDemoPreviewDeployment } = require("../../demo-auth");

const ROOT_DIR = path.resolve(__dirname, "..", "..");

/** Load key=value pairs from .env into process.env without overwriting existing variables. */
function loadEnvFile(envPath = path.join(ROOT_DIR, ".env")) {
  try {
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const trimmed = lines[index].trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx <= 0) continue;
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      const quote = val[0];
      if (quote === '"' || quote === "'") {
        const countQuotes = (value) => {
          let count = 0;
          let escaped = false;
          for (const character of value) {
            if (character === quote && !escaped) count += 1;
            if (character === "\\" && !escaped) escaped = true;
            else escaped = false;
          }
          return count;
        };
        let quoteCount = countQuotes(val);
        while (quoteCount % 2 !== 0 && index + 1 < lines.length) {
          val += `\n${lines[index + 1]}`;
          index += 1;
          quoteCount = countQuotes(val);
        }
        if (val[val.length - 1] === quote) val = val.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = val;
    }
  } catch (_) {
    // Ignore missing/unreadable .env in hosted runtimes.
  }
}

loadEnvFile();

const PORT = process.env.PORT || 3000;
const SEED_DB_FILE = path.join(ROOT_DIR, "clinic_db.json");
const DB_FILE = process.env.CLINIC_DB_FILE
  || (process.env.VERCEL ? path.join("/tmp", "clinic_db.json") : SEED_DB_FILE);
const REPORT_UPLOAD_DIR = process.env.VERCEL
  ? path.join("/tmp", "carewell-reports")
  : path.join(ROOT_DIR, "uploads", "reports");

const CONFIGURED_JWT_SECRET = process.env.JWT_SECRET || ((process.env.NODE_ENV === "production" || process.env.VERCEL)
  ? ""
  : crypto.createHash("sha256").update(ROOT_DIR + "_CareWell_Development_Only").digest("hex"));
if (!CONFIGURED_JWT_SECRET) {
  throw new Error("JWT_SECRET must be configured with a long random value in hosted environments.");
}

const DEMO_PREVIEW_DEPLOYMENT = process.env.DEMO_AUTH_ENABLED === "true" && isDemoPreviewDeployment(process.env);
const JWT_SECRET = DEMO_PREVIEW_DEPLOYMENT
  ? crypto.createHmac("sha256", CONFIGURED_JWT_SECRET).update("aroclin-demo-preview:demo").digest("hex")
  : CONFIGURED_JWT_SECRET;

const DEMO_AUTH_ENABLED = isDemoAuthEnabled(process.env);
const DEMO_ACCOUNTS = Object.freeze({
  patient: { email: "demo.patient@carewell.test", password: "DemoPatient!2026", name: "Demo Patient" },
  doctor: { username: "demo.doctor", password: "DemoDoctor!2026", doctorId: "ananya-rao" },
  receptionist: { username: "demo.reception", password: "DemoDesk!2026", name: "Demo Receptionist" },
  admin: { username: "demo.admin", password: "DemoAdmin!2026" }
});

const WHATSAPP_API_VERSION = process.env.WHATSAPP_API_VERSION || "v27.0";
const ALLOWED_ORIGINS = new Set(
  [
    ...(process.env.ALLOWED_ORIGINS || "http://localhost:3000,http://127.0.0.1:3000,https://clinic-demo-self-xi.vercel.app,https://arolin.vercel.app")
      .split(",")
      .map((origin) => origin.trim()),
    String(process.env.SITE_URL || "").trim().replace(/\/$/, ""),
    process.env.VERCEL_URL ? `https://${String(process.env.VERCEL_URL).trim()}` : ""
  ].filter(Boolean)
);

module.exports = {
  ROOT_DIR,
  PORT,
  SEED_DB_FILE,
  DB_FILE,
  REPORT_UPLOAD_DIR,
  JWT_SECRET,
  DEMO_PREVIEW_DEPLOYMENT,
  DEMO_AUTH_ENABLED,
  DEMO_ACCOUNTS,
  WHATSAPP_API_VERSION,
  ALLOWED_ORIGINS
};
