"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const {
  OtpLimitError,
  consumeOtpChallenge,
  issueOtpChallenge
} = require("../firebase-otp");
const {
  emailMappingDocumentId,
  getFirebasePatientMapping,
  getOrCreateFirebasePatient,
  saveFirebasePatientMapping
} = require("../firebase-patient");

const SECRET = "test-only-document-secret";
const EMAIL = "Patient.Example@Example.com";
const OTP = "123456";

class FakeFirestore {
  constructor() {
    this.documents = new Map();
  }

  collection(name) {
    return {
      doc: (id) => {
        const ref = { id: `${name}/${id}` };
        ref.get = async () => {
          const value = this.documents.get(ref.id);
          return {
            exists: Boolean(value),
            data: () => value ? { ...value } : undefined
          };
        };
        return ref;
      }
    };
  }

  async runTransaction(work) {
    const transaction = {
      get: async (ref) => {
        const value = this.documents.get(ref.id);
        return {
          exists: Boolean(value),
          data: () => value ? { ...value } : undefined
        };
      },
      set: (ref, value, options = {}) => {
        const previous = options.merge ? this.documents.get(ref.id) || {} : {};
        this.documents.set(ref.id, { ...previous, ...value });
      }
    };
    return work(transaction);
  }
}

const fakeFieldValue = {
  serverTimestamp: () => "server-time"
};

function hashOtp(otp, salt) {
  return crypto.createHash("sha256").update(`${salt}:${otp}`).digest("hex");
}

async function issue(store, email = EMAIL, options = {}) {
  const salt = crypto.randomBytes(16).toString("hex");
  await issueOtpChallenge(store, email, {
    salt,
    codeHash: hashOtp(OTP, salt),
    expiresAt: options.expiresAt || options.now + 600000
  }, {
    documentSecret: SECRET,
    now: options.now,
    cooldownMs: options.cooldownMs,
    sendWindowMs: options.sendWindowMs,
    maxSends: options.maxSends
  });
  return salt;
}

test("stores only a salted hash under an opaque normalized-email document ID", async () => {
  const store = new FakeFirestore();
  await issue(store, EMAIL, { now: 1000 });
  const [[documentId, challenge]] = store.documents;

  assert.equal(documentId.includes(EMAIL), false);
  assert.equal(documentId.includes(EMAIL.toLowerCase()), false);
  assert.notEqual(challenge.codeHash, OTP);
  assert.equal(challenge.attempts, 0);
  assert.equal(challenge.sendCount, 1);
});

test("rejects incorrect OTP, consumes a correct OTP once, and rejects replay", async () => {
  const store = new FakeFirestore();
  await issue(store, EMAIL, { now: 1000 });

  assert.equal((await consumeOtpChallenge(store, EMAIL, "654321", {
    documentSecret: SECRET,
    now: 2000
  })).status, "incorrect");
  assert.equal((await consumeOtpChallenge(store, EMAIL, OTP, {
    documentSecret: SECRET,
    now: 3000
  })).status, "verified");
  assert.equal((await consumeOtpChallenge(store, EMAIL, OTP, {
    documentSecret: SECRET,
    now: 4000
  })).status, "missing");
});

test("expires OTP and allows no verification after its expiry", async () => {
  const store = new FakeFirestore();
  await issue(store, EMAIL, { now: 1000, expiresAt: 2000 });

  assert.equal((await consumeOtpChallenge(store, EMAIL, OTP, {
    documentSecret: SECRET,
    now: 2000
  })).status, "expired");
  assert.equal((await consumeOtpChallenge(store, EMAIL, OTP, {
    documentSecret: SECRET,
    now: 2001
  })).status, "missing");
});

