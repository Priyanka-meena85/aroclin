/**
 * CareWell Clinic - Production Frontend API Client (api.js)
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
          throw new Error("Firebase patient sign-in is not configured.");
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
    async verifyEmailOtp(email, otp, name) {
      const data = await request("/api/auth/email-otp/verify", { method: "POST", body: { email, otp, name } });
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
    async sendEmailOtp(email) {
      return request("/api/auth/email-otp/send", { method: "POST", body: { email } });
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
    async getHealth() {
      return request("/api/health");
    },
    async syncQueue(queueState) {
      return request("/api/queue-sync", { method: "POST", body: queueState });
    }
  };
})();
