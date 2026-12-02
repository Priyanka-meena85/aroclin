"use strict";

const crypto = require("crypto");
const {
  OtpLimitError,
  clearOtpChallenge,
  consumeOtpChallenge,
  issueOtpChallenge,
  normalizeEmail
} = require("../../../firebase-otp");
const {
  getFirebasePatientMapping,
  getOrCreateFirebasePatient,
  saveFirebasePatientMapping
} = require("../../../firebase-patient");
const { DEMO_ACCOUNTS, DEMO_AUTH_ENABLED, DEMO_PREVIEW_DEPLOYMENT, JWT_SECRET } = require("../config");
const { generateUniqueId, saveDb } = require("../db");
const { getFirebaseServices } = require("../firebase");
const { clearSessionCookie, parseJsonBody, requireAuth, sendJson, setSessionCookie } = require("../http");
const { sendEmailOtp } = require("../notifications");
const { checkRateLimit, createJwt, safeSecretEqual, verifyPassword } = require("../security");

async function handleAuthRoutes(ctx) {
  const { req, res, pathname, clientIp, db } = ctx;

  if (pathname === "/api/auth/email-otp/send" && req.method === "POST") {
    try {
      const email = normalizeEmail((await parseJsonBody(req)).email);
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        sendJson(res, 400, { error: "Enter a valid email address." });
        return true;
      }
      const ipLimit = checkRateLimit(`email-otp-send:${clientIp}:${email}`, 5, 3600000);
      if (!ipLimit.allowed) {
        sendJson(res, 429, { error: "Too many verification emails requested. Try again later." });
        return true;
      }
      const isDemoEmail = DEMO_AUTH_ENABLED && email === DEMO_ACCOUNTS.patient.email;
      if (!isDemoEmail) {
        const otp = String(crypto.randomInt(100000, 1000000));
        const salt = crypto.randomBytes(16).toString("hex");
        const challenge = {
          salt,
          codeHash: crypto.createHash("sha256").update(`${salt}:${otp}`).digest("hex"),
          expiresAt: Date.now() + 10 * 60 * 1000
        };
        const { firestore } = getFirebaseServices();
        await issueOtpChallenge(firestore, email, challenge, { documentSecret: JWT_SECRET });
        try {
          await sendEmailOtp(email, otp);
        } catch (error) {
          await clearOtpChallenge(firestore, email, salt, { documentSecret: JWT_SECRET });
          throw error;
        }
      }
      sendJson(res, 200, {
        success: true,
        email,
        message: isDemoEmail ? "Local demo code is configured for this email." : "Verification code sent to your email. It expires in 10 minutes."
      });
    } catch (error) {
      if (error instanceof OtpLimitError) {
        sendJson(res, error.statusCode, { error: error.message });
        return true;
      }
      console.error("Email OTP request failed:", error.code || "otp_request_error");
      if (error.message && error.message.startsWith("Email verification")) {
        sendJson(res, 502, { error: error.message });
        return true;
      }
      sendJson(res, 503, { error: "Email verification is temporarily unavailable. Please try again later." });
    }
    return true;
  }

  if (pathname === "/api/auth/email-otp/verify" && req.method === "POST") {
    try {
      const payload = await parseJsonBody(req);
      const email = normalizeEmail(payload.email);
      const otp = String(payload.otp || "").trim();
      const name = String(payload.name || "").trim().slice(0, 100);
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(otp)) {
        sendJson(res, 400, { error: "Enter a valid email address and six-digit code." });
        return true;
      }
      const otpLimit = checkRateLimit(`email-otp-check:${clientIp}:${email}`, 10, 3600000);
      if (!otpLimit.allowed) {
        sendJson(res, 429, { error: "Too many verification attempts. Try again later." });
        return true;
      }
      const isDemoEmail = DEMO_AUTH_ENABLED && email === DEMO_ACCOUNTS.patient.email;
      if (isDemoEmail && !safeSecretEqual(otp, DEMO_ACCOUNTS.patient.otp)) {
        sendJson(res, 401, { error: "The demo verification code is incorrect." });
        return true;
      }
      if (!isDemoEmail) {
        const { firestore } = getFirebaseServices();
        const outcome = await consumeOtpChallenge(firestore, email, otp, { documentSecret: JWT_SECRET });
        if (outcome.status === "locked") { sendJson(res, 429, { error: "Too many incorrect codes. Request a new verification email." }); return true; }
        if (outcome.status === "expired") { sendJson(res, 401, { error: "The verification code has expired. Request a new one." }); return true; }
        if (outcome.status === "missing") { sendJson(res, 401, { error: "The verification code is invalid, expired, or already used. Request a new one." }); return true; }
        if (outcome.status !== "verified") { sendJson(res, 401, { error: "The verification code is incorrect." }); return true; }
      }

      let patient = db.patients.find((item) => normalizeEmail(item.email) === email);
      if (!patient) {
        patient = {
          id: generateUniqueId(db),
          name: (isDemoEmail ? DEMO_ACCOUNTS.patient.name : name) || "Verified Patient",
          email,
          phone: "",
          age: 30,
          gender: "Not specified",
          role: "patient",
          familyMembers: []
        };
        db.patients.push(patient);
      } else if (name && (!patient.name || patient.name === "Verified Patient")) {
        patient.name = name;
      }
      saveDb();

      if (isDemoEmail) {
        const token = createJwt({ role: "patient", patientId: patient.id, email, phone: patient.phone || "", name: patient.name });
        setSessionCookie(req, res, token);
        sendJson(res, 200, { success: true, token, patient });
        return true;
      }

      const { auth, firestore, fieldValue } = getFirebaseServices();
      const firebaseUser = await getOrCreateFirebasePatient(auth, email, patient.name);
      await saveFirebasePatientMapping({
        fieldValue,
        firestore,
        uid: firebaseUser.uid,
        email,
        patientId: patient.id,
        documentSecret: JWT_SECRET
      });
      const customToken = await auth.createCustomToken(firebaseUser.uid, { role: "patient" });
      sendJson(res, 200, { success: true, customToken });
    } catch (error) {
      console.error("Email OTP verification failed:", error.code || "otp_verify_error");
      sendJson(res, 503, { error: "We could not complete patient sign-in. Please request a new code and try again." });
    }
    return true;
  }

  if (pathname === "/api/auth/firebase/session" && req.method === "POST") {
    try {
      const { firebaseIdToken, profile } = await parseJsonBody(req);
      if (typeof firebaseIdToken !== "string" || firebaseIdToken.length < 20 || firebaseIdToken.length > 10000) {
        sendJson(res, 400, { error: "A valid Firebase ID token is required." });
        return true;
      }
      const { auth, firestore, fieldValue } = getFirebaseServices();
      const decoded = await auth.verifyIdToken(firebaseIdToken, true);
      const email = normalizeEmail(decoded.email);
      const signInProvider = decoded.firebase?.sign_in_provider || "";
      const isPatientSignIn = decoded.role === "patient" || signInProvider === "google.com" || signInProvider === "password";
      if (!email || decoded.email_verified !== true || !isPatientSignIn) {
        sendJson(res, 403, { error: "Verified patient sign-in is required. Please verify your email address first." });
        return true;
      }
      const mapping = await getFirebasePatientMapping({
        firestore,
        uid: decoded.uid,
        email,
        documentSecret: JWT_SECRET
      });

      let patient = mapping
        ? db.patients.find((item) => item.id === mapping.patientId && normalizeEmail(item.email) === email)
        : null;
      if (!patient) {
        if (decoded.role === "patient") {
          sendJson(res, 403, {
            error: mapping
              ? "The linked patient record could not be verified."
              : "This Firebase account is not linked to a verified patient record."
          });
          return true;
        }
        const details = profile && typeof profile === "object" ? profile : {};
        const profileName = String(details.name || decoded.name || "").trim().slice(0, 80);
        const profilePhone = String(details.phone || "").replace(/\D/g, "");
        const profileAge = Number(details.age);
        const profileGender = ["Female", "Male", "Other"].includes(details.gender) ? details.gender : "";
        patient = db.patients.find((item) => normalizeEmail(item.email) === email);
        if (!patient) {
          patient = {
            id: generateUniqueId(db),
            name: profileName || "Verified Patient",
            email,
            phone: /^\d{10}$/.test(profilePhone) ? profilePhone : "",
            age: Number.isInteger(profileAge) && profileAge > 0 && profileAge <= 120 ? profileAge : 30,
            gender: profileGender || "Not specified",
            role: "patient",
            familyMembers: []
          };
          db.patients.push(patient);
        } else if (profileName && (!patient.name || patient.name === "Verified Patient")) {
          patient.name = profileName;
        }
        try {
          await saveFirebasePatientMapping({
            fieldValue,
            firestore,
            uid: decoded.uid,
            email,
            patientId: patient.id,
            documentSecret: JWT_SECRET
          });
        } catch (_) {
          sendJson(res, 409, { error: "This email is already linked to another sign-in method. Please use that method to log in." });
          return true;
        }
        saveDb();
      }

      const token = createJwt({
        role: "patient",
        patientId: patient.id,
        email,
        phone: patient.phone || "",
        name: patient.name
      });
      setSessionCookie(req, res, token);
      sendJson(res, 200, { success: true, token, patient });
    } catch (error) {
      console.error("Firebase patient session exchange failed:", error.code || "firebase_session_error");
      sendJson(res, 401, { error: "Firebase patient authentication could not be verified. Please sign in again." });
    }
    return true;
  }

  if (pathname === "/api/auth/doctor/login" && req.method === "POST") {
    try {
      const { doctorId, username, password, pin } = await parseJsonBody(req);
      const loginName = String(username || doctorId || "").trim().toLowerCase();
      const loginLimit = checkRateLimit(`doctor-login:${clientIp}:${loginName}`, 8, 15 * 60 * 1000);
      if (!loginLimit.allowed) {
        sendJson(res, 429, { error: "Too many sign-in attempts. Try again later." });
        return true;
      }
      const submittedPassword = String(password || pin || "");
      const isDemoDoctor = DEMO_AUTH_ENABLED
        && loginName === DEMO_ACCOUNTS.doctor.username
        && safeSecretEqual(submittedPassword, DEMO_ACCOUNTS.doctor.password);
      const account = (db.staffAccounts || []).find(
        (item) => item.role === "doctor" && String(item.username || "").toLowerCase() === loginName && item.active !== false
      );
      if ((!account || !verifyPassword(submittedPassword, account.salt, account.passwordHash)) && !isDemoDoctor) {
        sendJson(res, 401, { error: "Invalid staff credentials." });
        return true;
      }
      const doctorIdForLogin = isDemoDoctor ? DEMO_ACCOUNTS.doctor.doctorId : account.doctorId;
      const doctor = db.doctors.find((item) => item.id === doctorIdForLogin);
      if (!doctor) {
        sendJson(res, 403, { error: "This doctor account is not linked to an active doctor profile." });
        return true;
      }
      const token = createJwt({ role: "doctor", doctorId: doctor.id, name: doctor.name, staffId: account?.id || "local-demo-doctor" });
      setSessionCookie(req, res, token);
      sendJson(res, 200, { success: true, token, doctor });
    } catch (e) {
      sendJson(res, 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/auth/receptionist/login" && req.method === "POST") {
    try {
      const { username, password, pin } = await parseJsonBody(req);
      const loginName = String(username || "").trim().toLowerCase();
      const loginLimit = checkRateLimit(`reception-login:${clientIp}:${loginName}`, 8, 15 * 60 * 1000);
      if (!loginLimit.allowed) {
        sendJson(res, 429, { error: "Too many sign-in attempts. Try again later." });
        return true;
      }
      const submittedPassword = String(password || pin || "");
      const isDemoReceptionist = DEMO_AUTH_ENABLED
        && loginName === DEMO_ACCOUNTS.receptionist.username
        && safeSecretEqual(submittedPassword, DEMO_ACCOUNTS.receptionist.password);
      const account = (db.staffAccounts || []).find(
        (item) => item.role === "receptionist" && String(item.username || "").toLowerCase() === loginName && item.active !== false
      );
      if ((!account || !verifyPassword(submittedPassword, account.salt, account.passwordHash)) && !isDemoReceptionist) {
        sendJson(res, 401, { error: "Invalid staff credentials." });
        return true;
      }
      const receptionistName = isDemoReceptionist ? DEMO_ACCOUNTS.receptionist.name : account.name;
      const token = createJwt({ role: "receptionist", name: receptionistName, staffId: account?.id || "local-demo-receptionist" });
      setSessionCookie(req, res, token);
      sendJson(res, 200, {
        success: true,
        token,
        receptionist: { name: receptionistName, role: "receptionist" }
      });
    } catch (e) {
      sendJson(res, 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/auth/admin/login" && req.method === "POST") {
    try {
      const { adminId, password } = await parseJsonBody(req);
      const loginName = String(adminId || "").trim();
      const loginLimit = checkRateLimit(`admin-login:${clientIp}:${loginName}`, 8, 15 * 60 * 1000);
      if (!loginLimit.allowed) {
        sendJson(res, 429, { error: "Too many sign-in attempts. Try again later." });
        return true;
      }
      const isDemoAdmin = DEMO_AUTH_ENABLED
        && safeSecretEqual(loginName, DEMO_ACCOUNTS.admin.username)
        && safeSecretEqual(password, DEMO_ACCOUNTS.admin.password);
      const isConfiguredAdmin = !DEMO_PREVIEW_DEPLOYMENT
        && safeSecretEqual(loginName, process.env.ADMIN_USERNAME)
        && safeSecretEqual(password, process.env.ADMIN_PASSWORD);
      if (!isConfiguredAdmin && !isDemoAdmin) {
        sendJson(res, 401, { error: "Invalid administrator credentials." });
        return true;
      }
      const token = createJwt({ role: "admin", name: "aroclin Administrator" });
      setSessionCookie(req, res, token);
      sendJson(res, 200, {
        success: true,
        token,
        admin: { name: "Clinic Administrator", role: "admin" }
      });
    } catch (e) {
      sendJson(res, 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/auth/session" && req.method === "GET") {
    const claims = requireAuth(req, res);
    if (claims) sendJson(res, 200, { authenticated: true, user: claims });
    return true;
  }

  if (pathname === "/api/auth/logout" && req.method === "POST") {
    clearSessionCookie(res);
    sendJson(res, 200, { success: true });
    return true;
  }

  return false;
}

module.exports = { handleAuthRoutes };
