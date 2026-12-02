"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Patient sign-in with Google or email + password, exchanged for a clinic session.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clinic-session-test-"));
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "clinic_db.json"), "utf8"));
seed.patients.push({ id: "CW-7777", name: "Existing Patient", email: "existing@example.test", phone: "9123456789", role: "patient", familyMembers: [] });
fs.writeFileSync(path.join(tmpDir, "db.json"), JSON.stringify(seed));

process.env.CLINIC_DB_FILE = path.join(tmpDir, "db.json");
process.env.JWT_SECRET = "test-secret-".padEnd(64, "y");
process.env.NODE_ENV = "test";
process.env.DEMO_AUTH_ENABLED = "false";

const { server, loadDb, verifyJwt, setFirebaseServicesForTests } = require("../server");

class FakeFirestore {
  constructor() { this.documents = new Map(); }
  collection(name) {
    return {
      doc: (id) => {
        const ref = { id: `${name}/${id}` };
        ref.get = async () => {
          const value = this.documents.get(ref.id);
          return { exists: Boolean(value), data: () => (value ? { ...value } : undefined) };
        };
        return ref;
      }
    };
  }
  async runTransaction(work) {
    return work({
      get: async (ref) => ref.get(),
      set: (ref, value, options = {}) => {
        const previous = options.merge ? this.documents.get(ref.id) || {} : {};
        this.documents.set(ref.id, { ...previous, ...value });
      }
    });
  }
}

// Fake ID tokens: the token string is a key into this table of decoded claims.
const tokens = {};
function fakeToken(name, claims) {
  const token = `fake-id-token-${name}`.padEnd(24, "x");
  tokens[token] = claims;
  return token;
}
const fakeAuth = {
  verifyIdToken: async (token) => {
    if (!tokens[token]) throw Object.assign(new Error("bad token"), { code: "auth/argument-error" });
    return tokens[token];
  }
};
const fakeFieldValue = { serverTimestamp: () => "ts" };
const useFirestore = (firestore) => setFirebaseServicesForTests({ auth: fakeAuth, firestore, fieldValue: fakeFieldValue });
const healthyFirestore = new FakeFirestore();
useFirestore(healthyFirestore);

/** A Firestore whose every read/transaction fails with the given error. */
function brokenFirestore(error) {
  return {
    collection: () => ({ doc: () => ({ id: "x", get: async () => { throw error; } }) }),
    runTransaction: async () => { throw error; }
  };
}

let baseUrl;
test.before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const exchange = (firebaseIdToken, profile) => fetch(`${baseUrl}/api/auth/firebase/session`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ firebaseIdToken, profile })
});

test("Google sign-in creates a patient record and issues a patient session", async () => {
  const token = fakeToken("google-new", {
    uid: "uid-google-new", email: "New.Person@Gmail.com", email_verified: true, name: "New Person",
    firebase: { sign_in_provider: "google.com" }
  });
  const res = await exchange(token);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.patient.email, "new.person@gmail.com");
  assert.equal(body.patient.name, "New Person");
  assert.match(body.patient.id, /^CW-[0-9A-F]{8}$/);
  const claims = verifyJwt(body.token);
  assert.equal(claims.role, "patient");
  assert.equal(claims.patientId, body.patient.id);

  // Signing in again returns the same record rather than creating another.
  const again = await (await exchange(token)).json();
  assert.equal(again.patient.id, body.patient.id);
  assert.equal(loadDb().patients.filter((p) => p.email === "new.person@gmail.com").length, 1);
});

test("Google sign-in links to an existing patient with the same verified email", async () => {
  const token = fakeToken("google-existing", {
    uid: "uid-google-existing", email: "existing@example.test", email_verified: true,
    firebase: { sign_in_provider: "google.com" }
  });
  const body = await (await exchange(token)).json();
  assert.equal(body.patient.id, "CW-7777");
});

test("email + password sign-in uses the sign-up profile for a new patient", async () => {
  const token = fakeToken("password-new", {
    uid: "uid-password-new", email: "signup@example.test", email_verified: true,
    firebase: { sign_in_provider: "password" }
  });
  const res = await exchange(token, { name: "Priya Verma", phone: "98765 43210", age: 31, gender: "Female" });
  assert.equal(res.status, 200);
  const { patient } = await res.json();
  assert.equal(patient.name, "Priya Verma");
  assert.equal(patient.phone, "9876543210");
  assert.equal(patient.age, 31);
  assert.equal(patient.gender, "Female");
});

test("unverified email + password accounts are refused", async () => {
  const token = fakeToken("password-unverified", {
    uid: "uid-password-unverified", email: "existing@example.test", email_verified: false,
    firebase: { sign_in_provider: "password" }
  });
  const res = await exchange(token);
  assert.equal(res.status, 403);
  assert.equal(loadDb().patients.filter((p) => p.email === "existing@example.test").length, 1);
});

test("other sign-in providers are refused", async () => {
  const token = fakeToken("anonymous", {
    uid: "uid-anon", email: "anon@example.test", email_verified: true,
    firebase: { sign_in_provider: "anonymous" }
  });
  assert.equal((await exchange(token)).status, 403);
});

test("a second account cannot take over an email already linked to another sign-in", async () => {
  const token = fakeToken("google-other-uid", {
    uid: "uid-someone-else", email: "existing@example.test", email_verified: true,
    firebase: { sign_in_provider: "google.com" }
  });
  assert.equal((await exchange(token)).status, 409);
});

const { isFirestoreUnavailableError } = require("../src/server/routes/auth");
const grpcError = (code, message) => Object.assign(new Error(message), { code });

