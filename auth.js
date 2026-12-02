/**
 * aroclin - Unified Role-Based Auth Engine (auth.js)
 * Patient verification and administrator-provisioned staff sign-in
 */

(function () {
  "use strict";

  const $ = (sel, parent = document) => parent.querySelector(sel);
  const $$ = (sel, parent = document) => parent.querySelectorAll(sel);

  const { escapeHtml, readJson, writeJson, showToast, refreshIcons } = window.CareWellCore;

  // Same post-login steps the patient portal expects as before; only called after the server issued a session.
  function finishPatientSignIn(patient) {
    if (!patient || !patient.id) return;
    localStorage.setItem("carewell_patient_auth", "true");
    localStorage.setItem("carewell_active_patient_member", patient.id);
    writeJson("carewell_active_patient_user", patient);
    showToast("Signed in. Opening your Patient Portal...");
    window.location.href = "/patient";
  }

  // Initialize only non-sensitive public clinic profile data. Authentication is server-side.
  function initDatabases() {
    if (!localStorage.getItem("carewell_patients_db")) {
      writeJson("carewell_patients_db", []);
    }

    if (!localStorage.getItem("carewell_doctors_db")) {
      const defaultDoctors = CareWellData?.doctors || [];
      writeJson("carewell_doctors_db", defaultDoctors);
    }
  }

  initDatabases();

  // Authentication State Getters & Setters
  const AuthState = {
    getActiveRole() {
      const exp = Number(localStorage.getItem("carewell_session_exp") || 0);
      if (exp && Date.now() > exp) {
        localStorage.removeItem("carewell_admin_auth");
        localStorage.removeItem("carewell_receptionist_auth");
        localStorage.removeItem("carewell_doctor_auth_id");
        localStorage.removeItem("carewell_patient_auth");
        localStorage.removeItem("carewell_active_patient_user");
        localStorage.removeItem("carewell_session_exp");
        return null;
      }
      if (localStorage.getItem("carewell_admin_auth") === "true") return "admin";
      if (localStorage.getItem("carewell_receptionist_auth") === "true") return "receptionist";
      if (localStorage.getItem("carewell_doctor_auth_id")) return "doctor";
      if (localStorage.getItem("carewell_patient_auth") === "true") return "patient";
      return null;
    },

    getActiveUser() {
      const role = this.getActiveRole();
      if (role === "admin") {
        return { role: "admin", name: "Clinic Admin", id: "admin@carewell" };
      }
      if (role === "receptionist") {
        return { role: "receptionist", name: "Front Desk", id: "reception@carewell" };
      }
      if (role === "doctor") {
        const docId = localStorage.getItem("carewell_doctor_auth_id");
        const doctors = readJson("carewell_doctors_db", CareWellData?.doctors || []);
        const doc = doctors.find((d) => d.id === docId) || { name: "Doctor" };
        return { role: "doctor", name: doc.name, id: docId, specialty: doc.specialty };
      }
      if (role === "patient") {
        const patientUser = readJson("carewell_active_patient_user", null);
        if (patientUser) return { role: "patient", ...patientUser };
        return { role: "patient", name: "Riya Sharma", patientId: "CW-2048", phone: "9811111111" };
      }
      return null;
    },

    logout() {
      window.CareWellApi?.logout().catch(() => {});
      localStorage.removeItem("carewell_jwt_token");
      localStorage.removeItem("carewell_admin_auth");
      localStorage.removeItem("carewell_receptionist_auth");
      localStorage.removeItem("carewell_doctor_auth_id");
      localStorage.removeItem("carewell_patient_auth");
      localStorage.removeItem("carewell_active_patient_user");
      localStorage.removeItem("carewell_session_exp");
      showToast("You have been logged out successfully.");
      window.CareWellAuth.renderHeaderAuth();
      if (window.location.pathname.includes("patient.html") ||
          window.location.pathname.includes("doctor.html") ||
          window.location.pathname.includes("receptionist.html") ||
          window.location.pathname.includes("admin.html")) {
        window.location.href = "/";
      }
    }
  };

  // Auth Modal & Form Renderer Component
  let currentAuthRole = "patient"; // 'patient' | 'doctor' | 'receptionist' | 'admin'
  let currentAuthTab = "login";    // 'login' | 'signup'
  let currentPatientMethod = "otp"; // 'otp' | 'password'
  let authRuntimeConfig = {
    loaded: false,
    demoAuthEnabled: false,
    staffSignupRequiresInvite: true,
    firebaseConfigured: false,
    missingFirebaseVars: [],
    demoAccounts: null
  };
  let authConfigPromise = null;

  function ensureAuthRuntimeConfig() {
    if (!authConfigPromise) {
      authConfigPromise = fetch("/api/public-config", { credentials: "same-origin" })
        .then((res) => (res.ok ? res.json() : {}))
        .then((cfg) => {
          const fc = cfg?.firebaseConfig || {};
          const missing = [];
          if (!fc.apiKey || !/^AIza[0-9A-Za-z_-]{20,}$/.test(fc.apiKey)) missing.push("FIREBASE_API_KEY (AIza...)");
          if (!fc.appId || !fc.appId.includes(":web:")) missing.push("FIREBASE_APP_ID");
          if (!fc.projectId) missing.push("FIREBASE_PROJECT_ID");
          authRuntimeConfig = {
            loaded: true,
            demoAuthEnabled: Boolean(cfg?.demoAuthEnabled),
            staffSignupRequiresInvite: cfg?.staffSignupRequiresInvite !== false,
            firebaseConfigured: missing.length === 0,
            missingFirebaseVars: missing,
            demoAccounts: cfg?.demoAccounts || null
          };
          if (authRuntimeConfig.firebaseConfigured && !authRuntimeConfig.demoAuthEnabled) {
            currentPatientMethod = "password";
          }
          return authRuntimeConfig;
        })
        .catch(() => {
          authRuntimeConfig.loaded = true;
          return authRuntimeConfig;
        });
    }
    return authConfigPromise;
  }

  function renderDemoLoginBox(role) {
    if (!authRuntimeConfig.demoAuthEnabled) return "";
    const info = authRuntimeConfig.demoAccounts?.[role];
    const credLine = info
      ? `ID: ${info.id} · ${info.secretLabel}: ${info.secret}`
      : "Demo account ready";
    return `
      <div class="mt-4 rounded-2xl border border-amber-200 bg-amber-50/80 p-3 text-xs">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-amber-900">Local Demo Account</p>
            <p class="text-[11px] text-amber-800 font-mono break-all">${escapeHtml(credLine)}</p>
          </div>
          <button type="button" id="btn-auth-demo-login" data-demo-role="${escapeHtml(role)}" class="shrink-0 px-3 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 transition shadow-2xs">
            1-Click Demo
          </button>
        </div>
      </div>`;
  }

  function renderAuthTabs(isSignup, label) {
    const tabClass = (active) => `h-9 rounded-xl transition ${active ? "bg-white text-tealbrand shadow-xs" : "text-slate-600 hover:text-slate-900"}`;
    return `
      <div class="grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1 text-xs font-semibold mb-4" role="tablist" aria-label="${escapeHtml(label)}">
        <button type="button" role="tab" aria-selected="${!isSignup}" data-tab-btn="login" class="${tabClass(!isSignup)}">Log in</button>
        <button type="button" role="tab" aria-selected="${isSignup}" data-tab-btn="signup" class="${tabClass(isSignup)}">Sign up</button>
      </div>`;
  }

  function getAuthFormHtml(role = currentAuthRole, tab = currentAuthTab) {
    const activeRole = AuthState.getActiveRole();
    const activeUser = AuthState.getActiveUser();
    if (activeRole && activeUser) {
      const targetUrl = activeRole === "admin" ? "admin.html" : activeRole === "doctor" ? "doctor.html" : activeRole === "receptionist" ? "receptionist.html" : "patient.html";
      return `
        <div class="auth-box bg-white rounded-3xl border border-sky-100 shadow-2xl overflow-hidden max-w-lg w-full mx-auto p-6 sm:p-8 text-center space-y-4">
          <span class="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-mint text-tealbrand mx-auto">
            <span class="icon icon-shield"></span>
          </span>
          <h3 class="font-display text-xl font-bold text-slate-900">Active Session: ${escapeHtml(activeUser.name)}</h3>
          <p class="text-xs text-slate-600">You are currently signed in as <strong>${escapeHtml(activeRole.toUpperCase())}</strong>. Other portals are locked until you log out.</p>
          <div class="flex flex-col sm:flex-row gap-2 pt-2">
            <a href="${targetUrl}" class="flex-1 h-11 rounded-xl bg-tealbrand text-white text-xs font-semibold flex items-center justify-center hover:bg-[#083D54] transition">Open My ${escapeHtml(activeRole.toUpperCase())} Portal</a>
            <button type="button" onclick="window.CareWellAuth.logout()" class="flex-1 h-11 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100 transition">Logout to Switch Role</button>
          </div>
        </div>`;
    }
    const doctors = readJson("carewell_doctors_db", CareWellData?.doctors || []);

    return `
      <div class="auth-box bg-white rounded-3xl border border-sky-100 shadow-2xl overflow-y-auto max-h-[90vh] max-w-lg w-full mx-auto">
        <!-- Modal Top Bar -->
        <div class="bg-slate-50 border-b border-sky-100 p-4 sm:p-5 flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-tealbrand text-white shadow-xs">
              <span class="icon icon-shield text-white"></span>
            </span>
            <div>
              <h3 class="font-display text-lg font-bold text-slate-900 leading-tight">aroclin Portals Access</h3>
              <p class="text-[11px] text-slate-500">Patients verify by email; staff accounts are assigned by the clinic administrator.</p>
            </div>
          </div>
          <button type="button" id="auth-modal-close" class="h-9 w-9 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100 flex items-center justify-center transition" aria-label="Close">
            <span class="icon icon-close text-slate-500"></span>
          </button>
        </div>

        <div class="p-6 sm:p-8 space-y-5">
          <!-- 1. Role Selection Pills -->
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-2 uppercase tracking-wider">Select Your Role:</label>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button type="button" data-role-btn="patient" class="py-2.5 px-2 rounded-2xl text-xs font-bold transition flex flex-col items-center gap-1 border ${
                role === "patient"
                  ? "bg-tealbrand text-white border-tealbrand shadow-xs"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-sky-50"
              }">
                <span class="icon icon-user ${role === "patient" ? "text-white" : "text-slate-700"}"></span>
                <span>Patient</span>
              </button>
              <button type="button" data-role-btn="doctor" class="py-2.5 px-2 rounded-2xl text-xs font-bold transition flex flex-col items-center gap-1 border ${
                role === "doctor"
                  ? "bg-tealbrand text-white border-tealbrand shadow-xs"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-sky-50"
              }">
                <span class="icon icon-stethoscope ${role === "doctor" ? "text-white" : "text-slate-700"}"></span>
                <span>Doctor</span>
              </button>
              <button type="button" data-role-btn="receptionist" class="py-2.5 px-2 rounded-2xl text-xs font-bold transition flex flex-col items-center gap-1 border ${
                role === "receptionist"
                  ? "bg-tealbrand text-white border-tealbrand shadow-xs"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-sky-50"
              }">
                <span class="icon icon-calendar ${role === "receptionist" ? "text-white" : "text-slate-700"}"></span>
                <span>Reception</span>
              </button>
              <button type="button" data-role-btn="admin" class="py-2.5 px-2 rounded-2xl text-xs font-bold transition flex flex-col items-center gap-1 border ${
                role === "admin"
                  ? "bg-tealbrand text-white border-tealbrand shadow-xs"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-sky-50"
              }">
                <span class="icon icon-shield ${role === "admin" ? "text-white" : "text-slate-700"}"></span>
                <span>Admin</span>
              </button>
            </div>
          </div>

          <!-- Dynamic role login form -->
          ${renderRoleForm(role, tab, doctors)}
        </div>
      </div>
    `;
  }

  function renderStaffSignupForm(role, doctors) {
    const isDoctor = role === "doctor";
    const inviteField = authRuntimeConfig.staffSignupRequiresInvite ? `
      <div>
        <label for="up-staff-invite" class="font-semibold text-slate-700 block mb-1">Clinic Invite Code</label>
        <input id="up-staff-invite" type="password" autocomplete="off" placeholder="Provided by Clinic Administrator" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
      </div>` : "";
    const doctorFields = isDoctor ? `
      <div>
        <label for="up-doc-profile" class="font-semibold text-slate-700 block mb-1">Doctor Profile</label>
        <select id="up-doc-profile" class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 bg-white outline-none">
          <option value="__new__">+ Register as New Doctor</option>
          ${doctors.map((d) => `<option value="${escapeHtml(d.id)}">Link existing: ${escapeHtml(d.name)} (${escapeHtml(d.specialty)})</option>`).join("")}
        </select>
      </div>
      <div id="up-doc-new-fields" class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <label for="up-doc-specialty" class="font-semibold text-slate-700 block mb-1">Specialty</label>
          <select id="up-doc-specialty" class="h-10 w-full px-2.5 text-xs rounded-xl border border-sky-200 bg-white outline-none">
            <option value="General Physician">General Physician</option>
            <option value="Cardiologist">Cardiologist</option>
            <option value="Dermatologist">Dermatologist</option>
            <option value="Pediatrician">Pediatrician</option>
            <option value="Orthopedic Surgeon">Orthopedics</option>
            <option value="Gynecologist">Gynecology</option>
            <option value="Dentist">Dentist</option>
            <option value="ENT Specialist">ENT</option>
          </select>
        </div>
        <div>
          <label for="up-doc-fee" class="font-semibold text-slate-700 block mb-1">Fee (₹)</label>
          <input id="up-doc-fee" type="number" min="100" max="10000" value="500" class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
        </div>
        <div>
          <label for="up-doc-degrees" class="font-semibold text-slate-700 block mb-1">Degree</label>
          <input id="up-doc-degrees" type="text" value="MBBS, MD" class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
        </div>
      </div>` : "";

    const roleTitles = { doctor: "Doctor", receptionist: "Receptionist", admin: "Admin" };
    return `
      ${renderAuthTabs(true, `${roleTitles[role]} account`)}
      <form id="form-auth-staff-signup" data-signup-role="${escapeHtml(role)}" class="space-y-3 text-xs">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label for="up-staff-name" class="font-semibold text-slate-700 block mb-1">Full Name</label>
            <input id="up-staff-name" type="text" autocomplete="name" placeholder="${isDoctor ? "Dr. Rajesh Mehra" : "Pooja Deshmukh"}" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
          </div>
          <div>
            <label for="up-staff-username" class="font-semibold text-slate-700 block mb-1">Staff Username / ID</label>
            <input id="up-staff-username" type="text" autocomplete="username" minlength="3" pattern="[a-zA-Z0-9._@-]{3,80}" placeholder="${isDoctor ? "dr.rajesh" : role === "admin" ? "admin.pooja" : "desk.pooja"}" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
          </div>
        </div>
        ${doctorFields}
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label for="up-staff-pwd" class="font-semibold text-slate-700 block mb-1">Create Password</label>
            <input id="up-staff-pwd" type="password" autocomplete="new-password" minlength="8" placeholder="Min 8 characters" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
          </div>
          <div>
            <label for="up-staff-pwd2" class="font-semibold text-slate-700 block mb-1">Confirm Password</label>
            <input id="up-staff-pwd2" type="password" autocomplete="new-password" minlength="8" placeholder="Re-enter password" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
          </div>
        </div>
        ${inviteField}
        <button type="submit" class="w-full h-11 rounded-xl ${role === "admin" ? "bg-slate-900 hover:bg-slate-800" : "bg-tealbrand hover:bg-[#083D54]"} text-white text-sm font-semibold transition shadow-xs flex items-center justify-center gap-1.5 mt-2">
          <span>Create ${roleTitles[role]} Account &amp; Sign In</span>
          <span class="icon icon-check"></span>
        </button>
      </form>`;
  }

  function renderRoleForm(role, tab, doctors) {
    // ---------------------------------------------
    // A. PATIENT ROLE
    // ---------------------------------------------
    if (role === "patient") {
      const isSignup = tab === "signup";
      const googleIcon = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;
      const useOtp = currentPatientMethod !== "password";
      const methodToggle = `
        <div class="grid grid-cols-2 gap-1 rounded-xl bg-sky-50 border border-sky-100 p-1 text-[11px] font-semibold mb-4">
          <button type="button" data-pat-method="otp" class="h-8 rounded-lg transition ${useOtp ? "bg-tealbrand text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"}">Email OTP Code</button>
          <button type="button" data-pat-method="password" class="h-8 rounded-lg transition ${!useOtp ? "bg-tealbrand text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"}">Email &amp; Password</button>
        </div>`;
      const header = `
          ${renderAuthTabs(isSignup, "Patient account")}
          <button id="btn-patient-google" type="button" class="w-full h-11 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 transition shadow-xs flex items-center justify-center gap-2 ${authRuntimeConfig.loaded && !authRuntimeConfig.firebaseConfigured ? "opacity-80" : ""}">
            ${googleIcon}
            <span>${isSignup ? "Sign up with Google" : "Continue with Google"}</span>
          </button>
          ${authRuntimeConfig.loaded && !authRuntimeConfig.firebaseConfigured ? `
            <p class="mt-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
              Google Sign-In needs <code>${escapeHtml((authRuntimeConfig.missingFirebaseVars.length ? authRuntimeConfig.missingFirebaseVars : ["FIREBASE_API_KEY", "FIREBASE_APP_ID", "FIREBASE_PROJECT_ID"]).join(", "))}</code> in server env. Use <strong>Email OTP</strong> below anytime.
            </p>` : ""}
          <div class="flex items-center gap-3 my-3.5 text-[11px] text-slate-400" aria-hidden="true">
            <span class="h-px flex-1 bg-slate-200"></span><span>or</span><span class="h-px flex-1 bg-slate-200"></span>
          </div>
          ${methodToggle}`;
      const status = `<p id="patient-auth-status" class="text-xs text-slate-500" aria-live="polite"></p>`;

      if (!isSignup) {
        if (useOtp) {
          return `
            ${header}
            <form id="form-auth-patient-otp" class="space-y-4 text-xs">
              <div>
                <label for="otp-pat-email" class="font-semibold text-slate-700 block mb-1">Email address</label>
                <div class="flex gap-2">
                  <input id="otp-pat-email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com" required class="h-11 flex-1 min-w-0 px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
                  <button type="button" id="btn-send-auth-otp" class="h-11 shrink-0 px-3.5 rounded-xl border border-sky-200 bg-mint text-tealbrand font-bold hover:bg-sky-100 transition">Send Code</button>
                </div>
              </div>
              <div>
                <label for="otp-pat-code" class="font-semibold text-slate-700 block mb-1">6-Digit Verification Code</label>
                <input id="otp-pat-code" type="text" inputmode="numeric" maxlength="6" pattern="\\d{6}" placeholder="123456" required class="h-11 w-full px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand tracking-widest font-mono">
              </div>
              <button type="submit" class="w-full h-11 rounded-xl bg-tealbrand text-white text-sm font-semibold hover:bg-[#083D54] transition shadow-xs flex items-center justify-center gap-1.5">
                <span>Verify &amp; Open Patient Portal</span>
                <span class="icon icon-arrow-right"></span>
              </button>
              ${status}
            </form>
            ${renderDemoLoginBox("patient")}
          `;
        }

        return `
          ${header}
          <form id="form-auth-patient-login" class="space-y-4 text-xs">
            <div>
              <label for="in-pat-email" class="font-semibold text-slate-700 block mb-1">Email address</label>
              <input id="in-pat-email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com" required class="h-11 w-full px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <div>
              <div class="flex items-center justify-between mb-1">
                <label for="in-pat-pwd" class="font-semibold text-slate-700">Password</label>
                <button id="btn-patient-forgot" type="button" class="text-[11px] font-semibold text-tealbrand hover:underline">Forgot password?</button>
              </div>
              <input id="in-pat-pwd" type="password" autocomplete="current-password" required class="h-11 w-full px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <button type="submit" class="w-full h-11 rounded-xl bg-tealbrand text-white text-sm font-semibold hover:bg-[#083D54] transition shadow-xs flex items-center justify-center gap-1.5">
              <span>Log in</span>
              <span class="icon icon-arrow-right"></span>
            </button>
            ${status}
          </form>
          ${renderDemoLoginBox("patient")}
        `;
      } else {
        if (useOtp) {
          return `
            ${header}
            <form id="form-auth-patient-otp-signup" class="space-y-3 text-xs">
              <div>
                <label for="up-otp-name" class="font-semibold text-slate-700 block mb-1">Full name</label>
                <input id="up-otp-name" type="text" autocomplete="name" maxlength="80" placeholder="For example: Priya Verma" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
              </div>
              <div>
                <label for="up-otp-email" class="font-semibold text-slate-700 block mb-1">Email address</label>
                <div class="flex gap-2">
                  <input id="up-otp-email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com" required class="h-10 flex-1 min-w-0 px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
                  <button type="button" id="btn-send-signup-otp" class="h-10 shrink-0 px-3 rounded-xl border border-sky-200 bg-mint text-tealbrand font-bold hover:bg-sky-100 transition">Send Code</button>
                </div>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label for="up-otp-phone" class="font-semibold text-slate-700 block mb-1">Mobile (10 Digits)</label>
                  <input id="up-otp-phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="98XXXXXXXX" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
                </div>
                <div>
                  <label for="up-otp-age" class="font-semibold text-slate-700 block mb-1">Age (Years)</label>
                  <input id="up-otp-age" type="number" min="1" max="110" placeholder="28" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
                </div>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label for="up-otp-gender" class="font-semibold text-slate-700 block mb-1">Gender</label>
                  <select id="up-otp-gender" class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 bg-white outline-none">
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label for="up-otp-code" class="font-semibold text-slate-700 block mb-1">6-Digit OTP</label>
                  <input id="up-otp-code" type="text" inputmode="numeric" maxlength="6" pattern="\\d{6}" placeholder="123456" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand tracking-widest font-mono">
                </div>
              </div>
              <button type="submit" class="w-full h-11 rounded-xl bg-tealbrand text-white text-sm font-semibold hover:bg-[#083D54] transition shadow-xs flex items-center justify-center gap-1.5 mt-2">
                <span>Create Account &amp; Verify</span>
                <span class="icon icon-check"></span>
              </button>
              ${status}
            </form>
          `;
        }
        // Patient Sign Up (Firebase Email + Password)
        return `
          ${header}
          <form id="form-auth-patient-signup" class="space-y-3 text-xs">
            <div>
              <label for="up-pat-name" class="font-semibold text-slate-700 block mb-1">Full name</label>
              <input id="up-pat-name" type="text" autocomplete="name" maxlength="80" placeholder="For example: Priya Verma" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <div>
              <label for="up-pat-email" class="font-semibold text-slate-700 block mb-1">Email address</label>
              <input id="up-pat-email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label for="up-pat-phone" class="font-semibold text-slate-700 block mb-1">Mobile (10 Digits)</label>
                <input id="up-pat-phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="98XXXXXXXX" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
              </div>
              <div>
                <label for="up-pat-age" class="font-semibold text-slate-700 block mb-1">Age (Years)</label>
                <input id="up-pat-age" type="number" min="1" max="110" placeholder="28" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
              </div>
            </div>
            <div>
              <label for="up-pat-gender" class="font-semibold text-slate-700 block mb-1">Gender</label>
              <select id="up-pat-gender" class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 bg-white outline-none">
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label for="up-pat-pwd" class="font-semibold text-slate-700 block mb-1">Create password</label>
                <input id="up-pat-pwd" type="password" autocomplete="new-password" minlength="8" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
              </div>
              <div>
                <label for="up-pat-pwd2" class="font-semibold text-slate-700 block mb-1">Confirm password</label>
                <input id="up-pat-pwd2" type="password" autocomplete="new-password" minlength="8" required class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
              </div>
            </div>
            <p class="text-[11px] text-slate-500">At least 8 characters. We'll email you a link to verify your address before your first login.</p>
            <button type="submit" class="w-full h-11 rounded-xl bg-tealbrand text-white text-sm font-semibold hover:bg-[#083D54] transition shadow-xs flex items-center justify-center gap-1.5 mt-2">
              <span>Create account</span>
              <span class="icon icon-check"></span>
            </button>
            ${status}
          </form>
        `;
      }
    }

    // ---------------------------------------------
    // B. DOCTOR ROLE
    // ---------------------------------------------
    else if (role === "doctor") {
      if (tab === "login") {
        return `
          ${renderAuthTabs(false, "Doctor account")}
          <form id="form-auth-doc-login" class="space-y-4 text-xs">
            <div>
              <label for="in-doc-select" class="font-semibold text-slate-700 block mb-1">Doctor staff username</label>
              <input id="in-doc-select" type="text" autocomplete="username" placeholder="demo.doctor" required class="h-11 w-full px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <div>
              <label for="in-doc-pin" class="font-semibold text-slate-700 block mb-1">Password</label>
              <input id="in-doc-pin" type="password" autocomplete="current-password" required class="h-11 w-full px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <button type="submit" class="w-full h-11 rounded-xl bg-tealbrand text-white text-sm font-semibold hover:bg-[#083D54] transition shadow-xs flex items-center justify-center gap-1.5">
              <span>Open Doctor Workspace</span>
              <span class="icon icon-arrow-right"></span>
            </button>
          </form>
          ${renderDemoLoginBox("doctor")}
        `;
      }
      return renderStaffSignupForm("doctor", doctors);
    }

    // ---------------------------------------------
    // C. RECEPTIONIST ROLE
    // ---------------------------------------------
    else if (role === "receptionist") {
      if (tab === "login") {
        return `
          ${renderAuthTabs(false, "Receptionist account")}
          <form id="form-auth-rec-login" class="space-y-4 text-xs">
            <div>
              <label for="in-rec-user" class="font-semibold text-slate-700 block mb-1">Receptionist ID</label>
              <input id="in-rec-user" type="text" autocomplete="username" placeholder="demo.reception" required class="h-11 w-full px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <div>
              <label for="in-rec-pin" class="font-semibold text-slate-700 block mb-1">Password / Desk PIN</label>
              <input id="in-rec-pin" type="password" autocomplete="current-password" placeholder="Enter password" required class="h-11 w-full px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <button type="submit" class="w-full h-11 rounded-xl bg-tealbrand text-white text-sm font-semibold hover:bg-[#083D54] transition shadow-xs flex items-center justify-center gap-1.5">
              <span>Open Receptionist Desk</span>
              <span class="icon icon-arrow-right"></span>
            </button>
          </form>
          ${renderDemoLoginBox("receptionist")}
        `;
      }
      return renderStaffSignupForm("receptionist", doctors);
    }

    // ---------------------------------------------
    // D. ADMIN ROLE
    // ---------------------------------------------
    else {
      if (tab === "login") {
        return `
          ${renderAuthTabs(false, "Admin account")}
          <form id="form-auth-admin-login" class="space-y-4 text-xs">
            <div>
              <label for="in-admin-user" class="font-semibold text-slate-700 block mb-1">Admin Username / Email</label>
              <input id="in-admin-user" type="text" autocomplete="username" placeholder="demo.admin" required class="h-11 w-full px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <div>
              <label for="in-admin-pwd" class="font-semibold text-slate-700 block mb-1">Admin Password</label>
              <input id="in-admin-pwd" type="password" autocomplete="current-password" placeholder="Enter Admin Password" required class="h-11 w-full px-3.5 text-sm rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
            </div>
            <button type="submit" class="w-full h-11 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition shadow-xs flex items-center justify-center gap-1.5">
              <span>Verify &amp; Open Admin Portal</span>
              <span class="icon icon-arrow-right"></span>
            </button>
          </form>
          ${renderDemoLoginBox("admin")}
        `;
      }
      return renderStaffSignupForm("admin", doctors);
    }
  }

  // Bind Actions inside the rendered form
  function bindAuthFormEvents(container) {
    // Role switcher pills
    $$("[data-role-btn]", container).forEach((btn) => {
      btn.addEventListener("click", () => {
        currentAuthRole = btn.dataset.roleBtn;
        reRenderContainer(container);
      });
    });

    // Login vs Signup tab
    $$("[data-tab-btn]", container).forEach((btn) => {
      btn.addEventListener("click", () => {
        currentAuthTab = btn.dataset.tabBtn;
        reRenderContainer(container);
      });
    });

    // Patient login method switcher (Email OTP vs Google/Password)
    $$("[data-pat-method]", container).forEach((btn) => {
      btn.addEventListener("click", () => {
        currentPatientMethod = btn.dataset.patMethod;
        reRenderContainer(container);
      });
    });

    // Real 1-Click Server Demo Login (active only when DEMO_AUTH_ENABLED=true)
    $("#btn-auth-demo-login", container)?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const role = btn.dataset.demoRole || currentAuthRole;
      btn.disabled = true;
      try {
        const result = await window.CareWellApi.demoLogin(role);
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        if (role === "patient" && result.patient) {
          finishPatientSignIn(result.patient);
        } else if (role === "doctor" && result.doctor) {
          localStorage.setItem("carewell_doctor_auth_id", result.doctor.id);
          window.location.href = "/doctor";
        } else if (role === "receptionist" && result.receptionist) {
          localStorage.setItem("carewell_receptionist_auth", "true");
          localStorage.setItem("carewell_staff_name", result.receptionist.name);
          window.location.href = "/receptionist";
        } else if (role === "admin") {
          localStorage.setItem("carewell_admin_auth", "true");
          window.location.href = "/admin";
        }
      } catch (error) {
        showToast(error.message || "Demo sign-in failed.");
        btn.disabled = false;
      }
    });

    // Patient Email OTP send & verify
    $("#btn-send-auth-otp", container)?.addEventListener("click", async () => {
      const email = ($("#otp-pat-email", container)?.value || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("Enter a valid email address first.");
      try {
        const result = await window.CareWellApi.sendEmailOtp(email);
        setPatientStatus(result.message || "Verification code sent to your email.");
        showToast(result.message || "Verification code sent to your email.");
      } catch (error) {
        setPatientStatus(error.message);
        showToast(error.message);
      }
    });

    $("#form-auth-patient-otp", container)?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const email = ($("#otp-pat-email", container)?.value || "").trim().toLowerCase();
      const otp = ($("#otp-pat-code", container)?.value || "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("Enter a valid email address.");
      if (!/^\d{6}$/.test(otp)) return showToast("Enter the 6-digit verification code.");
      setBusy(form, true);
      setPatientStatus("Verifying code...");
      try {
        const result = await window.CareWellApi.verifyEmailOtp(email, otp);
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        finishPatientSignIn(result.patient);
      } catch (error) {
        setPatientStatus(error.message);
        showToast(error.message);
      } finally {
        setBusy(form, false);
      }
    });

    // Close button
    $("#auth-modal-close", container)?.addEventListener("click", () => {
      window.CareWellAuth.closeModal();
    });

    const PENDING_PROFILE_KEY = "carewell_pending_patient_profile";
    const setPatientStatus = (message) => {
      const status = $("#patient-auth-status", container);
      if (status) status.textContent = message;
    };
    const setBusy = (form, busy) => {
      $$("button", form).forEach((btn) => { btn.disabled = busy; });
    };

    // Google sign-in / sign-up (Firebase verifies the Google account's email).
    $("#btn-patient-google", container)?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      setPatientStatus("Opening Google sign-in...");
      try {
        const result = await window.CareWellApi.signInWithGoogle();
        if (result && result.redirecting) return;
        finishPatientSignIn(result.patient);
      } catch (error) {
        setPatientStatus(error.message);
        showToast(error.message);
      } finally {
        btn.disabled = false;
      }
    });

    // Email + password login. Patient access is granted only after the server verifies the Firebase token.
    $("#form-auth-patient-login", container)?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const email = $("#in-pat-email", container)?.value.trim().toLowerCase() || "";
      const password = $("#in-pat-pwd", container)?.value || "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("Enter a valid email address.");
      const pending = readJson(PENDING_PROFILE_KEY, null);
      const profile = pending && pending.email === email ? pending : null;
      setBusy(form, true);
      setPatientStatus("Signing you in...");
      try {
        const result = await window.CareWellApi.signInWithPassword(email, password, profile);
        if (profile) localStorage.removeItem(PENDING_PROFILE_KEY);
        finishPatientSignIn(result.patient);
      } catch (error) {
        setPatientStatus(error.message);
        showToast(error.message);
      } finally {
        setBusy(form, false);
      }
    });

    $("#btn-patient-forgot", container)?.addEventListener("click", async () => {
      const email = $("#in-pat-email", container)?.value.trim().toLowerCase() || "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("Enter your email address first, then tap Forgot password.");
      try {
        await window.CareWellApi.sendPasswordReset(email);
        setPatientStatus("If an account exists for this email, a password reset link is on its way.");
      } catch (error) {
        setPatientStatus(error.message);
        showToast(error.message);
      }
    });

    // Patient Sign Up: the patient sets their own password; the email must be verified before first login.
    $("#form-auth-patient-signup", container)?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const name = $("#up-pat-name", container)?.value.trim() || "";
      const email = $("#up-pat-email", container)?.value.trim().toLowerCase() || "";
      const phone = ($("#up-pat-phone", container)?.value || "").replace(/\D/g, "");
      const age = parseInt($("#up-pat-age", container)?.value || "", 10);
      const gender = $("#up-pat-gender", container)?.value || "";
      const pwd = $("#up-pat-pwd", container)?.value || "";
      const pwd2 = $("#up-pat-pwd2", container)?.value || "";

      if (name.length < 2) return showToast("Please enter your full name.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("Enter a valid email address.");
      if (!/^\d{10}$/.test(phone)) return showToast("Please enter a valid 10-digit mobile number.");
      if (pwd.length < 8) return showToast("Password must be at least 8 characters.");
      if (pwd !== pwd2) return showToast("Passwords do not match.");

      setBusy(form, true);
      setPatientStatus("Creating your account...");
      try {
        await window.CareWellApi.signUpWithPassword(name, email, pwd);
        writeJson(PENDING_PROFILE_KEY, { email, name, phone, age: Number.isFinite(age) ? age : undefined, gender });
        currentAuthTab = "login";
        reRenderContainer(container);
        const emailInput = $("#in-pat-email", container);
        if (emailInput) emailInput.value = email;
        const message = `Account created. We've sent a verification link to ${email}. Verify your email, then log in.`;
        const status = $("#patient-auth-status", container);
        if (status) status.textContent = message;
        showToast(message);
      } catch (error) {
        setPatientStatus(error.message);
        showToast(error.message);
        setBusy(form, false);
      }
    });

    // 3. Doctor Login Submit
    $("#form-auth-doc-login", container)?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = $("#in-doc-select", container)?.value.trim();
      const password = $("#in-doc-pin", container)?.value;
      try {
        const result = await window.CareWellApi.loginDoctor(username, password);
        localStorage.setItem("carewell_doctor_auth_id", result.doctor.id);
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        window.location.href = "/doctor";
      } catch (error) { showToast(error.message); }
    });

    // 4. Patient OTP Sign Up
    $("#btn-send-signup-otp", container)?.addEventListener("click", async () => {
      const email = ($("#up-otp-email", container)?.value || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("Enter a valid email address first.");
      try {
        const result = await window.CareWellApi.sendEmailOtp(email);
        setPatientStatus(result.message || "Verification code sent to your email.");
        showToast(result.message || "Verification code sent to your email.");
      } catch (error) {
        setPatientStatus(error.message);
        showToast(error.message);
      }
    });

    $("#form-auth-patient-otp-signup", container)?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const name = $("#up-otp-name", container)?.value.trim() || "";
      const email = ($("#up-otp-email", container)?.value || "").trim().toLowerCase();
      const phone = ($("#up-otp-phone", container)?.value || "").replace(/\D/g, "");
      const age = parseInt($("#up-otp-age", container)?.value || "", 10);
      const gender = $("#up-otp-gender", container)?.value || "";
      const otp = ($("#up-otp-code", container)?.value || "").trim();

      if (name.length < 2) return showToast("Please enter your full name.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("Enter a valid email address.");
      if (!/^\d{10}$/.test(phone)) return showToast("Please enter a valid 10-digit mobile number.");
      if (!/^\d{6}$/.test(otp)) return showToast("Enter the 6-digit OTP verification code.");

      setBusy(form, true);
      setPatientStatus("Creating and verifying your account...");
      try {
        const result = await window.CareWellApi.verifyEmailOtp(email, otp, name, {
          phone,
          age: Number.isFinite(age) ? age : 30,
          gender
        });
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        finishPatientSignIn(result.patient);
      } catch (error) {
        setPatientStatus(error.message);
        showToast(error.message);
      } finally {
        setBusy(form, false);
      }
    });

    // 5. Staff Sign Up (Doctor / Receptionist / Admin)
    $("#up-doc-profile", container)?.addEventListener("change", (e) => {
      const box = $("#up-doc-new-fields", container);
      if (box) box.classList.toggle("hidden", e.target.value !== "__new__");
    });

    $("#form-auth-staff-signup", container)?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const role = form.dataset.signupRole || "doctor";
      const name = $("#up-staff-name", container)?.value.trim() || "";
      const username = ($("#up-staff-username", container)?.value || "").trim().toLowerCase();
      const password = $("#up-staff-pwd", container)?.value || "";
      const password2 = $("#up-staff-pwd2", container)?.value || "";
      const inviteCode = ($("#up-staff-invite", container)?.value || "").trim();

      if (name.length < 2) return showToast("Please enter full name.");
      if (!/^[a-z0-9._@-]{3,80}$/.test(username)) return showToast("Username must be 3-80 characters (a-z, 0-9, . _ @ -).");
      if (password.length < 8) return showToast("Password must be at least 8 characters.");
      if (password !== password2) return showToast("Passwords do not match.");

      const payload = { role, name, username, password, inviteCode };
      if (role === "doctor") {
        payload.doctorId = $("#up-doc-profile", container)?.value || "__new__";
        if (payload.doctorId === "__new__") {
          payload.specialty = $("#up-doc-specialty", container)?.value || "General Physician";
          payload.fees = Number($("#up-doc-fee", container)?.value || 500);
          payload.qualifications = $("#up-doc-degrees", container)?.value.trim() || "MBBS, MD";
        }
      }

      setBusy(form, true);
      try {
        const result = await window.CareWellApi.signupStaff(payload);
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        if (role === "doctor" && result.doctor) {
          localStorage.setItem("carewell_doctor_auth_id", result.doctor.id);
          window.location.href = "/doctor";
        } else if (role === "receptionist" && result.receptionist) {
          localStorage.setItem("carewell_receptionist_auth", "true");
          localStorage.setItem("carewell_staff_name", result.receptionist.name);
          window.location.href = "/receptionist";
        } else if (role === "admin") {
          localStorage.setItem("carewell_admin_auth", "true");
          window.location.href = "/admin";
        }
      } catch (error) {
        showToast(error.message || "Could not create staff account.");
      } finally {
        setBusy(form, false);
      }
    });

    // 6. Admin Login Submit
    $("#form-auth-admin-login", container)?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = $("#in-admin-user", container)?.value.trim();
      const password = $("#in-admin-pwd", container)?.value;
      try {
        await window.CareWellApi.loginAdmin(username, password);
        localStorage.setItem("carewell_admin_auth", "true");
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        window.location.href = "/admin";
      } catch (error) { showToast(error.message); }
    });

    // Staff accounts can only be provisioned in the authenticated admin portal.

    // 7. Receptionist Login
    $("#form-auth-rec-login", container)?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const user = ($("#in-rec-user", container)?.value || "").trim();
      const pin = ($("#in-rec-pin", container)?.value || "").trim();
      try {
        const result = await window.CareWellApi.loginReceptionist(user, pin);
        localStorage.setItem("carewell_receptionist_auth", "true");
        localStorage.setItem("carewell_staff_name", result.receptionist.name);
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        window.location.href = "/receptionist";
      } catch (error) { showToast(error.message); }
    });
  }

  function reRenderContainer(container) {
    container.innerHTML = getAuthFormHtml(currentAuthRole, currentAuthTab);
    bindAuthFormEvents(container);
    refreshIcons();
  }

  // Public Interface
  window.CareWellAuth = {
    openModal(role = "patient", tab = "login") {
      currentAuthRole = role;
      currentAuthTab = tab;

      let modalBox = $("#carewell-auth-modal-root");
      if (!modalBox) {
        modalBox = document.createElement("div");
        modalBox.id = "carewell-auth-modal-root";
        modalBox.className = "fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in";
        document.body.appendChild(modalBox);
      }

      modalBox.innerHTML = `
        <div class="relative w-full max-w-lg">
          <div id="auth-modal-content-slot">
            ${getAuthFormHtml(currentAuthRole, currentAuthTab)}
          </div>
        </div>
      `;

      modalBox.classList.remove("hidden");
      const slot = $("#auth-modal-content-slot", modalBox);
      bindAuthFormEvents(slot);
      refreshIcons();
      ensureAuthRuntimeConfig().then(() => {
        if ($("#carewell-auth-modal-root") && slot && !slot.querySelector("input:focus")) {
          reRenderContainer(slot);
        }
      });
    },

    closeModal() {
      const modalBox = $("#carewell-auth-modal-root");
      if (modalBox) modalBox.remove();
    },

    mountPageAuth(containerSelector, initialRole = "patient", initialTab = "login") {
      const container = $(containerSelector);
      if (!container) return;
      currentAuthRole = initialRole;
      currentAuthTab = initialTab;
      container.innerHTML = getAuthFormHtml(currentAuthRole, currentAuthTab);
      bindAuthFormEvents(container);
      refreshIcons();
      ensureAuthRuntimeConfig().then(() => {
        if (!container.querySelector("input:focus")) {
          reRenderContainer(container);
        }
      });
      window.CareWellApi?.completeGoogleRedirect?.()
        .then((result) => { if (result && result.patient) finishPatientSignIn(result.patient); })
        .catch((error) => showToast(error.message));
    },

    renderHeaderAuth() {
      const authSlot = $("#navbar-auth-slot");
      if (!authSlot) return;

      const user = AuthState.getActiveUser();

      if (!user) {
        // Not logged in: Show single clean high-end "Portals" button with pure CSS icon
        authSlot.innerHTML = `
          <button type="button" onclick="window.CareWellAuth.openModal('patient', 'login')" class="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 transition shadow-2xs" title="Portals Login (Patient, Doctor, Admin)">
            <span class="icon icon-user text-slate-600"></span>
            <span class="hidden sm:inline">Portals</span>
          </button>
        `;
      } else {
        // Logged in: Show active user role pill + Portal link + Logout
        let portalUrl = "patient.html";
        let iconClass = "icon-user";
        let roleBadge = "Patient";

        if (user.role === "doctor") {
          portalUrl = "doctor.html";
          iconClass = "icon-stethoscope";
          roleBadge = "Doctor";
        } else if (user.role === "receptionist") {
          portalUrl = "receptionist.html";
          iconClass = "icon-calendar";
          roleBadge = "Reception";
        } else if (user.role === "admin") {
          portalUrl = "admin.html";
          iconClass = "icon-shield";
          roleBadge = "Admin";
        }

        authSlot.innerHTML = `
          <div class="flex items-center gap-1 shrink-0 whitespace-nowrap">
            <a href="${portalUrl}" class="inline-flex items-center gap-1.5 h-10 px-3 rounded-full border border-sky-200 bg-mint text-tealbrand text-xs font-bold hover:bg-sky-100 transition shadow-2xs whitespace-nowrap" title="Open Your ${roleBadge} Workspace">
              <span class="icon ${iconClass} text-tealbrand"></span>
              <span class="hidden sm:inline">${escapeHtml(user.name.split(" ")[0])} (${roleBadge})</span>
            </a>
            <button type="button" onclick="window.CareWellAuth.logout()" class="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-xs font-medium text-slate-500 hover:text-amber-700 hover:bg-amber-50 transition shrink-0" title="Logout" aria-label="Logout">
              <span class="icon icon-close text-slate-500"></span>
            </button>
          </div>
        `;
      }
      refreshIcons();
    },

    logout() {
      AuthState.logout();
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    window.CareWellAuth.renderHeaderAuth();
  });
})();
