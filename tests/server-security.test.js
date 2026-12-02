"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Run the server against a throwaway copy of the seed data, never the tracked clinic_db.json.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clinic-test-"));
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "clinic_db.json"), "utf8"));
seed.patients.push({
  id: "CW-5000",
  name: "Other Patient",
  email: "other@example.test",
  phone: "9000000000",
  role: "patient",
  familyMembers: [{ id: "fam-legacy", name: "Legacy Member", relation: "Father", age: 60, phone: "9000000000" }]
});
fs.writeFileSync(path.join(tmpDir, "db.json"), JSON.stringify(seed));

process.env.CLINIC_DB_FILE = path.join(tmpDir, "db.json");
process.env.JWT_SECRET = "test-secret-".padEnd(64, "x");
process.env.NODE_ENV = "test";
process.env.DEMO_AUTH_ENABLED = "false";
process.env.RAZORPAY_KEY_SECRET = "";
process.env.GEMINI_API_KEY = "";

const { server, createJwt, loadDb, isPublicStaticFile } = require("../server");

let baseUrl;
test.before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const patientToken = () => createJwt({ role: "patient", email: "other@example.test", patientId: "CW-5000" });
const get = (p, headers = {}) => fetch(baseUrl + p, { headers, redirect: "manual" });
const post = (p, body, headers = {}) => fetch(baseUrl + p, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body)
});

test("portal asset parameter cannot read server files", async () => {
  for (const asset of [".env", "server.js", "clinic_db.json", "package.json", "doctor.js", "../.env"]) {
    const res = await get(`/api/index?portal=admin&asset=${encodeURIComponent(asset)}`);
    assert.equal(res.status, 403, `asset=${asset}`);
  }
  // The portal's own script still goes through the normal login redirect.
  const own = await get("/api/index?portal=admin&asset=admin.js");
  assert.equal(own.status, 302);
});

test("static serving only exposes browser assets", async () => {
  for (const p of ["/server.js", "/.env", "/DEMO_ACCOUNTS.md", "/package.json", "/node_modules/dotenv/package.json", "/tests/demo-auth.test.js", "/firebase-patient.js"]) {
    const res = await get(p);
    assert.ok([403, 404].includes(res.status), `${p} returned ${res.status}`);
  }
  assert.equal((await get("/styles.css")).status, 200);
  assert.equal((await get("/assets/aroclin-logo.png")).status, 200);
  assert.equal(isPublicStaticFile("index.html"), true);
  assert.equal(isPublicStaticFile("agyp/agyp_cli.py"), false);
});

test("legacy family members get their own unique patient IDs", () => {
  const db = loadDb();
  const other = db.patients.find((p) => p.id === "CW-5000");
  const member = other.familyMembers[0];
  assert.match(member.patientId, /^CW-[0-9A-F]{8}$/);
  const seeded = db.patients.find((p) => p.id === "CW-2048");
  assert.deepEqual(seeded.familyMembers.map((m) => m.patientId), ["CW-1980", "CW-1988", "CW-2210"]);
});

test("patient portal route resolves the patient's own record", async () => {
  const res = await get("/api/patient/other%40example.test/portal", { Authorization: `Bearer ${patientToken()}` });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.patient.id, "CW-5000");
  assert.equal(body.prescriptions.length, 0, "must not inherit another family's prescriptions");
});

test("new family members receive a unique patient ID", async () => {
  const res = await post("/api/patient/me/family", { name: "New Child", relation: "Child", age: 4 }, { Authorization: `Bearer ${patientToken()}` });
  assert.equal(res.status, 201);
  const { familyMember } = await res.json();
  assert.match(familyMember.patientId, /^CW-[0-9A-F]{8}$/);
});

test("state-changing endpoints require the right login", async () => {
  assert.equal((await post("/api/whatsapp/simulate-reply", { appointmentId: "CW-2048", replyText: "2" })).status, 401);
  assert.equal((await post("/api/whatsapp/simulate-reply", { appointmentId: "CW-2048", replyText: "2" }, { Authorization: `Bearer ${patientToken()}` })).status, 403);
  assert.equal((await post("/api/pharmacy/order", { patientId: "CW-1980", rxId: "rx-2" })).status, 401);
  // A patient cannot order against another family's prescription.
  assert.equal((await post("/api/pharmacy/order", { patientId: "CW-1980", rxId: "rx-2" }, { Authorization: `Bearer ${patientToken()}` })).status, 403);
});

test("payments are never marked paid without a verified Razorpay signature", async () => {
  assert.equal((await post("/api/payments/verify-upi", { bookingId: "CW-2048" })).status, 401);
  const res = await post("/api/payments/verify-upi", { bookingId: "CW-2048" }, { Authorization: `Bearer ${patientToken()}` });
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.notEqual(body.status, "paid");
});

test("crash reports keep only bounded known fields", async () => {
  const res = await post("/api/monitoring/crash", { message: "x".repeat(2000), file: "app.js", line: 5, injected: "nope" });
  assert.equal(res.status, 201);
  const entry = loadDb().crashLogs[0];
  assert.equal(entry.message.length, 500);
  assert.equal(entry.injected, undefined);
});