test("Firestore fallback applies only when Firestore is not set up or temporarily unreachable", () => {
  assert.equal(isFirestoreUnavailableError(grpcError(7, "7 PERMISSION_DENIED: Cloud Firestore API has not been used in project x before or it is disabled.")), true);
  assert.equal(isFirestoreUnavailableError(grpcError(5, "5 NOT_FOUND: The database (default) does not exist for project x")), true);
  assert.equal(isFirestoreUnavailableError(grpcError(14, "14 UNAVAILABLE: No connection established")), true);
  assert.equal(isFirestoreUnavailableError(new Error("Firebase Admin is not configured. Set FIREBASE_PROJECT_ID")), true);
  // Real misconfiguration must not be hidden.
  assert.equal(isFirestoreUnavailableError(grpcError(7, "7 PERMISSION_DENIED: Missing or insufficient permissions.")), false);
  assert.equal(isFirestoreUnavailableError(grpcError(5, "5 NOT_FOUND: No document to update")), false);
  assert.equal(isFirestoreUnavailableError(new Error("boom")), false);
  assert.equal(isFirestoreUnavailableError(null), false);
});

test("sign-in still works, with a loud warning, when the Firestore API is disabled", async () => {
  useFirestore(brokenFirestore(grpcError(7, "7 PERMISSION_DENIED: Cloud Firestore API has not been used in project x before or it is disabled.")));
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));
  try {
    const token = fakeToken("google-no-firestore", {
      uid: "uid-no-firestore", email: "nofirestore@example.test", email_verified: true,
      firebase: { sign_in_provider: "google.com" }
    });
    const res = await exchange(token);
    assert.equal(res.status, 200);
    assert.equal(loadDb().patients.filter((p) => p.email === "nofirestore@example.test").length, 1);
    assert.ok(warnings.some((w) => w.includes("FIRESTORE UNAVAILABLE")), "a visible warning is logged");
  } finally {
    console.warn = originalWarn;
    useFirestore(healthyFirestore);
  }
});

test("a Firestore permission/rules error is not silently ignored and creates no patient", async () => {
  useFirestore(brokenFirestore(grpcError(7, "7 PERMISSION_DENIED: Missing or insufficient permissions.")));
  const originalError = console.error;
  console.error = () => {};
  try {
    const token = fakeToken("google-rules-error", {
      uid: "uid-rules-error", email: "rules@example.test", email_verified: true,
      firebase: { sign_in_provider: "google.com" }
    });
    const res = await exchange(token);
    assert.equal(res.status, 401);
    assert.equal(loadDb().patients.some((p) => p.email === "rules@example.test"), false);
  } finally {
    console.error = originalError;
    useFirestore(healthyFirestore);
  }
});

test("a failed account-link save leaves no stray new patient and does not alter an existing one", async () => {
  const db = loadDb();
  db.patients.push({
    id: "CW-8888", name: "Password User", email: "pwuser@example.test", phone: "9000000001", role: "patient",
    salt: "s", passwordHash: "h", familyMembers: []
  });
  // Reads succeed (no mapping yet) but the link write fails with a non-conflict error.
  const flaky = new FakeFirestore();
  flaky.runTransaction = async () => { throw grpcError(13, "13 INTERNAL: write failed"); };
  useFirestore(flaky);
  const originalError = console.error;
  console.error = () => {};
  try {
    const newcomer = fakeToken("google-save-fails-new", {
      uid: "uid-save-fails-new", email: "stray@example.test", email_verified: true,
      firebase: { sign_in_provider: "google.com" }
    });
    assert.equal((await exchange(newcomer)).status, 401);
    assert.equal(db.patients.some((p) => p.email === "stray@example.test"), false, "no stray record");

    const existing = fakeToken("google-save-fails-existing", {
      uid: "uid-save-fails-existing", email: "pwuser@example.test", email_verified: true,
      firebase: { sign_in_provider: "google.com" }
    });
    assert.equal((await exchange(existing)).status, 401);
    const record = db.patients.find((p) => p.id === "CW-8888");
    assert.equal(record.passwordHash, "h", "password is kept when the link was not saved");
    assert.equal(record.salt, "s");
    assert.equal(record.firebaseUid, undefined, "UID is not half-linked");
  } finally {
    console.error = originalError;
    useFirestore(healthyFirestore);
  }
});

test("an email already linked to a different Firebase account in Firestore is refused with 409 and not modified", async () => {
  const { emailMappingDocumentId } = require("../firebase-patient");
  const db = loadDb();
  db.patients.push({
    id: "CW-9999", name: "Mapped User", email: "mapped@example.test", phone: "9000000002", role: "patient",
    salt: "s2", passwordHash: "h2", familyMembers: []
  });
  // Firestore already says this email belongs to another Firebase account.
  healthyFirestore.documents.set(
    `firebasePatientMappings/${emailMappingDocumentId("mapped@example.test", process.env.JWT_SECRET)}`,
    { uid: "uid-someone-else-in-firestore", patientId: "CW-9999" }
  );
  const token = fakeToken("mapping-conflict", {
    uid: "uid-map-new", email: "mapped@example.test", email_verified: true, firebase: { sign_in_provider: "google.com" }
  });
  assert.equal((await exchange(token)).status, 409);
  const record = db.patients.find((p) => p.id === "CW-9999");
  assert.equal(record.firebaseUid, undefined, "record is not linked to the rejected account");
  assert.equal(record.passwordHash, "h2", "password is not wiped by a rejected sign-in");
});
