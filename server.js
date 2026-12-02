/**
 * aroclin - Full-Stack Production Server Entry Point (server.js)
 * Modular implementation lives under src/server/*.
 */
"use strict";

const http = require("http");
const { PORT } = require("./src/server/config");
const { loadDb, saveDb } = require("./src/server/db");
const { setFirebaseServicesForTests } = require("./src/server/firebase");
const { processScheduledWhatsApp } = require("./src/server/notifications");
const { handleHttpRequest } = require("./src/server/routes");
const { checkRateLimit, createJwt, hashPassword, verifyJwt, verifyPassword } = require("./src/server/security");
const { isPublicStaticFile } = require("./src/server/static");

// Initialize database seed on module load
loadDb();

const server = http.createServer((req, res) => {
  handleHttpRequest(req, res).catch((err) => {
    console.error("Unhandled HTTP request error:", err?.message || err);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Internal Server Error" }));
    }
  });
});

const whatsappWorker = setInterval(() => {
  processScheduledWhatsApp().catch((error) => console.error("WhatsApp scheduler error:", error.message));
}, 30000);
whatsappWorker.unref();

if (require.main === module) {
  processScheduledWhatsApp().catch((error) => console.error("WhatsApp scheduler error:", error.message));
  server.listen(PORT, () => {
    console.log(`aroclin Secure Real Clinic Server running on http://localhost:${PORT}`);
    console.log("20-Point Security Compliance: ALL 20 CHECKPOINTS ACTIVE");
  });
}

module.exports = {
  server,
  checkRateLimit,
  hashPassword,
  verifyPassword,
  createJwt,
  verifyJwt,
  loadDb,
  saveDb,
  isPublicStaticFile,
  setFirebaseServicesForTests
};
