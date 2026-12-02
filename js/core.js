/**
 * aroclin - Shared Frontend Core Utilities (js/core.js)
 * Single source of truth for DOM/storage helpers, toast notifications,
 * icon refreshes, currency/date formatting, and dark-mode synchronization.
 */
(function () {
  "use strict";

  const DARK_MODE_KEY = "carewell_dark_mode";

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function clearClientSession() {
    [
      "carewell_jwt_token",
      "carewell_admin_auth",
      "carewell_receptionist_auth",
      "carewell_doctor_auth_id",
      "carewell_patient_auth",
      "carewell_active_patient_user",
      "carewell_active_patient_member",
      "carewell_session_exp",
      "carewell_staff_name",
      "carewell_patients_db",
      "carewell_patients",
      "carewell_prescriptions",
      "carewell_reports",
      "carewell_appointments",
      "carewell_visits",
      "carewell_family_members",
      "carewell_wallet_bal",
      "carewell_pharmacy_orders",
      "carewell_rx_draft",
      "carewell_queue_state",
      "carewell_outbox",
      "carewell_doctor_ratings"
    ].forEach((k) => {
      try { localStorage.removeItem(k); } catch (_) {}
    });
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function showToast(msg, durationMs = 3000) {
    let toast = document.getElementById("toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "toast";
      toast.className = "fixed left-4 right-4 top-20 z-[70] hidden rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg sm:left-auto sm:right-6 sm:w-80";
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.remove("hidden");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.add("hidden"), durationMs);
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  function formatInr(amount) {
    return `₹${Number(amount || 0).toLocaleString("en-IN")}`;
  }

  function toISODate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function normalizePhone(value) {
    let digits = String(value || "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return digits;
  }

  function isDarkMode() {
    const stored = localStorage.getItem(DARK_MODE_KEY);
    return stored === "true" || stored === "1";
  }

  function syncThemeButton(btn) {
    if (!btn) return;
    btn.textContent = document.documentElement.classList.contains("dark-mode") ? "Light" : "Dark";
  }

  function bindPortalThemeToggle(buttonId = "portal-theme-toggle") {
    if (isDarkMode()) document.documentElement.classList.add("dark-mode");
    const initBtn = () => {
      const btn = document.getElementById(buttonId);
      if (!btn || btn.dataset.themeBound === "true") return;
      btn.dataset.themeBound = "true";
      syncThemeButton(btn);
      btn.addEventListener("click", () => {
        const dark = document.documentElement.classList.toggle("dark-mode");
        localStorage.setItem(DARK_MODE_KEY, dark ? "true" : "false");
        syncThemeButton(btn);
      });
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initBtn);
    } else {
      initBtn();
    }
  }

  bindPortalThemeToggle();

  window.CareWellCore = {
    escapeHtml,
    clearClientSession,
    readJson,
    writeJson,
    showToast,
    refreshIcons,
    formatInr,
    toISODate,
    normalizePhone,
    isDarkMode,
    bindPortalThemeToggle
  };
})();
