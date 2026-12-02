"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clinic-arch-test-"));
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "clinic_db.json"), "utf8"));
seed.patients[0].email = "riya@example.test";
fs.writeFileSync(path.join(tmpDir, "db.json"), JSON.stringify(seed));

process.env.CLINIC_DB_FILE = path.join(tmpDir, "db.json");
process.env.JWT_SECRET = "arch-test-secret-".padEnd(64, "z");
process.env.NODE_ENV = "test";
process.env.DEMO_AUTH_ENABLED = "false";

const { server, loadDb, createJwt, isPublicStaticFile, checkRateLimit, setFirebaseServicesForTests } = require("../server");
const { getPublicFirebaseConfig } = require("../src/server/firebase");

let baseUrl;
test.before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("static asset allowlist blocks server internals under src/ while serving shared client js/", async () => {
  assert.equal(isPublicStaticFile("src/server/config.js"), false);
  assert.equal(isPublicStaticFile("src/server/routes/auth.js"), false);
  assert.equal(isPublicStaticFile("clinic_db.json"), false);
  assert.equal(isPublicStaticFile("vercel.json"), false);
  assert.equal(isPublicStaticFile("js/core.js"), true);
  assert.equal(isPublicStaticFile("js/tailwind-config.js"), true);

  const blocked = await fetch(`${baseUrl}/src/server/config.js`);
  assert.equal(blocked.status, 403);

  const allowedCore = await fetch(`${baseUrl}/js/core.js`);
  assert.equal(allowedCore.status, 200);

  const allowedTailwind = await fetch(`${baseUrl}/js/tailwind-config.js`);
  assert.equal(allowedTailwind.status, 200);
});

test("modularized public, doctor, queue, and prescription family routes work cleanly", async () => {
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  const healthJson = await health.json();
  assert.equal(healthJson.status, "ok");

  const favicon = await fetch(`${baseUrl}/favicon.ico`);
  assert.equal(favicon.status, 200);
  const svg = await favicon.text();
  assert.ok(svg.includes("#0B4F6C"), "favicon should use brand navy #0B4F6C");

  const doctors = await fetch(`${baseUrl}/api/doctors`);
  assert.equal(doctors.status, 200);
  const doctorList = await doctors.json();
  assert.ok(Array.isArray(doctorList) && doctorList.length >= 1);

  const queueSync = await fetch(`${baseUrl}/api/queue-sync`);
  assert.equal(queueSync.status, 200);

  // Patient CW-2048 owns family member CW-1980's prescription rx-2
  const parentToken = createJwt({ role: "patient", email: "riya@example.test", patientId: "CW-2048" });
  const rxRes = await fetch(`${baseUrl}/api/prescriptions/rx-2`, {
    headers: { Authorization: `Bearer ${parentToken}` }
  });
  assert.equal(rxRes.status, 200);
  const rxJson = await rxRes.json();
  assert.equal(rxJson.id, "rx-2");

  const csrf = await fetch(`${baseUrl}/api/csrf-token`);
  assert.equal(csrf.status, 200);
  const csrfJson = await csrf.json();
  assert.ok(typeof csrfJson.csrfToken === "string" && csrfJson.csrfToken.length >= 32);
});

test("rate limiter throttles after exceeding maxRequests", () => {
  const key = `arch-ratelimit-${Date.now()}`;
  assert.equal(checkRateLimit(key, 2, 60000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 60000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 60000).allowed, false);
});

test("demo login and unauthorized staff signup remain blocked when DEMO_AUTH_ENABLED is false", async () => {
  const demoRes = await fetch(`${baseUrl}/api/auth/demo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin" })
  });
  assert.equal(demoRes.status, 403);

  const signupRes = await fetch(`${baseUrl}/api/auth/staff/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin", name: "Intruder", username: "intruder", password: "Password123!" })
  });
  assert.equal(signupRes.status, 403);

  const cfgRes = await fetch(`${baseUrl}/api/public-config`);
  const cfg = await cfgRes.json();
  assert.equal(cfg.demoAuthEnabled, false);
  assert.equal(cfg.demoAccounts, null);
});

test("getPublicFirebaseConfig sanitizes pasted env prefixes and infers projectId/authDomain", () => {
  const prev = {
    FIREBASE_API_KEY: process.env.FIREBASE_API_KEY,
    FIREBASE_APP_ID: process.env.FIREBASE_APP_ID,
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
    FIREBASE_AUTH_DOMAIN: process.env.FIREBASE_AUTH_DOMAIN,
    FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
    FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY
  };
  try {
    process.env.FIREBASE_API_KEY = "FIREBASE_API_KEY\n\nAIzaSyTestKey1234567890abcdefghijk";
    process.env.FIREBASE_APP_ID = "FIREBASE_APP_ID=1:123456:web:abcdef123456";
    process.env.FIREBASE_PROJECT_ID = "";
    process.env.FIREBASE_AUTH_DOMAIN = "";
    process.env.FIREBASE_PRIVATE_KEY = "";
    process.env.FIREBASE_CLIENT_EMAIL = "firebase-adminsdk@carewell-9ec02.iam.gserviceaccount.com";

    const cfg = getPublicFirebaseConfig();
    assert.equal(cfg.apiKey, "AIzaSyTestKey1234567890abcdefghijk");
    assert.equal(cfg.appId, "1:123456:web:abcdef123456");
    assert.equal(cfg.projectId, "carewell-9ec02");
    assert.equal(cfg.authDomain, "carewell-9ec02.firebaseapp.com");
  } finally {
    Object.assign(process.env, prev);
  }
});

