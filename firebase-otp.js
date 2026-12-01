"use strict";

const crypto = require("node:crypto");

const COLLECTION = "emailOtpChallenges";
const RESEND_COOLDOWN_MS = 60 * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;

class OtpLimitError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "OtpLimitError";
    this.code = code;
    this.statusCode = 429;
  }
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function getChallengeRef(firestore, email, documentSecret) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error("Email is required for OTP storage.");
  if (!documentSecret) throw new Error("JWT_SECRET is required for secure OTP document IDs.");
  const documentId = crypto
    .createHmac("sha256", documentSecret)
    .update(normalizedEmail)
    .digest("hex");
  return firestore.collection(COLLECTION).doc(documentId);
}

function clearOtpFields(transaction, ref) {
  transaction.set(ref, {
    salt: null,
    codeHash: null,
    expiresAtMs: null,
    attempts: 0
  }, { merge: true });
}

async function issueOtpChallenge(firestore, email, challenge, {
  documentSecret,
  now = Date.now(),
  cooldownMs = RESEND_COOLDOWN_MS,
  sendWindowMs = SEND_WINDOW_MS,
  maxSends = MAX_SENDS_PER_WINDOW
} = {}) {
  const ref = getChallengeRef(firestore, email, documentSecret);
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const previous = snapshot.exists ? snapshot.data() : {};

    if (Number.isFinite(previous.lastSentAtMs) && now - previous.lastSentAtMs < cooldownMs) {
      throw new OtpLimitError("Please wait before requesting another verification email.", "resend_cooldown");
    }

    const inCurrentWindow = Number.isFinite(previous.sendWindowStartMs)
      && now >= previous.sendWindowStartMs
      && now - previous.sendWindowStartMs < sendWindowMs;
    const sendWindowStartMs = inCurrentWindow ? previous.sendWindowStartMs : now;
    const sendCount = inCurrentWindow ? Number(previous.sendCount) || 0 : 0;
    if (sendCount >= maxSends) {
      throw new OtpLimitError("Too many verification emails requested. Try again later.", "send_limit");
    }

    transaction.set(ref, {
      salt: challenge.salt,
      codeHash: challenge.codeHash,
      expiresAtMs: challenge.expiresAt,
      attempts: 0,
      lastSentAtMs: now,
      sendWindowStartMs,
      sendCount: sendCount + 1
    }, { merge: true });
    return { sendsRemaining: maxSends - sendCount - 1 };
  });
}

async function consumeOtpChallenge(firestore, email, otp, {
  documentSecret,
  now = Date.now(),
  maxAttempts = MAX_ATTEMPTS
} = {}) {
  const ref = getChallengeRef(firestore, email, documentSecret);
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return { status: "missing" };

    const challenge = snapshot.data();
    if (!challenge.salt || !challenge.codeHash || !Number.isFinite(challenge.expiresAtMs)) {
      return { status: "missing" };
    }
    if (now >= challenge.expiresAtMs) {
      clearOtpFields(transaction, ref);
      return { status: "expired" };
    }
    if (challenge.attempts >= maxAttempts) {
      clearOtpFields(transaction, ref);
      return { status: "locked" };
    }

    const expected = Buffer.from(String(challenge.codeHash), "hex");
    const submittedHash = crypto.createHash("sha256").update(`${challenge.salt}:${otp}`).digest("hex");
    const actual = Buffer.from(submittedHash, "hex");
    const matches = expected.length === actual.length
      && expected.length > 0
      && crypto.timingSafeEqual(expected, actual);
    if (matches) {
      clearOtpFields(transaction, ref);
      return { status: "verified" };
    }

    const attempts = challenge.attempts + 1;
    if (attempts >= maxAttempts) {
      clearOtpFields(transaction, ref);
      return { status: "locked" };
    }
    transaction.set(ref, { attempts }, { merge: true });
    return { status: "incorrect", attemptsRemaining: maxAttempts - attempts };
  });
}

async function clearOtpChallenge(firestore, email, salt, { documentSecret } = {}) {
  const ref = getChallengeRef(firestore, email, documentSecret);
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists || snapshot.data().salt !== salt) return false;
    clearOtpFields(transaction, ref);
    return true;
  });
}

module.exports = {
  COLLECTION,
  MAX_ATTEMPTS,
  MAX_SENDS_PER_WINDOW,
  OtpLimitError,
  RESEND_COOLDOWN_MS,
  SEND_WINDOW_MS,
  clearOtpChallenge,
  consumeOtpChallenge,
  issueOtpChallenge,
  normalizeEmail
};
