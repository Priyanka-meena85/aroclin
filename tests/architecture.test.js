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

const { server, createJwt, isPublicStaticFile, checkRateLimit, setFirebaseServicesForTests } = require("../server");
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

test("Google sign-in and stateless OTP verification still succeed when Firestore API is disabled", async () => {
  const crypto = require("node:crypto");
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

    // 3. Stateless OTP challenge verification succeeds once and blocks wrong code & replay
    const salt = crypto.randomBytes(16).toString("hex");
    const otp = "654321";
    const codeHash = crypto.createHash("sha256").update(`${salt}:${otp}`).digest("hex");
    const challengeToken = createJwt({
      purpose: "email_otp",
      jti: "jti-test-1",
      email: "otp.fallback@example.test",
      salt,
      codeHash,
      exp: Date.now() + 60000
    });

    const badOtp = await fetch(`${baseUrl}/api/auth/email-otp/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "otp.fallback@example.test", otp: "000000", challengeToken })
    });
    assert.equal(badOtp.status, 401);

    const okOtp = await fetch(`${baseUrl}/api/auth/email-otp/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "otp.fallback@example.test", otp, name: "OTP User", challengeToken })
    });
    assert.equal(okOtp.status, 200);
    const okJson = await okOtp.json();
    assert.ok(okJson.token);
    assert.equal(okJson.patient.name, "OTP User");

    const replayOtp = await fetch(`${baseUrl}/api/auth/email-otp/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "otp.fallback@example.test", otp, challengeToken })
    });
    assert.equal(replayOtp.status, 401);
  } finally {
    setFirebaseServicesForTests(undefined);
  }
});
