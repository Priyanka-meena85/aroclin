/**
 * CareWell Clinic - Receptionist Front Desk Engine (receptionist.js)
 */
(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
  }

  function showToast(msg) {
    const toast = $("#toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove("hidden");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.add("hidden"), 3000);
  }

  let isRecLoggedIn = localStorage.getItem("carewell_receptionist_auth") === "true";
  let currentFilter = "all";

  function initReceptionist() {
    bindAuth();
    if (isRecLoggedIn) showWorkspace();
    else showLogin();
  }

  function bindAuth() {
    $("#form-rec-login")?.addEventListener("submit", (e) => {
      e.preventDefault();
      if (window.CareWellSecurity && window.CareWellSecurity.isRateLimited("rec-login")) {
        showToast("Security Lockout: Too many failed PIN attempts. Wait 15 min.");
        return;
      }
      const user = ($("#rec-username")?.value || "").trim();
      const pin = ($("#rec-pin")?.value || "").trim();
      if (user !== "reception@carewell" || pin !== "1234") {
        if (window.CareWellSecurity) window.CareWellSecurity.recordFailedAttempt("rec-login");
        showToast("Invalid Receptionist credentials! Demo: reception@carewell / 1234");
        return;
      }
      if (window.CareWellSecurity) window.CareWellSecurity.resetRateLimit("rec-login");
      isRecLoggedIn = true;
      localStorage.removeItem("carewell_admin_auth");
      localStorage.removeItem("carewell_doctor_auth_id");
      localStorage.removeItem("carewell_patient_auth");
      localStorage.setItem("carewell_receptionist_auth", "true");
      localStorage.setItem("carewell_session_exp", String(Date.now() + 8 * 3600 * 1000));
      showWorkspace();
      showToast("Welcome to CareWell Front Desk!");
    });

    $("#btn-quick-rec-login")?.addEventListener("click", () => {
      isRecLoggedIn = true;
      localStorage.removeItem("carewell_admin_auth");
      localStorage.removeItem("carewell_doctor_auth_id");
      localStorage.removeItem("carewell_patient_auth");
      localStorage.setItem("carewell_receptionist_auth", "true");
      localStorage.setItem("carewell_session_exp", String(Date.now() + 8 * 3600 * 1000));
      showWorkspace();
      showToast("Logged in as Front Desk Receptionist!");
    });

    $("#btn-rec-logout")?.addEventListener("click", () => {
      isRecLoggedIn = false;
      localStorage.removeItem("carewell_receptionist_auth");
      showLogin();
      showToast("Logged out from Receptionist Desk.");
    });

    $("#rec-search")?.addEventListener("input", renderTable);

    document.querySelectorAll("[data-rec-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentFilter = btn.dataset.recFilter || "all";
        document.querySelectorAll("[data-rec-filter]").forEach((b) => {
          const active = b.dataset.recFilter === currentFilter;
          b.className = active
            ? "px-2.5 py-1 rounded-lg bg-tealbrand text-white transition"
            : "px-2.5 py-1 rounded-lg text-slate-700 hover:bg-white transition";
        });
        renderTable();
      });
    });

    $("#btn-rec-qr-sim")?.addEventListener("click", () => {
      const appts = readJson("carewell_appointments", []);
      const nextWaiting = appts.find((a) => a.status === "confirmed" || a.status === "booked");
      if (!nextWaiting) {
        showToast("All waiting patients are already checked in!");
        return;
      }
      nextWaiting.status = "checked-in";
      nextWaiting.checkedInAt = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
      writeJson("carewell_appointments", appts);
      renderWorkspaceData();
      showToast(`QR Kiosk Check-in: ${nextWaiting.patientName} (#${nextWaiting.tokenNo || nextWaiting.bookingId}) verified!`);
    });

    $("#btn-rec-walkin")?.addEventListener("click", openWalkinModal);

    $("#btn-rec-emergency")?.addEventListener("click", () => {
      const name = window.prompt("Priority Patient Name (Emergency / Senior Citizen / Pregnant):");
      if (!name || name.trim().length < 2) return;
      const category = window.prompt("Priority Type (Emergency / Senior Citizen / Pregnant):", "Emergency") || "Emergency";
      const appts = readJson("carewell_appointments", []);
      const today = new Date().toISOString().split("T")[0];
      const bookingId = `CW-EMG-${String(100 + (Date.now() % 899))}`;
      appts.unshift({
        id: `cw-emg-${Date.now()}`,
        bookingId,
        tokenNo: "P1",
        token: bookingId,
        patientName: name.trim(),
        phone: "9876543210",
        doctorId: "ananya-rao",
        date: today,
        slot: "IMMEDIATE",
        visitType: category.trim(),
        isPriority: true,
        priorityLabel: category.trim().toUpperCase(),
        paymentMode: "Pay at Clinic",
        status: "checked-in",
        createdAt: new Date().toISOString()
      });
      writeJson("carewell_appointments", appts);
      renderWorkspaceData();
      showToast(`RED Priority Token (${category}) issued for ${name.trim()} — moved to top of queue!`);
    });

    $("#btn-rec-next-queue")?.addEventListener("click", () => {
      const qs = readJson("carewell_queue_state", { doctorId: "ananya-rao", current: 8, yourToken: 12, avgMinsPerPatient: 7.5 });
      qs.current += 1;
      writeJson("carewell_queue_state", qs);
      if ("speechSynthesis" in window) {
        try {
          const preferredHindi = localStorage.getItem("carewell_lang_v2") === "hi";
          const announcement = preferredHindi
            ? `Token number ${qs.current}. Doctor ke room mein aaiye.`
            : `Token number ${qs.current}. Please proceed to the doctor's room.`;
          const u = new SpeechSynthesisUtterance(announcement);
          u.lang = preferredHindi ? "hi-IN" : "en-IN";
          window.speechSynthesis.speak(u);
        } catch (e) {}
      }
      showToast(`Live queue advanced to token #${qs.current}.`);
      renderWorkspaceData();
    });
  }

  function showLogin() {
    $("#rec-login-view")?.classList.remove("hidden");
    $("#rec-workspace-view")?.classList.add("hidden");
    $("#btn-rec-logout")?.classList.add("hidden");
  }

  function showWorkspace() {
    $("#rec-login-view")?.classList.add("hidden");
    $("#rec-workspace-view")?.classList.remove("hidden");
    $("#btn-rec-logout")?.classList.remove("hidden");
    renderWorkspaceData();
  }

  function renderWorkspaceData() {
    const qs = readJson("carewell_queue_state", { current: 8, avgMinsPerPatient: 7.5 });
    const appts = readJson("carewell_appointments", []);
    const waiting = appts.filter((a) => a.status === "confirmed" || a.status === "booked").length;
    const checkedIn = appts.filter((a) => a.status === "checked-in").length;
    const done = appts.filter((a) => a.status === "done").length;
    const noshow = appts.filter((a) => a.status === "noshow").length;
    const avgWait = Math.max(5, Math.round((waiting + checkedIn) * (qs.avgMinsPerPatient || 7.5)));

    if ($("#rec-kpi-token")) $("#rec-kpi-token").textContent = `Token ${qs.current}`;
    if ($("#rec-kpi-waiting")) $("#rec-kpi-waiting").textContent = String(waiting);
    if ($("#rec-kpi-checkedin")) $("#rec-kpi-checkedin").textContent = String(checkedIn);
    if ($("#rec-kpi-wait")) $("#rec-kpi-wait").textContent = `~${avgWait} min`;
    if ($("#rec-kpi-done")) $("#rec-kpi-done").textContent = `Done / No-Show: ${done} / ${noshow}`;

    // OPD Capacity Meter (Max 20 lounge capacity)
    const activeLounge = waiting + checkedIn;
    const capPct = Math.min(100, Math.max(10, Math.round((activeLounge / 20) * 100)));
    const capBar = $("#rec-capacity-bar");
    const capLabel = $("#rec-capacity-label");
    if (capBar) {
      capBar.style.width = `${capPct}%`;
      capBar.className = `h-full rounded-full transition-all duration-700 ${capPct >= 80 ? "bg-amber-600" : "bg-tealbrand"}`;
    }
    if (capLabel) {
      capLabel.textContent = `${capPct}% Full (${activeLounge}/20)`;
    }

    // Recent Arrival Timeline
    const timeline = $("#rec-arrival-timeline");
    if (timeline) {
      const recent = appts.filter((a) => a.status === "checked-in" || a.status === "done").slice(0, 3);
      timeline.innerHTML = recent.length
        ? recent.map((a) => `
            <div class="p-2.5 rounded-xl bg-mint/70 border border-sky-100 flex items-center gap-2.5">
              <span class="w-2.5 h-2.5 rounded-full shrink-0 ${a.status === "checked-in" ? "bg-amber-500" : "bg-tealbrand"}"></span>
              <div class="min-w-0">
                <p class="font-semibold text-slate-900 truncate">${escapeHtml(a.patientName)}</p>
                <p class="text-[10px] text-slate-500 font-mono">#${escapeHtml(a.tokenNo || "—")} &middot; ${escapeHtml(a.checkedInAt || a.slot || "Arrived")}</p>
              </div>
            </div>
          `).join("")
        : `<div class="col-span-3 text-[11px] text-slate-400 py-2">No patients checked in yet today.</div>`;
    }

    renderTable();
  }

  function renderTable() {
    const wrap = $("#rec-table-wrap");
    if (!wrap) return;
    const query = ($("#rec-search")?.value || "").trim().toLowerCase();
    const appts = readJson("carewell_appointments", []).filter((a) => {
      if (currentFilter === "waiting" && a.status !== "confirmed" && a.status !== "booked") return false;
      if (currentFilter === "checked-in" && a.status !== "checked-in") return false;
      if (currentFilter === "done" && a.status !== "done") return false;
      if (!query) return true;
      return `${a.patientName} ${a.phone} ${a.bookingId} ${a.tokenNo}`.toLowerCase().includes(query);
    }).sort((a, b) => (b.isPriority ? 1 : 0) - (a.isPriority ? 1 : 0));

    if (!appts.length) {
      wrap.innerHTML = `<p class="text-xs text-slate-500 py-8 text-center">No matching appointments found in this view.</p>`;
      return;
    }

    wrap.innerHTML = appts.map((a, idx) => {
      const doc = (CareWellData?.doctors || []).find((d) => d.id === a.doctorId);
      const statusBadge =
        a.status === "checked-in" ? "bg-tealbrand text-white" :
        a.status === "confirmed" || a.status === "booked" ? "bg-mint text-tealbrand border border-sky-200" :
        a.status === "done" ? "bg-slate-200 text-slate-800" :
        "bg-amber-100 text-amber-800 border border-amber-200";
      return `
        <div class="crm-card-enter crm-card-3d p-4 rounded-2xl border ${a.isPriority ? "border-amber-400 bg-amber-50/40" : "border-sky-100 bg-white"} flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs" style="animation-delay: ${Math.min(idx, 10) * 50}ms">
          <div class="flex items-start sm:items-center gap-3.5 min-w-0">
            <div class="shrink-0 w-14 h-14 rounded-2xl ${a.isPriority ? "bg-amber-600 text-white" : "bg-mint border border-sky-200 text-tealbrand"} flex flex-col items-center justify-center font-mono">
              <span class="text-[9px] uppercase opacity-80">Token</span>
              <span class="text-base font-bold leading-tight">#${escapeHtml(a.tokenNo || "—")}</span>
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-bold text-sm text-slate-900 truncate">${escapeHtml(a.patientName)}</h3>
                ${a.isPriority ? `<span class="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[9px] font-bold uppercase tracking-wider">${escapeHtml(a.priorityLabel || "PRIORITY")}</span>` : ""}
                <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusBadge}">${escapeHtml(a.status || "confirmed")}</span>
              </div>
              <p class="text-[11px] text-slate-500 mt-0.5 font-mono">+91 ${escapeHtml(a.phone)} &middot; ${escapeHtml(a.bookingId || a.token)} &middot; ${escapeHtml(doc ? doc.name : a.doctorId)} (${escapeHtml(a.slot)})</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2.5 lg:justify-end">
            <div class="flex items-center gap-1.5 bg-slate-50 border border-sky-100 rounded-xl px-2.5 py-1.5">
              <span class="text-[10px] font-semibold text-slate-500 uppercase">Vitals:</span>
              <input type="text" data-inline-vitals="${escapeHtml(a.id)}" value="${escapeHtml(a.triageVitals || "")}" placeholder="120/80 · 98.6°F" class="w-32 bg-transparent text-[11px] font-mono text-slate-800 outline-none focus:text-tealbrand">
            </div>
            <button type="button" onclick="window.CareWellReception.checkIn('${escapeHtml(a.id)}')" class="px-3 py-1.5 rounded-xl bg-tealbrand text-white text-[11px] font-semibold hover:bg-[#083D54] transition shadow-xs">Check-in</button>
            <button type="button" onclick="window.CareWellReception.shareQueueLink('${escapeHtml(a.id)}')" class="px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold hover:bg-amber-100 transition">Share Queue</button>
            <button type="button" onclick="window.CareWellReception.openReceipt('${escapeHtml(a.id)}')" class="px-3 py-1.5 rounded-xl border border-sky-200 bg-mint text-tealbrand text-[11px] font-semibold hover:bg-sky-100 transition">Token Slip</button>
            <button type="button" onclick="window.CareWellReception.markNoShow('${escapeHtml(a.id)}')" class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium hover:bg-amber-100 transition">No-Show</button>
          </div>
        </div>
      `;
    }).join("");

    wrap.querySelectorAll("[data-inline-vitals]").forEach((inp) => {
      inp.addEventListener("blur", () => {
        const id = inp.dataset.inlineVitals;
        const val = inp.value.trim();
        const all = readJson("carewell_appointments", []);
        const row = all.find((x) => x.id === id);
        if (row && row.triageVitals !== val) {
          row.triageVitals = val;
          writeJson("carewell_appointments", all);
          showToast(`Saved triage vitals for ${row.patientName}`);
        }
      });
    });
  }

  function openWalkinModal() {
    const doctors = CareWellData?.doctors || [];
    const container = $("#rec-modal-container");
    if (!container) return;
    container.innerHTML = `
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
        <div class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-md p-6">
          <div class="flex items-center justify-between border-b border-sky-100 pb-3">
            <h3 class="font-display text-lg font-bold text-slate-900">Issue Walk-in Token</h3>
            <button type="button" onclick="document.querySelector('#rec-modal-container').innerHTML=''" class="text-slate-400 hover:text-slate-700">✕</button>
          </div>
          <form id="form-rec-walkin" class="mt-4 space-y-3 text-xs">
            <div>
              <label for="rec-wi-name" class="font-semibold text-slate-700 block mb-1">Patient Name</label>
              <input id="rec-wi-name" type="text" required placeholder="e.g. Rohan Deshmukh" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none">
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label for="rec-wi-phone" class="font-semibold text-slate-700 block mb-1">Mobile (10 Digits)</label>
                <input id="rec-wi-phone" type="tel" maxlength="10" required placeholder="98XXXXXXXX" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none font-mono">
              </div>
              <div>
                <label for="rec-wi-vitals" class="font-semibold text-slate-700 block mb-1">Triage BP / Temp</label>
                <input id="rec-wi-vitals" type="text" placeholder="120/80 · 98.6°F" value="120/80 · 98.6°F" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none font-mono">
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label for="rec-wi-age" class="font-semibold text-slate-700 block mb-1">Age (yrs)</label>
                <input id="rec-wi-age" type="number" min="1" max="115" placeholder="32" value="32" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none font-mono">
              </div>
              <div>
                <label for="rec-wi-weight" class="font-semibold text-slate-700 block mb-1">Weight (kg)</label>
                <input id="rec-wi-weight" type="number" min="2" max="250" placeholder="65" value="65" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none font-mono">
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label for="rec-wi-doc" class="font-semibold text-slate-700 block mb-1">Doctor</label>
                <select id="rec-wi-doc" class="h-10 w-full px-3 rounded-xl border border-sky-200 bg-white outline-none">
                  ${doctors.map((d) => `<option value="${d.id}">${escapeHtml(d.name)} (₹${d.fee})</option>`).join("")}
                </select>
              </div>
              <div>
                <label for="rec-wi-paymode" class="font-semibold text-slate-700 block mb-1">Billing Mode</label>
                <select id="rec-wi-paymode" class="h-10 w-full px-3 rounded-xl border border-sky-200 bg-white outline-none">
                  <option value="UPI">UPI (QR / GPay)</option>
                  <option value="Cash">Cash</option>
                  <option value="Card">Card (POS)</option>
                  <option value="Pay at Clinic">Pay Later at Desk</option>
                </select>
              </div>
            </div>
            <div id="rec-wi-followup-badge" class="hidden rounded-xl border border-sky-200 bg-mint p-2.5 text-[11px] text-tealbrand font-semibold"></div>
            <div id="rec-wi-dup-warn" class="hidden rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900 font-medium"></div>
            <button type="submit" id="rec-wi-submit" class="w-full h-11 rounded-xl bg-tealbrand text-white font-semibold hover:bg-[#083D54]">Generate Token &amp; Check-in</button>
          </form>
        </div>
      </div>`;

    let dupConfirmed = false;
    let isFreeFollowUp = false;
    const checkDupPhone = () => {
      const phone = ($("#rec-wi-phone")?.value || "").replace(/\D/g, "").slice(0, 10);
      const warnEl = $("#rec-wi-dup-warn");
      const fuEl = $("#rec-wi-followup-badge");
      if (!warnEl) return null;
      if (phone.length !== 10) {
        warnEl.classList.add("hidden");
        fuEl?.classList.add("hidden");
        dupConfirmed = false;
        isFreeFollowUp = false;
        return null;
      }
      const today = new Date().toISOString().split("T")[0];
      const todayMs = new Date(today).getTime();
      const allAppts = readJson("carewell_appointments", []);
      const existing = allAppts.find(
        (a) => String(a.phone || "").replace(/\D/g, "").slice(-10) === phone && a.date === today && a.status !== "cancelled"
      );
      const recentVisit = allAppts.find((a) => {
        if (String(a.phone || "").replace(/\D/g, "").slice(-10) !== phone || a.status === "cancelled" || !a.date || a.date === today) return false;
        const diffDays = (todayMs - new Date(a.date).getTime()) / 86400000;
        return diffDays >= 1 && diffDays <= 7;
      });
      if (fuEl) {
        if (recentVisit) {
          isFreeFollowUp = true;
          fuEl.textContent = `✓ 7-Day Free Follow-Up Eligible (Last visit: ${recentVisit.date}) — Consultation Fee: ₹0`;
          fuEl.classList.remove("hidden");
        } else {
          isFreeFollowUp = false;
          fuEl.classList.add("hidden");
        }
      }
      if (existing) {
        warnEl.innerHTML = `⚠️ <strong>Duplicate Alert:</strong> ${escapeHtml(existing.patientName)} (+91 ${phone}) already has Token #${escapeHtml(existing.tokenNo || "—")} today (${escapeHtml(existing.status || "confirmed")}). Click submit again to confirm duplicate.`;
        warnEl.classList.remove("hidden");
      } else {
        warnEl.classList.add("hidden");
        dupConfirmed = false;
      }
      return existing;
    };

    $("#rec-wi-phone")?.addEventListener("input", () => {
      dupConfirmed = false;
      checkDupPhone();
    });

    $("#form-rec-walkin")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = ($("#rec-wi-name")?.value || "").trim();
      const phone = ($("#rec-wi-phone")?.value || "").replace(/\D/g, "").slice(0, 10);
      const vitals = ($("#rec-wi-vitals")?.value || "").trim();
      const age = ($("#rec-wi-age")?.value || "").trim();
      const weight = ($("#rec-wi-weight")?.value || "").trim();
      const doctorId = $("#rec-wi-doc")?.value || "ananya-rao";
      const paymentMode = isFreeFollowUp ? "Free Follow-Up (₹0)" : ($("#rec-wi-paymode")?.value || "UPI");
      if (name.length < 2 || phone.length !== 10) {
        showToast("Enter valid patient name and 10-digit mobile.");
        return;
      }
      const existingDup = checkDupPhone();
      if (existingDup && !dupConfirmed) {
        dupConfirmed = true;
        showToast(`Duplicate phone detected for ${existingDup.patientName} (Token #${existingDup.tokenNo}). Click again to proceed.`);
        return;
      }
      const today = new Date().toISOString().split("T")[0];
      const appts = readJson("carewell_appointments", []);
      const used = appts.filter((a) => a.doctorId === doctorId && a.date === today && a.status !== "cancelled").map((a) => Number(a.tokenNo) || 0);
      const tokenNo = Math.max(8, ...used, 0) + 1;
      const bookingId = `CW-${String(2000 + (Date.now() % 7000)).padStart(4, "0")}`;
      appts.push({
        id: `cw-wi-${Date.now()}`,
        bookingId,
        tokenNo,
        token: bookingId,
        patientName: name,
        phone,
        age: age ? Number(age) : 32,
        weight: weight ? Number(weight) : 65,
        doctorId,
        date: today,
        slot: "Walk-in",
        visitType: isFreeFollowUp ? "Follow-up (₹0)" : "Walk-in",
        isFreeFollowUp,
        triageVitals: weight ? `${vitals} · ${weight}kg` : vitals,
        checkedInAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
        paymentMode,
        status: "checked-in",
        createdAt: new Date().toISOString()
      });
      writeJson("carewell_appointments", appts);
      container.innerHTML = "";
      renderWorkspaceData();
      showToast(`Walk-in Token #${tokenNo} (${bookingId}) checked in via ${paymentMode}!`);
    });
  }

  window.CareWellReception = {
    checkIn(id) {
      const vitals = window.prompt("Record Triage Vitals (BP · Temp):", "120/80 mmHg · 98.6 °F");
      const appts = readJson("carewell_appointments", []);
      const row = appts.find((a) => a.id === id);
      if (row) {
        row.status = "checked-in";
        if (vitals) row.triageVitals = vitals.trim();
        writeJson("carewell_appointments", appts);
        renderWorkspaceData();
        showToast(`${row.patientName} checked in!`);
      }
    },
    markNoShow(id) {
      const appts = readJson("carewell_appointments", []);
      const row = appts.find((a) => a.id === id);
      if (row) {
        row.status = "noshow";
        writeJson("carewell_appointments", appts);
        renderWorkspaceData();
        showToast(`${row.patientName} marked No-Show.`);
      }
    },
    shareQueueLink(id) {
      const appts = readJson("carewell_appointments", []);
      const row = appts.find((a) => a.id === id);
      if (!row) return;
      const queueUrl = `${window.location.origin}/#queue`;
      const preferredHindi = localStorage.getItem("carewell_lang_v2") === "hi";
      const msg = preferredHindi
        ? `Namaste ${row.patientName}, aapka CareWell token #${row.tokenNo || "—"} active hai. Live queue yahan dekhein: ${queueUrl}`
        : `Hello ${row.patientName}, your CareWell token #${row.tokenNo || "—"} is active. Track the live queue here: ${queueUrl}`;
      const outbox = readJson("carewell_outbox", []);
      outbox.unshift({
        id: `out-q-${Date.now()}`,
        phone: row.phone,
        patient: row.patientName,
        kind: "Live Queue Link",
        text: msg,
        status: "Delivered",
        createdAt: new Date().toISOString()
      });
      writeJson("carewell_outbox", outbox);
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(msg).catch(() => {});
      }
      showToast(`Live Queue WhatsApp link queued & copied for ${row.patientName}!`);
    },
    openReceipt(id) {
      const appts = readJson("carewell_appointments", []);
      const row = appts.find((a) => a.id === id);
      if (!row) return;
      const doc = (CareWellData?.doctors || []).find((d) => d.id === row.doctorId);
      const isFree = Boolean(row.isFreeFollowUp) || String(row.paymentMode || "").includes("Free Follow-Up");
      const baseFee = isFree ? 0 : (doc ? doc.fee : 500);
      const gstAmount = Math.round(baseFee * 0.05);
      const totalWithGst = baseFee + gstAmount;
      const currentMode = row.paymentMode || "UPI";
      const container = $("#rec-modal-container");
      if (!container) return;
      container.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div id="printable-rx" class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-md p-6">
            <div class="border-b-2 border-tealbrand pb-3 flex justify-between items-start">
              <div>
                <h3 class="font-display text-xl font-bold text-tealbrand">CareWell Clinic · Tax Receipt</h3>
                <p class="text-[11px] text-slate-500">214, MG Road, Camp, Pune 411001</p>
                <p class="text-[10px] font-mono text-slate-500 mt-0.5">GSTIN: 27AABCC1234D1Z5 · SAC 9993</p>
              </div>
              <span class="font-mono text-xs font-bold text-slate-700">${escapeHtml(row.bookingId || row.token)}</span>
            </div>
            <div class="my-4 space-y-2 text-xs">
              <div class="flex justify-between"><span class="text-slate-500">Patient:</span><strong>${escapeHtml(row.patientName)}</strong></div>
              <div class="flex justify-between"><span class="text-slate-500">Doctor:</span><strong>${escapeHtml(doc ? doc.name : row.doctorId)}</strong></div>
              <div class="flex justify-between"><span class="text-slate-500">Token / Slot:</span><strong>#${escapeHtml(row.tokenNo || "—")} · ${escapeHtml(row.slot)}</strong></div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-slate-500">Payment Mode:</span>
                <select id="rec-receipt-paymode" class="h-8 px-2.5 rounded-lg border border-sky-200 bg-mint text-tealbrand font-semibold text-xs outline-none">
                  ${["UPI", "Cash", "Card", "Pay at Clinic"].map((m) => `<option value="${m}" ${currentMode === m ? "selected" : ""}>${m}</option>`).join("")}
                </select>
              </div>
              <div class="flex justify-between pt-2 border-t border-slate-100"><span class="text-slate-500">Consultation Fee:</span><span class="font-mono">₹${baseFee}</span></div>
              <div class="flex justify-between"><span class="text-slate-500">Clinic Service GST (5%):</span><span class="font-mono">₹${gstAmount}</span></div>
              <div class="flex justify-between pt-2 border-t border-slate-200 text-sm"><span class="font-bold">Total Paid:</span><strong class="text-tealbrand font-mono">₹${totalWithGst}</strong></div>
            </div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" onclick="window.print()" class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">Print GST Receipt</button>
              <button type="button" onclick="document.querySelector('#rec-modal-container').innerHTML=''" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Close</button>
            </div>
          </div>
        </div>`;
      $("#rec-receipt-paymode")?.addEventListener("change", (ev) => {
        const list = readJson("carewell_appointments", []);
        const target = list.find((a) => a.id === id);
        if (target) {
          target.paymentMode = ev.target.value;
          writeJson("carewell_appointments", list);
          renderWorkspaceData();
          showToast(`Billing mode updated to ${ev.target.value}`);
        }
      });
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    initReceptionist();
    let idleTimer;
    const resetIdle = () => {
      clearTimeout(idleTimer);
      if (isRecLoggedIn) {
        idleTimer = setTimeout(() => {
          localStorage.removeItem("carewell_receptionist_auth");
          showToast("Front Desk auto-logged out after 5 min inactivity.");
          showLogin();
        }, 5 * 60 * 1000);
      }
    };
    ["mousemove", "keydown", "click"].forEach((ev) => document.addEventListener(ev, resetIdle));
    resetIdle();
  });
})();
