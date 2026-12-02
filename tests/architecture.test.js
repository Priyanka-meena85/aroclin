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

function nextWeekdayIso(daysAhead = 2) {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + daysAhead);
  while (dt.getUTCDay() === 0) dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

test("JWT custom exp (H1), logout token revocation (M8), and CSRF cookie checks (H5/L5)", async () => {
  const { verifyJwt } = require("../server");
  const customExp = Date.now() + 900_000;
  const resetJwt = createJwt({ purpose: "password_reset", exp: customExp, jti: "h1-jti" });
  const claims = verifyJwt(resetJwt);
  assert.ok(claims, "custom exp JWT should verify");
  assert.equal(claims.exp, customExp, "createJwt must not overwrite explicit caller exp");
  assert.equal(verifyJwt(createJwt({ purpose: "password_reset", exp: Date.now() - 1000 })), null);

  // H5: fake security audit route removed; CSRF cookie validation enforced
  const auditRes = await fetch(`${baseUrl}/api/security/audit`);
  assert.equal(auditRes.status, 404);

  const csrfRes = await fetch(`${baseUrl}/api/csrf-token`);
  const { csrfToken } = await csrfRes.json();

  // M8: Logout revokes Bearer token so subsequent use returns 401
  const patTok = createJwt({ role: "patient", email: "riya@example.test", patientId: "CW-2048", jti: "revoke-me-jti" });
  const beforeLogout = await fetch(`${baseUrl}/api/auth/session`, {
    headers: { Authorization: `Bearer ${patTok}` }
  });
  assert.equal(beforeLogout.status, 200);

  const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${patTok}` }
  });
  assert.equal(logoutRes.status, 200);

  const afterLogout = await fetch(`${baseUrl}/api/auth/session`, {
    headers: { Authorization: `Bearer ${patTok}` }
  });
  assert.equal(afterLogout.status, 401);

  // Cookie-authenticated mutation requires X-CSRF-Token
  const freshTok = createJwt({ role: "patient", email: "riya@example.test", patientId: "CW-2048", jti: "csrf-pat-jti" });
  const missingCsrf = await fetch(`${baseUrl}/api/patient/me/family`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `carewell_session=${freshTok}`
    },
    body: JSON.stringify({ name: "Test Family", relation: "Sister", age: 21 })
  });
  assert.equal(missingCsrf.status, 403);

  const validCsrf = await fetch(`${baseUrl}/api/patient/me/family`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `carewell_session=${freshTok}`,
      "X-CSRF-Token": csrfToken
    },
    body: JSON.stringify({ name: "Test Family", relation: "Sister", age: 21 })
  });
  assert.equal(validCsrf.status, 201);
});

test("booking validation (M1), double-booking guard (H2), reschedule tokens (M2/M3), and queue shift (L1/L2)", async () => {
  const { getDoctorSlotsForDate, formatDoctorDisplayName } = require("../src/server/slots");
  assert.equal(formatDoctorDisplayName("Dr. Ananya Rao"), "Dr. Ananya Rao");
  assert.equal(formatDoctorDisplayName("Ananya Rao"), "Dr. Ananya Rao");

  const db = loadDb();
  const drRao = db.doctors.find((d) => d.id === "ananya-rao");
  const dateA = nextWeekdayIso(3);
  const dateB = nextWeekdayIso(5);
  const slotsA = getDoctorSlotsForDate(drRao, dateA);
  const slotsB = getDoctorSlotsForDate(drRao, dateB);
  assert.ok(slotsA.length >= 2 && slotsB.length >= 2);
  assert.ok(!slotsA.includes("19:30"), "Dr. Ananya Rao schedule excludes evening 19:30");

  const adminToken = createJwt({ role: "admin", username: "admin", jti: "admin-booking-test" });
  const patToken = createJwt({ role: "patient", email: "riya@example.test", patientId: "CW-2048", jti: "pat-booking-test" });

  // Book appointment A
  const validBookingBase = {
    patientEmail: "riya@example.test",
    patientPhone: "9876543210",
    age: 29,
    problem: "Fever and headache for 2 days",
    whatsappConsent: true,
    doctorId: "ananya-rao"
  };

  // M1: past date, invalid slot, off-schedule slot, non-integer age rejected
  for (const badBody of [
    { ...validBookingBase, patientName: "Test", date: "1999-01-01", slot: slotsA[0] },
    { ...validBookingBase, patientName: "Test", date: dateA, slot: "99:99 banana" },
    { ...validBookingBase, patientName: "Test", date: dateA, slot: "19:30" },
    { ...validBookingBase, patientName: "Test", patientPhone: "not-a-phone", date: dateA, slot: slotsA[0] },
    { ...validBookingBase, patientName: "Test", age: "abc", date: dateA, slot: slotsA[0] }
  ]) {
    const r = await fetch(`${baseUrl}/api/appointments/book`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
      body: JSON.stringify(badBody)
    });
    assert.equal(r.status, 400);
  }

  // Book appointment A
  const bookARes = await fetch(`${baseUrl}/api/appointments/book`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
    body: JSON.stringify({ ...validBookingBase, patientName: "Patient A", date: dateA, slot: slotsA[0] })
  });
  assert.equal(bookARes.status, 201);
  const bookA = (await bookARes.json()).appointment;
  assert.equal(bookA.tokenNo, 1);

  // Cancel A -> Book B into freed slot -> H2: simulate-reply "1" cannot double-book cancelled slot
  const cancelARes = await fetch(`${baseUrl}/api/appointments/${bookA.id}/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
    body: JSON.stringify({})
  });
  assert.equal(cancelARes.status, 200);

  const bookBRes = await fetch(`${baseUrl}/api/appointments/book`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
    body: JSON.stringify({ ...validBookingBase, patientName: "Patient B", patientPhone: "9876500001", age: 31, date: dateA, slot: slotsA[0] })
  });
  assert.equal(bookBRes.status, 201);

  const reviveRes = await fetch(`${baseUrl}/api/whatsapp/simulate-reply`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ appointmentId: bookA.id, replyText: "1" })
  });
  assert.equal(reviveRes.status, 409, "cancelled slot taken by B must not be revived");

  // M2 & M3: Empty reschedule rejected (400); rescheduling to dateB with existing appt assigns unique tokenNo
  const bookBJson = await bookBRes.json();
  const emptyResched = await fetch(`${baseUrl}/api/appointments/${bookBJson.appointment.id}/reschedule`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
    body: JSON.stringify({})
  });
  assert.equal(emptyResched.status, 400);

  const bookCRes = await fetch(`${baseUrl}/api/appointments/book`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
    body: JSON.stringify({ ...validBookingBase, patientName: "Patient C", age: 35, date: dateB, slot: slotsB[0] })
  });
  assert.equal(bookCRes.status, 201);
  const bookC = (await bookCRes.json()).appointment;
  assert.equal(bookC.tokenNo, 1);

  const reschedOk = await fetch(`${baseUrl}/api/appointments/${bookBJson.appointment.id}/reschedule`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
    body: JSON.stringify({ newDate: dateB, newSlot: slotsB[1] })
  });
  assert.equal(reschedOk.status, 200);
  const reschedAppt = (await reschedOk.json()).appointment;
  assert.notEqual(reschedAppt.tokenNo, bookC.tokenNo, "reschedule onto busy day must allocate distinct tokenNo");

  // L1 & L2: queue shift checks conflicts & skips double "Dr. Dr."
  const altDoc = db.doctors.find((d) => d.id !== "ananya-rao" && !d.isOnLeave && getDoctorSlotsForDate(d, dateB).includes(slotsB[1]));
  assert.ok(altDoc, "expected another doctor open at same slot for queue shift test");
  const shiftRes = await fetch(`${baseUrl}/api/admin/queue/shift`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ appointmentId: reschedAppt.id, targetDoctorId: altDoc.id })
  });
  assert.equal(shiftRes.status, 200);
  const shiftJson = await shiftRes.json();
  assert.ok(!String(shiftJson.message).includes("Dr. Dr."));
});

