"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clinic-store-test-"));
process.env.CLINIC_DB_FILE = path.join(tmpDir, "db.json");
process.env.JWT_SECRET = "test-secret-".padEnd(64, "x");
process.env.NODE_ENV = "test";
process.env.DEMO_AUTH_ENABLED = "false";

const store = require("../src/server/store");
const { resetDbStateForTests } = require("../src/server/db");
const { server, hashPassword } = require("../server");

// In-memory stand-in for PostgreSQL. A short delay makes "response sent before write finished" visible.
const fake = {
  state: null,
  saves: 0,
  async loadState() {
    await new Promise((r) => setTimeout(r, 5));
    return this.state ? JSON.parse(JSON.stringify(this.state)) : null;
  },
  async saveState(data) {
    await new Promise((r) => setTimeout(r, 20));
    this.state = JSON.parse(JSON.stringify(data));
    this.saves += 1;
  }
};

let baseUrl;
test.before(async () => {
  store.setStoreForTests(fake);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  store.setStoreForTests(null);
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const post = (p, body) => fetch(baseUrl + p, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});

test("an empty database is seeded on first request", async () => {
  resetDbStateForTests();
  fake.state = null;
  const res = await fetch(baseUrl + "/api/health");
  assert.equal(res.status, 200);
  assert.ok(fake.state && Array.isArray(fake.state.doctors) && fake.state.doctors.length > 0);
});

test("a new account is stored before the response is sent, and survives a cold start", async () => {
  const signup = await post("/api/auth/patient/signup", {
    name: "Store Test", email: "store.test@example.com", phone: "9876500000", age: 31, gender: "Female", password: "Passw0rd!x"
  });
  assert.equal(signup.status, 201);
  assert.ok(fake.state.patients.some((p) => p.email === "store.test@example.com"), "patient saved in the database");

  // A different serverless instance (or a cold start) has no memory of the signup.
  resetDbStateForTests();
  const login = await post("/api/auth/patient/login", { email: "store.test@example.com", password: "Passw0rd!x" });
  assert.equal(login.status, 200);
});

test("changes made by another instance are picked up on the next request", async () => {
  const rec = hashPassword("OtherInst!234");
  fake.state.patients.push({
    id: "CW-7777", name: "Other Instance", email: "other.instance@example.com", phone: "",
    role: "patient", salt: rec.salt, passwordHash: rec.hash, familyMembers: []
  });
  const login = await post("/api/auth/patient/login", { email: "other.instance@example.com", password: "OtherInst!234" });
  assert.equal(login.status, 200);
});

test("simultaneous signups in one instance are all kept", async () => {
  const results = await Promise.all([1, 2, 3, 4].map((n) => post("/api/auth/patient/signup", {
    name: `Parallel ${n}`, email: `parallel${n}@example.com`, phone: "", age: 30, gender: "Male", password: "Passw0rd!x"
  })));
  results.forEach((r) => assert.equal(r.status, 201));
  for (let n = 1; n <= 4; n += 1) {
    assert.ok(fake.state.patients.some((p) => p.email === `parallel${n}@example.com`), `parallel${n} stored`);
  }
});

test("a database outage fails the request instead of overwriting data", async () => {
  resetDbStateForTests();
  const before = JSON.stringify(fake.state);
  const original = fake.loadState;
  fake.loadState = async () => { throw new Error("connection refused"); };
  const res = await fetch(baseUrl + "/api/health");
  fake.loadState = original;
  assert.equal(res.status, 500);
  assert.equal(JSON.stringify(fake.state), before);
});
