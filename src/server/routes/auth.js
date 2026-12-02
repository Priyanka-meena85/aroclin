"use strict";

const crypto = require("crypto");
const { normalizeEmail } = require("../../../firebase-otp");
const {
  getFirebasePatientMapping,
  saveFirebasePatientMapping
} = require("../../../firebase-patient");
const { DEMO_ACCOUNTS, DEMO_AUTH_ENABLED, DEMO_PREVIEW_DEPLOYMENT, JWT_SECRET } = require("../config");
const { generateUniqueId, sanitizePatient, saveDb } = require("../db");
const { getFirebaseServices } = require("../firebase");
const { clearSessionCookie, getAuthClaims, parseJsonBody, requireAuth, sendJson, setSessionCookie } = require("../http");
const { checkRateLimit, createJwt, hashPassword, safeSecretEqual, verifyPassword } = require("../security");

function isFirestoreUnavailableError(error) {
  if (!error) return false;
  const code = Number(error.code);
  const msg = String(error.message || "");
  return code === 7 || code === 5 || code === 14
    || /firestore\.googleapis\.com|Cloud Firestore API|Firebase Admin is not configured|UNAVAILABLE|PERMISSION_DENIED|NOT_FOUND/i.test(msg);
}

async function handleAuthRoutes(ctx) {
  const { req, res, pathname, clientIp, db } = ctx;

  if (pathname === "/api/auth/patient/signup" && req.method === "POST") {
    try {
      const limit = checkRateLimit(`patient-signup:${clientIp}`, 10, 15 * 60 * 1000);
      if (!limit.allowed) {
        sendJson(res, 429, { error: "Too many sign-up attempts. Please try again later." });
        return true;
      }
      const payload = await parseJsonBody(req);
      const profile = payload.profile && typeof payload.profile === "object" ? payload.profile : {};
      const email = normalizeEmail(payload.email);
      const password = String(payload.password || "");
      const name = String(payload.name || profile.name || "").trim().slice(0, 100);
      const phoneRaw = String(payload.phone ?? profile.phone ?? "").replace(/\D/g, "");
      const ageVal = Number(payload.age ?? profile.age);
      const genderRaw = String(payload.gender ?? profile.gender ?? "");
      const gender = ["Female", "Male", "Other"].includes(genderRaw) ? genderRaw : "Not specified";

      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        sendJson(res, 400, { error: "Enter a valid email address." });
        return true;
      }
      if (name.length < 2) {
        sendJson(res, 400, { error: "Please enter your full name." });
        return true;
      }
      if (password.length < 8 || password.length > 128) {
        sendJson(res, 400, { error: "Password must be between 8 and 128 characters." });
        return true;
      }
      if (phoneRaw && !/^\d{10}$/.test(phoneRaw)) {
        sendJson(res, 400, { error: "Enter a valid 10-digit mobile number." });
        return true;
      }

      const existing = db.patients.find((item) => normalizeEmail(item.email) === email);
      if (existing) {
        const message = existing.firebaseUid && !existing.passwordHash
          ? "This email uses Google Sign-In. Tap Continue with Google to log in."
          : "An account with this email already exists. Please log in instead.";
        sendJson(res, 409, { error: message });
        return true;
      }

      const passwordRecord = hashPassword(password);
      const patient = {
        id: generateUniqueId(db),
        name,
        email,
        phone: phoneRaw || "",
        age: Number.isInteger(ageVal) && ageVal > 0 && ageVal <= 120 ? ageVal : 30,
        gender,
        role: "patient",
        salt: passwordRecord.salt,
        passwordHash: passwordRecord.hash,
        familyMembers: [],
        createdAt: new Date().toISOString()
      };
      db.patients.push(patient);
      saveDb();

      const token = createJwt({ role: "patient", patientId: patient.id, email, phone: patient.phone || "", name: patient.name });
      setSessionCookie(req, res, token);
      sendJson(res, 201, { success: true, token, patient: sanitizePatient(patient) });
    } catch (e) {
      sendJson(res, 400, { error: e.message || "Could not create patient account." });
    }
    return true;
  }

  if (pathname === "/api/auth/patient/login" && req.method === "POST") {
    try {
      const payload = await parseJsonBody(req);
      const email = normalizeEmail(payload.email);
      const password = String(payload.password || "");
      const loginLimit = checkRateLimit(`patient-login:${clientIp}:${email}`, 8, 15 * 60 * 1000);
      if (!loginLimit.allowed) {
        sendJson(res, 429, { error: "Too many sign-in attempts. Try again later." });
        return true;
      }
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
        sendJson(res, 400, { error: "Enter your email address and password." });
        return true;
      }

      const isDemoPatient = DEMO_AUTH_ENABLED
        && email === DEMO_ACCOUNTS.patient.email
        && safeSecretEqual(password, DEMO_ACCOUNTS.patient.password);
      if (isDemoPatient) {
        let patient = db.patients.find((item) => normalizeEmail(item.email) === email);
        if (!patient) {
          patient = {
            id: generateUniqueId(db),
            name: DEMO_ACCOUNTS.patient.name,
            email,
            phone: "",
            age: 30,
            gender: "Not specified",
            role: "patient",
            familyMembers: []
          };
          db.patients.push(patient);
          saveDb();
        }
        const token = createJwt({ role: "patient", patientId: patient.id, email, phone: patient.phone || "", name: patient.name });
        setSessionCookie(req, res, token);
        sendJson(res, 200, { success: true, token, patient: sanitizePatient(patient) });
        return true;
      }

      const patient = db.patients.find((item) => normalizeEmail(item.email) === email);
      if (!patient) {
        sendJson(res, 401, { error: "Invalid email or password." });
        return true;
      }
      if (!patient.passwordHash && !patient.hash) {
        const msg = patient.firebaseUid
          ? "This email uses Google Sign-In. Tap Continue with Google to log in."
          : "Invalid email or password.";
        sendJson(res, 401, { error: msg });
        return true;
      }
      if (!verifyPassword(password, patient.salt, patient.passwordHash || patient.hash)) {
        sendJson(res, 401, { error: "Invalid email or password." });
        return true;
      }

      const token = createJwt({ role: "patient", patientId: patient.id, email, phone: patient.phone || "", name: patient.name });
      setSessionCookie(req, res, token);
      sendJson(res, 200, { success: true, token, patient: sanitizePatient(patient) });
    } catch (e) {
      sendJson(res, 400, { error: e.message || "Could not sign in." });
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
      let mapping = null;
      let firestoreAvailable = true;
      try {
        mapping = await getFirebasePatientMapping({
          firestore,
          uid: decoded.uid,
          email,
          documentSecret: JWT_SECRET
        });
      } catch (mapErr) {
        if (!isFirestoreUnavailableError(mapErr)) throw mapErr;
        firestoreAvailable = false;
      }

      let patient = mapping
        ? db.patients.find((item) => item.id === mapping.patientId && normalizeEmail(item.email) === email)
        : null;
      if (!patient && !firestoreAvailable) {
        patient = db.patients.find((item) => normalizeEmail(item.email) === email && item.firebaseUid === decoded.uid) || null;
      }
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
            firebaseUid: decoded.uid,
            familyMembers: []
          };
          db.patients.push(patient);
        } else {
          if (patient.firebaseUid && patient.firebaseUid !== decoded.uid) {
            sendJson(res, 409, { error: "This email is already linked to another sign-in method. Please use that method to log in." });
            return true;
          }
          if (!patient.firebaseUid) {
            patient.firebaseUid = decoded.uid;
            // Email/password sign-up never verified the email. Now that Google has proven who
            // owns it, drop any password set before this point so a pre-registered attacker
            // password cannot be used to enter the real owner's account.
            delete patient.passwordHash;
            delete patient.hash;
            delete patient.salt;
          }
          if (profileName && (!patient.name || patient.name === "Verified Patient")) {
            patient.name = profileName;
          }
        }
        if (firestoreAvailable) {
          try {
            await saveFirebasePatientMapping({
              fieldValue,
              firestore,
              uid: decoded.uid,
              email,
              patientId: patient.id,
              documentSecret: JWT_SECRET
            });
          } catch (saveErr) {
            if (!isFirestoreUnavailableError(saveErr)) {
              sendJson(res, 409, { error: "This email is already linked to another sign-in method. Please use that method to log in." });
              return true;
            }
          }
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
      sendJson(res, 200, { success: true, token, patient: sanitizePatient(patient) });
    } catch (error) {
      console.error("Firebase patient session exchange failed:", error.code || "firebase_session_error");
      if (error.message && error.message.startsWith("Firebase Admin is not configured")) {
        sendJson(res, 503, { error: error.message });
        return true;
      }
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
      if ((!account || !verifyPassword(submittedPassword, account.salt, account.passwordHash || account.hash)) && !isDemoDoctor) {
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
      if ((!account || !verifyPassword(submittedPassword, account.salt, account.passwordHash || account.hash)) && !isDemoReceptionist) {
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
      const registeredAdmin = (db.staffAccounts || []).find(
        (item) => item.role === "admin" && String(item.username || "").toLowerCase() === loginName.toLowerCase() && item.active !== false
      );
      const isRegisteredAdmin = Boolean(registeredAdmin && verifyPassword(password, registeredAdmin.salt, registeredAdmin.hash || registeredAdmin.passwordHash));
      if (!isConfiguredAdmin && !isDemoAdmin && !isRegisteredAdmin) {
        sendJson(res, 401, { error: "Invalid administrator credentials." });
        return true;
      }
      const adminName = isRegisteredAdmin ? registeredAdmin.name : "Clinic Administrator";
      const token = createJwt({ role: "admin", name: adminName, staffId: registeredAdmin?.id || "admin" });
      setSessionCookie(req, res, token);
      sendJson(res, 200, {
        success: true,
        token,
        admin: { name: adminName, role: "admin" }
      });
    } catch (e) {
      sendJson(res, 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/auth/staff/signup" && req.method === "POST") {
    try {
      const limit = checkRateLimit(`staff-signup:${clientIp}`, 10, 15 * 60 * 1000);
      if (!limit.allowed) {
        sendJson(res, 429, { error: "Too many registration attempts. Please try again later." });
        return true;
      }
      const payload = await parseJsonBody(req);
      const role = String(payload.role || "").trim().toLowerCase();
      const name = String(payload.name || "").trim().slice(0, 100);
      const username = String(payload.username || "").trim().toLowerCase();
      const password = String(payload.password || "");
      const inviteCode = String(payload.inviteCode || "").trim();

      if (!["doctor", "receptionist", "admin"].includes(role)) {
        sendJson(res, 400, { error: "Choose doctor, receptionist, or admin role." });
        return true;
      }
      if (name.length < 2 || !/^[a-z0-9._@-]{3,80}$/.test(username) || password.length < 8) {
        sendJson(res, 400, { error: "Provide full name, a valid username (3-80 chars: a-z, 0-9, . _ @ -), and password of at least 8 characters." });
        return true;
      }

      const claims = getAuthClaims(req);
      const isAdminCaller = claims?.role === "admin";
      const configuredInvite = String(process.env.CLINIC_INVITE_CODE || "").trim();
      const hasValidInvite = Boolean(configuredInvite && safeSecretEqual(inviteCode, configuredInvite));
      // Admin accounts can only be created by an existing administrator, never by invite code.
      if (role === "admin" && !isAdminCaller) {
        sendJson(res, 403, { error: "Admin accounts can only be created by a signed-in administrator from the Admin portal." });
        return true;
      }
      if (!DEMO_AUTH_ENABLED && !isAdminCaller && !hasValidInvite) {
        sendJson(res, 403, { error: "A valid Clinic Invite Code (or Admin session) is required to register staff accounts." });
        return true;
      }

      db.staffAccounts = db.staffAccounts || [];
      if (db.staffAccounts.some((acc) => String(acc.username || "").toLowerCase() === username)) {
        sendJson(res, 409, { error: "That staff username already exists. Please log in instead." });
        return true;
      }

      let linkedDoctor = null;
      if (role === "doctor") {
        const requestedDocId = String(payload.doctorId || "").trim();
        if (requestedDocId && requestedDocId !== "__new__") {
          linkedDoctor = db.doctors.find((d) => d.id === requestedDocId);
          if (!linkedDoctor) {
            sendJson(res, 404, { error: "Selected doctor profile was not found." });
            return true;
          }
          const alreadyClaimed = db.staffAccounts.some((acc) => acc.role === "doctor" && acc.doctorId === linkedDoctor.id)
            || (DEMO_AUTH_ENABLED && linkedDoctor.id === DEMO_ACCOUNTS.doctor.doctorId);
          if (alreadyClaimed) {
            sendJson(res, 409, { error: "That doctor profile already has a login. Ask the clinic administrator for access." });
            return true;
          }
        } else {
          const specialty = String(payload.specialty || "General Physician").trim().slice(0, 60);
          const fees = Math.max(100, Math.min(10000, Number(payload.fees) || 500));
          const qualifications = String(payload.qualifications || "MBBS, MD").trim().slice(0, 80);
          const slugBase = name.replace(/^dr\.?\s*/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "doctor";
          let slug = slugBase;
          let counter = 1;
          while (db.doctors.some((d) => d.id === slug)) {
            counter += 1;
            slug = `${slugBase}-${counter}`;
          }
          linkedDoctor = {
            id: slug,
            name: /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`,
            degree: qualifications,
            specialty,
            group: specialty,
            location: "Pune",
            experienceYears: 5,
            languages: ["Hindi", "English"],
            fees,
            timing: "Mon-Sat, 10:00 AM - 2:00 PM",
            rating: 5.0,
            reviewCount: 1,
            isOnLeave: false,
            bio: `${specialty} consultation at aroclin.`,
            reviews: []
          };
          db.doctors.push(linkedDoctor);
          db.queues = db.queues || {};
          db.queues[slug] = { currentToken: 1, estimatedWaitMins: 10, isDelayed: false, delayMinutes: 0 };
        }
      }

      const passwordRecord = hashPassword(password);
      const account = {
        id: `staff-${crypto.randomBytes(8).toString("hex")}`,
        name: linkedDoctor ? linkedDoctor.name : name,
        username,
        role,
        doctorId: linkedDoctor ? linkedDoctor.id : "",
        active: true,
        salt: passwordRecord.salt,
        passwordHash: passwordRecord.hash,
        createdAt: new Date().toISOString()
      };
      db.staffAccounts.unshift(account);
      saveDb();

      if (role === "doctor") {
        const token = createJwt({ role: "doctor", doctorId: linkedDoctor.id, name: linkedDoctor.name, staffId: account.id });
        setSessionCookie(req, res, token);
        sendJson(res, 201, { success: true, role: "doctor", token, doctor: linkedDoctor });
        return true;
      }
      if (role === "receptionist") {
        const token = createJwt({ role: "receptionist", name: account.name, staffId: account.id });
        setSessionCookie(req, res, token);
        sendJson(res, 201, { success: true, role: "receptionist", token, receptionist: { name: account.name, role: "receptionist" } });
        return true;
      }
      const token = createJwt({ role: "admin", name: account.name, staffId: account.id });
      setSessionCookie(req, res, token);
      sendJson(res, 201, { success: true, role: "admin", token, admin: { name: account.name, role: "admin" } });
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

  if (pathname === "/api/auth/demo" && req.method === "POST") {
    if (!DEMO_AUTH_ENABLED) {
      sendJson(res, 403, { error: "Demo sign-in is disabled in this environment." });
      return true;
    }
    try {
      const { role } = await parseJsonBody(req);
      const targetRole = String(role || "").toLowerCase();
      if (targetRole === "patient") {
        const email = DEMO_ACCOUNTS.patient.email;
        let patient = db.patients.find((item) => normalizeEmail(item.email) === email);
        if (!patient) {
          patient = {
            id: generateUniqueId(db),
            name: DEMO_ACCOUNTS.patient.name,
            email,
            phone: "",
            age: 30,
            gender: "Not specified",
            role: "patient",
            familyMembers: []
          };
          db.patients.push(patient);
          saveDb();
        }
        const token = createJwt({ role: "patient", patientId: patient.id, email, phone: patient.phone || "", name: patient.name });
        setSessionCookie(req, res, token);
        sendJson(res, 200, { success: true, role: "patient", token, patient: sanitizePatient(patient) });
        return true;
      }
      if (targetRole === "doctor") {
        const doctor = db.doctors.find((item) => item.id === DEMO_ACCOUNTS.doctor.doctorId);
        if (!doctor) {
          sendJson(res, 404, { error: "Demo doctor profile not found." });
          return true;
        }
        const token = createJwt({ role: "doctor", doctorId: doctor.id, name: doctor.name, staffId: "local-demo-doctor" });
        setSessionCookie(req, res, token);
        sendJson(res, 200, { success: true, role: "doctor", token, doctor });
        return true;
      }
      if (targetRole === "receptionist") {
        const receptionistName = DEMO_ACCOUNTS.receptionist.name;
        const token = createJwt({ role: "receptionist", name: receptionistName, staffId: "local-demo-receptionist" });
        setSessionCookie(req, res, token);
        sendJson(res, 200, { success: true, role: "receptionist", token, receptionist: { name: receptionistName, role: "receptionist" } });
        return true;
      }
      if (targetRole === "admin") {
        const token = createJwt({ role: "admin", name: "aroclin Administrator" });
        setSessionCookie(req, res, token);
        sendJson(res, 200, { success: true, role: "admin", token, admin: { name: "Clinic Administrator", role: "admin" } });
        return true;
      }
      sendJson(res, 400, { error: "Unsupported demo role." });
    } catch (e) {
      sendJson(res, 400, { error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = { handleAuthRoutes };