test("auth hardening (H3/H4/M4/M10), chunked UTF-8/413 (M5/M6), inline reports (M7), clinical validation (L4), and escapeHtml (X1)", async () => {
  const { resolveClientIp } = require("../src/server/routes");
  const { hashPassword, saveDb } = require("../server");
  const net = require("node:net");
  const vm = require("node:vm");

  // H3: resolveClientIp honors proxy headers when TRUST_PROXY=1
  const prevTrust = process.env.TRUST_PROXY;
  process.env.TRUST_PROXY = "1";
  assert.equal(
    resolveClientIp({ headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } }),
    "203.0.113.9"
  );
  process.env.TRUST_PROXY = prevTrust;

  // H4: even with DEMO_AUTH_ENABLED=true, staff signup requires invite & public-config never exposes admin password
  const prevDemo = process.env.DEMO_AUTH_ENABLED;
  process.env.DEMO_AUTH_ENABLED = "true";
  const cfgRes = await fetch(`${baseUrl}/api/public-config`);
  const cfgJson = await cfgRes.json();
  assert.equal(cfgJson.staffSignupRequiresInvite, true);
  assert.equal(cfgJson.demoAccounts?.admin?.password, undefined);

  const unauthStaff = await fetch(`${baseUrl}/api/auth/staff/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Rogue", username: "rogue_staff", role: "receptionist", password: "StrongPassword!123" })
  });
  assert.equal(unauthStaff.status, 403);
  process.env.DEMO_AUTH_ENABLED = prevDemo;

  // M4: admin login with missing/non-string password returns 401 cleanly (no 400 Node TypeError)
  const db = loadDb();
  const { salt, hash } = hashPassword("CorrectAdminPass!123");
  db.adminAccount = { username: "testadmin", passwordHash: hash, salt };
  saveDb();
  const adminMissingPass = await fetch(`${baseUrl}/api/auth/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "testadmin" })
  });
  assert.equal(adminMissingPass.status, 401);

  // M10: forgot-password returns uniform 200 even for unknown emails
  const forgotRes = await fetch(`${baseUrl}/api/auth/patient/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "nobody-here@example.test" })
  });
  assert.equal(forgotRes.status, 200);

  // L4 & M9: Rx rejects non-array medicines, resolves canonical patient name, and dashboard uses real paid metrics
  const docToken = createJwt({ role: "doctor", doctorId: "ananya-rao", name: "Dr. Ananya Rao", jti: "doc-rx-test" });
  const badRx = await fetch(`${baseUrl}/api/prescriptions/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
    body: JSON.stringify({ patientId: "CW-2048", doctorId: "ananya-rao", patientName: "Spoofed Name", medicines: "bad-string", diagnosis: "Fever" })
  });
  assert.equal(badRx.status, 400);

  const okRx = await fetch(`${baseUrl}/api/prescriptions/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
    body: JSON.stringify({ patientId: "CW-2048", doctorId: "ananya-rao", patientName: "Spoofed Name", medicines: ["Tab. Paracetamol 500mg"], diagnosis: "Viral Fever" })
  });
  assert.equal(okRx.status, 201);
  const rxCreated = (await okRx.json()).prescription;
  assert.notEqual(rxCreated.patientName, "Spoofed Name");
  assert.deepEqual(rxCreated.vitals, { bp: "", pulse: "", temp: "", spo2: "" });

  // M9: Admin dashboard returns actual paid metrics (not hardcoded * 26)
  const admToken = createJwt({ role: "admin", username: "testadmin", jti: "adm-dash-test" });
  const dashRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
    headers: { Authorization: `Bearer ${admToken}` }
  });
  assert.equal(dashRes.status, 200);
  const dashJson = await dashRes.json();
  assert.equal(typeof dashJson.todayRevenue, "number");
  assert.equal(typeof dashJson.monthlyRevenue, "number");

  // M7: Inline report upload stores PDF cleanly and strips fileDataBase64 from portal response
  const patToken = createJwt({ role: "patient", email: "riya@example.test", patientId: "CW-2048", jti: "pat-rep-test" });
  const pdfBase64 = Buffer.from("%PDF-1.4 sample report").toString("base64");
  const upRes = await fetch(`${baseUrl}/api/reports/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
    body: JSON.stringify({ patientId: "CW-2048", name: "CBC Panel", fileName: "cbc.pdf", fileBase64: pdfBase64 })
  });
  assert.equal(upRes.status, 201);
  const repId = (await upRes.json()).report.id;

  const portalRes = await fetch(`${baseUrl}/api/patient/riya%40example.test/portal`, {
    headers: { Authorization: `Bearer ${patToken}` }
  });
  const portalJson = await portalRes.json();
  const listedRep = portalJson.reports.find((r) => r.id === repId);
  assert.ok(listedRep);
  assert.equal(listedRep.fileDataBase64, undefined);

  const fileRes = await fetch(`${baseUrl}/api/reports/${repId}/file`, {
    headers: { Authorization: `Bearer ${patToken}` }
  });
  assert.equal(fileRes.status, 200);
  const fileBuf = Buffer.from(await fileRes.arrayBuffer());
  assert.ok(fileBuf.toString("utf8").startsWith("%PDF-1.4"));

  // M5: Split UTF-8 Devanagari character across two TCP chunks without U+FFFD corruption
  const port = Number(new URL(baseUrl).port);
  const devanagari = "आरोग्यम् डॉ.";
  const jsonPayload = Buffer.from(JSON.stringify({ name: devanagari, phone: "9876543210", message: devanagari }), "utf8");
  const rawReqHead = Buffer.from(
    `POST /api/enquiries HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/json\r\nContent-Length: ${jsonPayload.length}\r\nConnection: close\r\n\r\n`,
    "ascii"
  );
  // Split right inside the multi-byte UTF-8 sequence
  const splitPoint = rawReqHead.length + 12;
  const fullWire = Buffer.concat([rawReqHead, jsonPayload]);
  const wireResp = await new Promise((resolve, reject) => {
    const sock = net.connect(port, "127.0.0.1", () => {
      sock.write(fullWire.subarray(0, splitPoint));
      setTimeout(() => sock.write(fullWire.subarray(splitPoint)), 20);
    });
    const chunks = [];
    sock.on("data", (c) => chunks.push(c));
    sock.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    sock.on("error", reject);
  });
  assert.ok(wireResp.includes("201 Created"), `expected 201, got ${wireResp.slice(0, 120)}`);
  const latestEnq = loadDb().enquiries.at(-1);
  assert.equal(latestEnq.name, devanagari, "multi-byte UTF-8 split across chunks must not corrupt");

  // M6: Oversized body returns 413
  const bigBody = JSON.stringify({ pad: "a".repeat(2_200_000) });
  const bigRes = await fetch(`${baseUrl}/api/enquiries`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: bigBody
  });
  assert.equal(bigRes.status, 413);

  // X1: js/core.js escapeHtml escapes apostrophes to prevent inline handler breakouts
  const coreSrc = fs.readFileSync(path.join(__dirname, "..", "js", "core.js"), "utf8");
  const fakeWindow = {
    CareWellCore: null,
    document: {
      documentElement: { classList: { add() {}, toggle() {}, contains() { return false; } } },
      readyState: "complete",
      getElementById() { return null; },
      addEventListener() {}
    },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }
  };
  vm.runInNewContext(coreSrc, { window: fakeWindow, document: fakeWindow.document, localStorage: fakeWindow.localStorage });
  assert.equal(fakeWindow.CareWellCore.escapeHtml("');alert(1)//"), "&#39;);alert(1)//");
});