test("Google sign-in and normal patient password signup/login work without Firestore or OTP", async () => {
  const disabledFirestore = {
    collection: () => ({
      doc: () => ({
        get: async () => {
          throw Object.assign(new Error("7 PERMISSION_DENIED: Cloud Firestore API has not been used"), { code: 7 });
        }
      })
    }),
    runTransaction: async () => {
      throw Object.assign(new Error("7 PERMISSION_DENIED: Cloud Firestore API has not been used"), { code: 7 });
    }
  };
  setFirebaseServicesForTests({
    auth: {
      verifyIdToken: async (tok) => {
        if (tok === "valid-google-token-disabled-fs-1") {
          return {
            uid: "uid-fs-down-1",
            email: "fs.down@example.test",
            email_verified: true,
            name: "Resilient Patient",
            firebase: { sign_in_provider: "google.com" }
          };
        }
        if (tok === "other-google-token-disabled-fs-2") {
          return {
            uid: "uid-fs-down-attacker",
            email: "fs.down@example.test",
            email_verified: true,
            name: "Other Account",
            firebase: { sign_in_provider: "google.com" }
          };
        }
        throw new Error("bad token");
      }
    },
    firestore: disabledFirestore,
    fieldValue: { serverTimestamp: () => "ts" }
  });

  try {
    // 1. Google sign-in succeeds cleanly despite disabled Firestore
    const gRes = await fetch(`${baseUrl}/api/auth/firebase/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firebaseIdToken: "valid-google-token-disabled-fs-1" })
    });
    assert.equal(gRes.status, 200);
    const gJson = await gRes.json();
    assert.equal(gJson.patient.email, "fs.down@example.test");
    assert.ok(gJson.token);

    // 2. Different UID cannot take over the same email even when Firestore is down
    const conflictRes = await fetch(`${baseUrl}/api/auth/firebase/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firebaseIdToken: "other-google-token-disabled-fs-2" })
    });
    assert.equal(conflictRes.status, 409);

    // 3. Normal patient signup validates required age, normalizes +91 phones, hides hashes, and allows immediate login
    const missingAgeRes = await fetch(`${baseUrl}/api/auth/patient/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "No Age",
        email: "noage@example.test",
        phone: "9876543210",
        password: "MyClinicPass!2026"
      })
    });
    assert.equal(missingAgeRes.status, 400);

    const signupRes = await fetch(`${baseUrl}/api/auth/patient/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Priya Verma",
        email: "priya.verma@example.test",
        phone: "+91 98765 43210",
        age: 29,
        gender: "Female",
        password: "MyClinicPass!2026"
      })
    });
    assert.equal(signupRes.status, 201);
    const signupJson = await signupRes.json();
    assert.ok(signupJson.token);
    assert.equal(signupJson.patient.name, "Priya Verma");
    assert.equal(signupJson.patient.phone, "9876543210");
    assert.equal(signupJson.patient.passwordHash, undefined);
    assert.equal(signupJson.patient.salt, undefined);

    // Duplicate signup for same email is blocked
    const dupRes = await fetch(`${baseUrl}/api/auth/patient/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Duplicate",
        email: "priya.verma@example.test",
        age: 25,
        password: "AnotherPass!2026"
      })
    });
    assert.equal(dupRes.status, 409);

    // Wrong password rejected; correct password logs in cleanly
    const badLogin = await fetch(`${baseUrl}/api/auth/patient/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "priya.verma@example.test", password: "WrongPassword!" })
    });
    assert.equal(badLogin.status, 401);

    const okLogin = await fetch(`${baseUrl}/api/auth/patient/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "priya.verma@example.test", password: "MyClinicPass!2026" })
    });
    assert.equal(okLogin.status, 200);
    const loginJson = await okLogin.json();
    assert.ok(loginJson.token);
    assert.equal(loginJson.patient.email, "priya.verma@example.test");
    assert.equal(loginJson.patient.passwordHash, undefined);
    assert.equal(loginJson.patient.salt, undefined);

    // 4. Patient password reset link updates password once, rejects replay, and enables login with the new password
    const crypto = require("node:crypto");
    const dbRecord = loadDb().patients.find((p) => p.email === "priya.verma@example.test");
    const pwSig = crypto.createHash("sha256").update(String(dbRecord.passwordHash)).digest("hex").slice(0, 16);
    const resetToken = createJwt({
      purpose: "password_reset",
      jti: "reset-test-jti-1",
      patientId: dbRecord.id,
      email: dbRecord.email,
      pwSig,
      exp: Date.now() + 60000
    });

    const resetOk = await fetch(`${baseUrl}/api/auth/patient/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: resetToken, password: "NewClinicPass!2026" })
    });
    assert.equal(resetOk.status, 200);
    const resetJson = await resetOk.json();
    assert.ok(resetJson.token);

    // Replaying the same reset token is rejected
    const replayReset = await fetch(`${baseUrl}/api/auth/patient/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: resetToken, password: "ThirdClinicPass!2026" })
    });
    assert.equal(replayReset.status, 401);

    // Old password no longer works; new password logs in cleanly
    const oldPwdRes = await fetch(`${baseUrl}/api/auth/patient/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "priya.verma@example.test", password: "MyClinicPass!2026" })
    });
    assert.equal(oldPwdRes.status, 401);

    const newPwdRes = await fetch(`${baseUrl}/api/auth/patient/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "priya.verma@example.test", password: "NewClinicPass!2026" })
    });
    assert.equal(newPwdRes.status, 200);
  } finally {
    setFirebaseServicesForTests(undefined);
  }
});
