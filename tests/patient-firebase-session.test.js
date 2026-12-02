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
setFirebaseServicesForTests({
  auth: {
    verifyIdToken: async (token) => {
      if (!tokens[token]) throw Object.assign(new Error("bad token"), { code: "auth/argument-error" });
      return tokens[token];
    }
  },
  firestore: new FakeFirestore(),
  fieldValue: { serverTimestamp: () => "ts" }
});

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