test("locks a challenge on the fifth incorrect attempt", async () => {
  const store = new FakeFirestore();
  await issue(store, EMAIL, { now: 1000 });

  for (let attempt = 1; attempt < 5; attempt += 1) {
    const result = await consumeOtpChallenge(store, EMAIL, "654321", {
      documentSecret: SECRET,
      now: 2000 + attempt
    });
    assert.equal(result.status, "incorrect");
    assert.equal(result.attemptsRemaining, 5 - attempt);
  }
  assert.equal((await consumeOtpChallenge(store, EMAIL, "654321", {
    documentSecret: SECRET,
    now: 3000
  })).status, "locked");
  assert.equal((await consumeOtpChallenge(store, EMAIL, OTP, {
    documentSecret: SECRET,
    now: 3001
  })).status, "missing");
});

test("enforces resend cooldown and the five-per-hour Firestore limit", async () => {
  const store = new FakeFirestore();
  await issue(store, EMAIL, { now: 1000 });
  await assert.rejects(
    issue(store, EMAIL, { now: 2000 }),
    (error) => error instanceof OtpLimitError && error.code === "resend_cooldown"
  );

  for (let send = 1; send < 5; send += 1) {
    await issue(store, EMAIL, { now: 1000 + send * 61000 });
  }
  await assert.rejects(
    issue(store, EMAIL, { now: 1000 + 5 * 61000 }),
    (error) => error instanceof OtpLimitError && error.code === "send_limit"
  );
});

test("reuses an existing Firebase user after email OTP verification", async () => {
  const existingUser = {
    uid: "existing-uid",
    email: "patient@example.com",
    emailVerified: true,
    displayName: "Existing Patient"
  };
  let created = false;
  const auth = {
    getUserByEmail: async () => existingUser,
    createUser: async () => {
      created = true;
      return existingUser;
    }
  };

  assert.equal(await getOrCreateFirebasePatient(auth, "patient@example.com", "Existing Patient"), existingUser);
  assert.equal(created, false);
});

test("creates a Firebase user only after OTP verification requests provisioning", async () => {
  let createdInput;
  const auth = {
    getUserByEmail: async () => {
      const error = new Error("not found");
      error.code = "auth/user-not-found";
      throw error;
    },
    createUser: async (input) => {
      createdInput = input;
      return { uid: "new-uid", ...input };
    }
  };

  const user = await getOrCreateFirebasePatient(auth, "patient@example.com", "New Patient");
  assert.equal(user.uid, "new-uid");
  assert.equal(createdInput.emailVerified, true);
  assert.equal(createdInput.displayName, "New Patient");
});

test("links the Firebase UID without replacing other patient profile fields", async () => {
  const store = new FakeFirestore();
  const email = "Patient.Example@Example.com";
  const documentId = emailMappingDocumentId(email, SECRET);
  assert.equal(documentId, emailMappingDocumentId(email.toLowerCase(), SECRET));
  assert.equal(documentId.includes(email.toLowerCase()), false);
  store.documents.set(`patientProfiles/patient-uid`, {
    uid: "patient-uid",
    email: email.toLowerCase(),
    role: "patient",
    medicalRecordMarker: "preserved"
  });

  await saveFirebasePatientMapping({
    fieldValue: fakeFieldValue,
    firestore: store,
    uid: "patient-uid",
    email,
    patientId: "CW-2048",
    documentSecret: SECRET
  });

  assert.deepEqual(await getFirebasePatientMapping({
    firestore: store,
    uid: "patient-uid",
    email: email.toLowerCase(),
    documentSecret: SECRET
  }), { patientId: "CW-2048" });
  assert.equal(store.documents.get("patientProfiles/patient-uid").medicalRecordMarker, "preserved");
});

test("refuses to map a verified email to a different Firebase UID", async () => {
  const store = new FakeFirestore();
  const email = "patient@example.com";
  store.documents.set(`firebasePatientMappings/${emailMappingDocumentId(email, SECRET)}`, {
    uid: "first-uid",
    patientId: "CW-2048"
  });

  await assert.rejects(saveFirebasePatientMapping({
    fieldValue: fakeFieldValue,
    firestore: store,
    uid: "second-uid",
    email,
    patientId: "CW-2048",
    documentSecret: SECRET
  }), /different Firebase account/);
});