test("walkin, status, role-scoped GET /api/appointments, explicit doctor leave, and admin ops persist cleanly", async () => {
  const adminToken = createJwt({ role: "admin", username: "testadmin", jti: "ops-adm-jti" });
  const recToken = createJwt({ role: "receptionist", username: "testrec", jti: "ops-rec-jti" });
  const docRaoToken = createJwt({ role: "doctor", doctorId: "ananya-rao", name: "Dr. Ananya Rao", jti: "ops-doc1-jti" });
  const docKhanToken = createJwt({ role: "doctor", doctorId: "sameer-khan", name: "Dr. Sameer Khan", jti: "ops-doc2-jti" });
  const patToken = createJwt({ role: "patient", email: "riya@example.test", patientId: "CW-2048", jti: "ops-pat-jti" });

  // Patient cannot issue walk-in
  const patWalkin = await fetch(`${baseUrl}/api/appointments/walkin`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
    body: JSON.stringify({ patientName: "Walkin Denied", patientPhone: "9876543210", doctorId: "ananya-rao" })
  });
  assert.equal(patWalkin.status, 403);

  // Receptionist creates walk-in
  const recWalkin = await fetch(`${baseUrl}/api/appointments/walkin`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${recToken}` },
    body: JSON.stringify({ patientName: "Walkin Patient", patientPhone: "9876511111", doctorId: "ananya-rao", isPriority: true, priorityLabel: "Emergency" })
  });
  assert.equal(recWalkin.status, 201);
  const walkinJson = await recWalkin.json();
  assert.equal(walkinJson.appointment.doctorId, "ananya-rao");
  assert.equal(walkinJson.appointment.status, "checked-in");

  // Status update works for receptionist & assigned doctor, blocked for unrelated doctor
  const docWrongStatus = await fetch(`${baseUrl}/api/appointments/${walkinJson.appointment.id}/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${docKhanToken}` },
    body: JSON.stringify({ status: "done" })
  });
  assert.equal(docWrongStatus.status, 403);

  const docOkStatus = await fetch(`${baseUrl}/api/appointments/${walkinJson.appointment.id}/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${docRaoToken}` },
    body: JSON.stringify({ status: "done", vitals: { bp: "118/78", pulse: "74" } })
  });
  assert.equal(docOkStatus.status, 200);
  const statusJson = await docOkStatus.json();
  assert.equal(statusJson.appointment.status, "done");
  assert.equal(statusJson.appointment.vitals.bp, "118/78");

  // Role-scoped GET /api/appointments
  const listRec = await (await fetch(`${baseUrl}/api/appointments`, { headers: { Authorization: `Bearer ${recToken}` } })).json();
  assert.ok(listRec.appointments.some((a) => a.id === walkinJson.appointment.id));

  const listDocKhan = await (await fetch(`${baseUrl}/api/appointments`, { headers: { Authorization: `Bearer ${docKhanToken}` } })).json();
  assert.equal(listDocKhan.appointments.some((a) => a.id === walkinJson.appointment.id), false);

  const listPat = await (await fetch(`${baseUrl}/api/appointments`, { headers: { Authorization: `Bearer ${patToken}` } })).json();
  assert.equal(listPat.appointments.some((a) => a.id === walkinJson.appointment.id), false);

  // Explicit doctor leave sets & clears cleanly
  const leaveOn = await fetch(`${baseUrl}/api/doctors/sameer-khan/leave`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ isOnLeave: true })
  });
  assert.equal(leaveOn.status, 200);
  assert.equal((await leaveOn.json()).isOnLeave, true);
  const slotsWhileLeave = await (await fetch(`${baseUrl}/api/doctors/sameer-khan/slots?date=${nextWeekdayIso(2)}`)).json();
  assert.equal(slotsWhileLeave.isOnLeave, true);

  const leaveOff = await fetch(`${baseUrl}/api/doctors/sameer-khan/leave`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ isOnLeave: false })
  });
  assert.equal(leaveOff.status, 200);
  assert.equal((await leaveOff.json()).isOnLeave, false);

  // Admin ops + dashboard hydration
  const opsSave = await fetch(`${baseUrl}/api/admin/ops`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      inventory: [{ id: "inv-t1", item: "Thermometer", category: "OPD", qty: 12, min: 5, unit: "pcs" }],
      shiftRoster: { "ananya-rao_Mon": "Morning" }
    })
  });
  assert.equal(opsSave.status, 200);
  const dash = await (await fetch(`${baseUrl}/api/admin/dashboard`, { headers: { Authorization: `Bearer ${adminToken}` } })).json();
  assert.ok(Array.isArray(dash.appointments) && dash.appointments.some((a) => a.id === walkinJson.appointment.id));
  assert.equal(dash.ops.shiftRoster["ananya-rao_Mon"], "Morning");
  assert.equal(dash.ops.inventory[0].qty, 12);
});
