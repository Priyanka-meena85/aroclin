/**
 * aroclin - Production Frontend API Client (api.js)
 * Connects frontend UI to /api/* endpoints with CSRF + JWT auth,
 * and gracefully falls back to localStorage if running offline.
 */
(function () {
  "use strict";

  const TOKEN_KEY = "carewell_jwt_token";
  let csrfTokenCache = "";
  let firebaseAuthPromise = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing && existing.dataset.loaded === "true") return resolve();
      const script = existing || document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => {
        script.dataset.loaded = "true";
        resolve();
      };
      script.onerror = () => reject(new Error("Firebase sign-in library could not be loaded."));
      if (!existing) document.head.appendChild(script);
    });
  }

  async function getFirebaseAuth() {
    if (!firebaseAuthPromise) {
      firebaseAuthPromise = (async () => {
        const response = await fetch("/api/public-config", { credentials: "same-origin" });
        if (!response.ok) throw new Error("Firebase patient sign-in is not configured.");
        const configResponse = await response.json();
        const config = configResponse.firebaseConfig;
        if (!config || !config.apiKey || !config.authDomain || !config.projectId || !config.appId) {
          throw new Error("Google sign-in needs FIREBASE_API_KEY and FIREBASE_APP_ID in .env or Vercel Environment Variables (from Firebase Console → Project Settings → Web App).");
        }

        const sdkVersion = "10.14.1";
        await loadScript(`https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-app-compat.js`);
        await loadScript(`https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-auth-compat.js`);
        if (!window.firebase) throw new Error("Firebase sign-in library is unavailable.");
        if (!window.firebase.apps.length) window.firebase.initializeApp(config);
        return window.firebase.auth();
      })().catch((error) => {
        firebaseAuthPromise = null;
        throw error;
      });
    }
    return firebaseAuthPromise;
  }

  const FIREBASE_AUTH_MESSAGES = {
    "auth/email-already-in-use": "An account with this email already exists. Log in instead, or use Continue with Google.",
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/invalid-login-credentials": "Incorrect email or password.",
    "auth/wrong-password": "Incorrect email or password.",
    "auth/user-not-found": "Incorrect email or password.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/weak-password": "Choose a stronger password with at least 8 characters.",
    "auth/missing-password": "Enter your password.",
    "auth/too-many-requests": "Too many attempts. Please wait a few minutes and try again.",
    "auth/popup-closed-by-user": "Google sign-in was closed before it finished.",
    "auth/cancelled-popup-request": "Google sign-in was closed before it finished.",
    "auth/account-exists-with-different-credential": "This email already uses a different sign-in method. Log in with email and password instead.",
    "auth/operation-not-allowed": "This sign-in method is not enabled for the clinic yet.",
    "auth/unauthorized-domain": "Sign-in is not allowed on this website address yet.",
    "auth/network-request-failed": "Network error. Check your connection and try again."
  };

  function friendlyAuthError(error) {
    const message = error && FIREBASE_AUTH_MESSAGES[error.code];
    if (!message) return error;
    const friendly = new Error(message);
    friendly.code = error.code;
    return friendly;
  }

  const GOOGLE_REDIRECT_FLAG = "carewell_google_redirect";
  const OTP_CHALLENGE_PREFIX = "carewell_otp_ch_";
  const otpChallengeMemory = new Map();

  function saveOtpChallengeToken(email, challengeToken) {
    const key = String(email || "").trim().toLowerCase();
    if (!key || !challengeToken) return;
    otpChallengeMemory.set(key, challengeToken);
    try { sessionStorage.setItem(OTP_CHALLENGE_PREFIX + key, challengeToken); } catch (_) {}
  }

  function loadOtpChallengeToken(email) {
    const key = String(email || "").trim().toLowerCase();
    if (!key) return "";
    let token = otpChallengeMemory.get(key) || "";
    if (!token) {
      try { token = sessionStorage.getItem(OTP_CHALLENGE_PREFIX + key) || ""; } catch (_) {}
    }
    return token;
  }

  function clearOtpChallengeToken(email) {
    const key = String(email || "").trim().toLowerCase();
    otpChallengeMemory.delete(key);
    try { sessionStorage.removeItem(OTP_CHALLENGE_PREFIX + key); } catch (_) {}
  }

  async function ensureCsrfToken() {
    if (csrfTokenCache) return csrfTokenCache;
    try {
      const res = await fetch("/api/csrf-token", { method: "GET", credentials: "same-origin" });
      if (res.ok) {
        const data = await res.json();
        csrfTokenCache = data.csrfToken || "";
      }
    } catch (e) {
      // Static/offline mode fallback
    }
    return csrfTokenCache;
  }

  async function request(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) headers["Authorization"] = `Bearer ${token}`;

    if (method !== "GET" && method !== "HEAD") {
      const csrf = await ensureCsrfToken();
      if (csrf) headers["X-CSRF-Token"] = csrf;
    }

    const res = await fetch(path, {
      method,
      headers,
      credentials: "same-origin",
      body: options.body ? JSON.stringify(options.body) : undefined
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  window.CareWellApi = {
    getToken() {
      return localStorage.getItem(TOKEN_KEY) || "";
    },
    setToken(token) {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    },
    async bookAppointment(payload) {
      return request("/api/appointments/book", { method: "POST", body: payload });
    },
    async cancelAppointment(id) {
      return request(`/api/appointments/${encodeURIComponent(id)}/cancel`, { method: "POST", body: {} });
    },
    async submitEnquiry(payload) {
      return request("/api/enquiries", { method: "POST", body: payload });
    },
    async submitFeedback(payload) {
      return request("/api/feedback", { method: "POST", body: payload });
    },
    async getPrivateFeedback() {
      return request("/api/admin/feedback");
    },
    async uploadReport(payload) {
      return request("/api/reports/upload", { method: "POST", body: payload });
    },
    async createPrescription(payload) {
      return request("/api/prescriptions/create", { method: "POST", body: payload });
    },
    async scheduleWhatsApp(payload) {
      return request("/api/automation/schedule", { method: "POST", body: payload });
    },
    async getPatientPortal(email) {
      return request(`/api/patient/${encodeURIComponent(email)}/portal`);
    },
    async downloadReportFile(reportUrl, fileName = "lab-report.pdf") {
      const token = localStorage.getItem(TOKEN_KEY);
      const response = await fetch(reportUrl, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "same-origin" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Report download failed (${response.status}).`);
      }
      const blobUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(blobUrl);
    },
    async verifyEmailOtp(email, otp, name, profile) {
      const challengeToken = loadOtpChallengeToken(email);
      const data = await request("/api/auth/email-otp/verify", {
        method: "POST",
        body: { email, otp, name, profile, ...(challengeToken ? { challengeToken } : {}) }
      });
      clearOtpChallengeToken(email);
      if (!data.customToken) {
        if (data.token) this.setToken(data.token);
        return data;
      }

      const auth = await getFirebaseAuth();
      try {
        const credential = await auth.signInWithCustomToken(data.customToken);
        const firebaseIdToken = await credential.user.getIdToken(true);
        const session = await request("/api/auth/firebase/session", {
          method: "POST",
          body: { firebaseIdToken }
        });
        if (session.token) this.setToken(session.token);
        return session;
      } catch (error) {
        await auth.signOut().catch(() => {});
        throw error;
      }
    },
    // Exchanges a signed-in Firebase user for the clinic's patient session.
    async exchangeFirebaseUser(auth, user, profile) {
      try {
        const firebaseIdToken = await user.getIdToken(true);
        const session = await request("/api/auth/firebase/session", {
          method: "POST",
          body: { firebaseIdToken, profile: profile || undefined }
        });
        if (session.token) this.setToken(session.token);
        return session;
      } catch (error) {
        await auth.signOut().catch(() => {});
        throw error;
      }
    },
    async signInWithGoogle() {
      const auth = await getFirebaseAuth();
      const provider = new window.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      try {
        const credential = await auth.signInWithPopup(provider);
        return await this.exchangeFirebaseUser(auth, credential.user);
      } catch (error) {
        if (error && (error.code === "auth/popup-blocked" || error.code === "auth/operation-not-supported-in-this-environment")) {
          sessionStorage.setItem(GOOGLE_REDIRECT_FLAG, "1");
          await auth.signInWithRedirect(provider);
          return { redirecting: true };
        }
        throw friendlyAuthError(error);
      }
    },
    // Finishes a Google sign-in that had to fall back to a full-page redirect.
    async completeGoogleRedirect() {
      if (sessionStorage.getItem(GOOGLE_REDIRECT_FLAG) !== "1") return null;
      sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG);
      const auth = await getFirebaseAuth();
      try {
        const result = await auth.getRedirectResult();
        if (!result || !result.user) return null;
        return await this.exchangeFirebaseUser(auth, result.user);
      } catch (error) {
        throw friendlyAuthError(error);
      }
    },
    async signUpWithPassword(name, email, password) {
      const auth = await getFirebaseAuth();
      try {
        const credential = await auth.createUserWithEmailAndPassword(email, password);
        if (name) await credential.user.updateProfile({ displayName: name });
        await credential.user.sendEmailVerification({ url: `${window.location.origin}/login?role=patient` });
        return { verificationSent: true };
      } catch (error) {
        throw friendlyAuthError(error);
      } finally {
        await auth.signOut().catch(() => {});
      }
    },
    async signInWithPassword(email, password, profile) {
      const auth = await getFirebaseAuth();
      let credential;
      try {
        credential = await auth.signInWithEmailAndPassword(email, password);
      } catch (error) {
        throw friendlyAuthError(error);
      }
      if (!credential.user.emailVerified) {
        await credential.user.sendEmailVerification({ url: `${window.location.origin}/login?role=patient` }).catch(() => {});
        await auth.signOut().catch(() => {});
        throw new Error("Please verify your email first. We've sent a verification link to your inbox.");
      }
      return this.exchangeFirebaseUser(auth, credential.user, profile);
    },
    async sendPasswordReset(email) {
      const auth = await getFirebaseAuth();
      try {
        await auth.sendPasswordResetEmail(email, { url: `${window.location.origin}/login?role=patient` });
      } catch (error) {
        // Do not reveal whether an account exists for this email.
        if (error && error.code !== "auth/user-not-found") throw friendlyAuthError(error);
      }
    },
    async sendEmailOtp(email) {
      const data = await request("/api/auth/email-otp/send", { method: "POST", body: { email } });
      if (data?.challengeToken) saveOtpChallengeToken(email, data.challengeToken);
      return data;
    },
    async loginReceptionist(username, password) {
      const data = await request("/api/auth/receptionist/login", { method: "POST", body: { username, password } });
      if (data.token) this.setToken(data.token);
      return data;
    },
    async getSession() {
      return request("/api/auth/session");
    },
    async logout() {
      try {
        return await request("/api/auth/logout", { method: "POST", body: {} });
      } finally {
        this.setToken("");
        if (firebaseAuthPromise) {
          const auth = await firebaseAuthPromise;
          await auth.signOut();
          firebaseAuthPromise = null;
        }
      }
    },
    async createStaffAccount(payload) {
      return request("/api/admin/staff", { method: "POST", body: payload });
    },
    async getStaffAccounts() {
      return request("/api/admin/staff");
    },
    async loginDoctor(doctorId, pin) {
      const data = await request("/api/auth/doctor/login", { method: "POST", body: { doctorId, pin } });
      if (data.token) this.setToken(data.token);
      return data;
    },
    async loginAdmin(adminId, password) {
      const data = await request("/api/auth/admin/login", { method: "POST", body: { adminId, password } });
      if (data.token) this.setToken(data.token);
      return data;
    },
    async signupStaff(payload) {
      const data = await request("/api/auth/staff/signup", { method: "POST", body: payload });
      if (data.token) this.setToken(data.token);
      return data;
    },
    async demoLogin(role) {
      const data = await request("/api/auth/demo", { method: "POST", body: { role } });
      if (data.token) this.setToken(data.token);
      return data;
    },
    async getHealth() {
      return request("/api/health");
    },
    async syncQueue(queueState) {
      return request("/api/queue-sync", { method: "POST", body: queueState });
    }
  };
})();
