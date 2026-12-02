/**
 * aroclin - Receptionist Front Desk Engine (receptionist.js)
 */
(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);

  const { escapeHtml, clearClientSession, readJson, writeJson, showToast } = window.CareWellCore;

  let isRecLoggedIn = false;
  let currentFilter = "all";

  async function hydrateReceptionQueue() {
    try {
      const [qRes, apptsData] = await Promise.all([
        fetch("/api/queue-sync", { credentials: "same-origin", cache: "no-store" }),
        window.CareWellApi?.getAppointments?.().catch(() => null)
      ]);
      if (qRes.ok) {
        const data = await qRes.json();
        if (data?.queueState) {
          const prev = readJson("carewell_queue_state", { doctorId: "ananya-rao", current: 1 });
          writeJson("carewell_queue_state", {
            ...prev,
            ...data.queueState,
            current: Number(data.queueState.currentToken ?? prev.current) || 1
          });
        }
      }
      if (Array.isArray(apptsData?.appointments)) {
        writeJson("carewell_appointments", apptsData.appointments.map((a) => ({
          ...a,
          bookingId: a.bookingId || a.id,
          phone: a.phone || a.patientPhone,
          reason: a.reason || a.problem,
          triageVitals: a.triageVitals || a.vitals?.bp || ""
        })));
      }
      if (isRecLoggedIn) renderWorkspaceData();
    } catch (_) {}
  }

  async function initReceptionist() {
    bindAuth();
    document.addEventListener("click", (ev) => {
      const uiBtn = ev.target.closest("[data-rec-ui]");
      if (uiBtn) {
        const key = uiBtn.dataset.recUi;
        if (key === "walkin") $("#btn-rec-walkin")?.click();
        else if (key === "next-queue") $("#btn-rec-next-queue")?.click();
        else if (key === "emergency") $("#btn-rec-emergency")?.click();
        return;
      }
      const actBtn = ev.target.closest("[data-rec-action]");
      if (actBtn) {
        const act = actBtn.dataset.recAction;
        const id = actBtn.dataset.id || "";
        if (act === "check-in") window.CareWellReception.checkIn(id);
        else if (act === "share-queue") window.CareWellReception.shareQueueLink(id);
        else if (act === "receipt") window.CareWellReception.openReceipt(id);
        else if (act === "noshow") window.CareWellReception.markNoShow(id);
        return;
      }
      const modal = ev.target.closest("#rec-modal-container");
      if (!modal) return;
      if (ev.target.closest("[data-close-rec-modal]")) modal.innerHTML = "";
      else if (ev.target.closest("[data-print-modal]")) window.print();
    });
    try {
      const session = await window.CareWellApi.getSession();
      isRecLoggedIn = session?.user?.role === "receptionist";
      if (isRecLoggedIn) showWorkspace(); else showLogin();
    } catch (_) { showLogin(); }
  }

  function bindAuth() {
    $("#form-rec-login")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const user = ($("#rec-username")?.value || "").trim();
      const pin = ($("#rec-pin")?.value || "").trim();
      try {
        const result = await window.CareWellApi.loginReceptionist(user, pin);
        isRecLoggedIn = true;
        localStorage.removeItem("carewell_admin_auth");
        localStorage.removeItem("carewell_doctor_auth_id");
        localStorage.removeItem("carewell_patient_auth");
        localStorage.removeItem("carewell_active_patient_user");
        localStorage.setItem("carewell_receptionist_auth", "true");
        localStorage.setItem("carewell_staff_name", result.receptionist.name);
        showWorkspace();
        showToast("Welcome to aroclin Front Desk!");
      } catch (error) { showToast(error.message); }
    });

    $("#btn-rec-logout")?.addEventListener("click", () => {
      window.CareWellApi.logout().catch(() => {});
      isRecLoggedIn = false;
      clearClientSession?.();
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

    $("#btn-rec-qr-sim")?.addEventListener("click", async () => {
      const appts = readJson("carewell_appointments", []);
      const nextWaiting = appts.find((a) => a.status === "confirmed" || a.status === "booked");
      if (!nextWaiting) {
        showToast("All waiting patients are already checked in!");
        return;
      }
      try {
        const res = await window.CareWellApi?.updateAppointmentStatus?.(nextWaiting.id, { status: "checked-in" });
        nextWaiting.status = res?.appointment?.status || "checked-in";
        nextWaiting.checkedInAt = res?.appointment?.checkedInAt || new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
      } catch (_) {
        nextWaiting.status = "checked-in";
        nextWaiting.checkedInAt = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
      }
      writeJson("carewell_appointments", appts);
      renderWorkspaceData();
      showToast(`QR Kiosk Check-in: ${nextWaiting.patientName} (#${nextWaiting.tokenNo || nextWaiting.bookingId}) verified!`);
    });

    $("#btn-rec-walkin")?.addEventListener("click", openWalkinModal);

    $("#btn-rec-emergency")?.addEventListener("click", () => {
      const doctors = CareWellData?.doctors || [];
      const container = $("#rec-modal-container");
      if (!container) return;
      container.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div class="bg-white rounded-3xl border border-amber-200 shadow-2xl w-full max-w-md p-6">
            <div class="flex items-center justify-between border-b border-amber-100 pb-3">
              <h3 class="font-display text-lg font-bold text-amber-800">Issue Priority Token</h3>
              <button type="button" data-close-rec-modal class="text-slate-400 hover:text-slate-700 p-1">✕</button>
            </div>
            <form id="form-rec-emergency" class="mt-4 space-y-3 text-xs">
              <div>
                <label for="rec-emg-name" class="font-semibold text-slate-700 block mb-1">Priority Patient Name</label>
                <input id="rec-emg-name" type="text" required placeholder="Full patient name" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none">
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label for="rec-emg-cat" class="font-semibold text-slate-700 block mb-1">Priority Category</label>
                  <select id="rec-emg-cat" class="h-10 w-full px-3 rounded-xl border border-sky-200 bg-white outline-none">
                    <option value="Emergency">Emergency</option>
                    <option value="Senior Citizen">Senior Citizen</option>
                    <option value="Pregnant">Pregnant</option>
                  </select>
                </div>
                <div>
                  <label for="rec-emg-phone" class="font-semibold text-slate-700 block mb-1">Mobile (optional)</label>
                  <input id="rec-emg-phone" type="tel" maxlength="10" placeholder="10-digit mobile" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none font-mono">
                </div>
              </div>
              <div>
                <label for="rec-emg-doc" class="font-semibold text-slate-700 block mb-1">Consulting Doctor</label>
                <select id="rec-emg-doc" class="h-10 w-full px-3 rounded-xl border border-sky-200 bg-white outline-none">
                  ${doctors.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)} (${escapeHtml(d.specialty)})</option>`).join("")}
                </select>
              </div>
              <div class="flex justify-end gap-2 pt-2">
                <button type="button" data-close-rec-modal class="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
                <button type="submit" class="px-4 py-2 rounded-xl bg-amber-600 text-white font-semibold hover:bg-amber-700">Issue Priority Token</button>
              </div>
            </form>
          </div>
        </div>`;
      container.querySelectorAll("[data-close-rec-modal]").forEach((b) => {
        b.addEventListener("click", () => { container.innerHTML = ""; });
      });
      $("#form-rec-emergency")?.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const name = ($("#rec-emg-name")?.value || "").trim();
        const category = $("#rec-emg-cat")?.value || "Emergency";
        const phone = ($("#rec-emg-phone")?.value || "").replace(/\D/g, "").slice(0, 10);
        const doctorId = $("#rec-emg-doc")?.value || "ananya-rao";
        if (name.length < 2) return showToast("Enter patient name.");
        try {
          const res = await window.CareWellApi.createWalkinAppointment({
            patientName: name,
            patientPhone: phone,
            doctorId,
            isPriority: true,
            priorityLabel: category,
            slot: "IMMEDIATE",
            paymentMode: "Pay at Clinic"
          });
          const apt = res.appointment;
          const appts = readJson("carewell_appointments", []);
          appts.unshift({ ...apt, bookingId: apt.bookingId || apt.id, phone: apt.patientPhone });
          writeJson("carewell_appointments", appts);
          container.innerHTML = "";
          renderWorkspaceData();
          showToast(`RED Priority Token (${category}) #${apt.tokenNo} issued for ${name}!`);
        } catch (err) {
          showToast(err?.message || "Could not create priority token.");
        }
      });
    });

    $("#btn-rec-next-queue")?.addEventListener("click", () => {
      const qs = readJson("carewell_queue_state", { doctorId: "ananya-rao", current: 1 });
      qs.current = (Number(qs.current) || 0) + 1;
      writeJson("carewell_queue_state", qs);
      window.CareWellApi?.syncQueue({ doctorId: qs.doctorId, currentToken: qs.current }).catch(() => {});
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
    hydrateReceptionQueue();
  }

  function renderWorkspaceData() {
    const qs = readJson("carewell_queue_state", { current: 1 });
    const appts = readJson("carewell_appointments", []);
    const waiting = appts.filter((a) => a.status === "confirmed" || a.status === "booked").length;
    const checkedIn = appts.filter((a) => a.status === "checked-in").length;
    const done = appts.filter((a) => a.status === "done").length;
    const noshow = appts.filter((a) => a.status === "noshow").length;
    const activeCount = waiting + checkedIn;

    if ($("#rec-kpi-token")) $("#rec-kpi-token").textContent = `Token ${Number(qs.current) || 1}`;
    if ($("#rec-kpi-waiting")) $("#rec-kpi-waiting").textContent = String(waiting);
    if ($("#rec-kpi-wait")) $("#rec-kpi-wait").textContent = activeCount ? `${activeCount} waiting` : "No wait";
    if ($("#rec-kpi-checkedin")) $("#rec-kpi-checkedin").textContent = String(checkedIn);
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
            <button type="button" data-rec-action="check-in" data-id="${escapeHtml(a.id)}" class="px-3 py-1.5 rounded-xl bg-tealbrand text-white text-[11px] font-semibold hover:bg-[#083D54] transition shadow-xs">Check-in</button>
            <button type="button" data-rec-action="share-queue" data-id="${escapeHtml(a.id)}" class="px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold hover:bg-amber-100 transition">Share Queue</button>
            <button type="button" data-rec-action="receipt" data-id="${escapeHtml(a.id)}" class="px-3 py-1.5 rounded-xl border border-sky-200 bg-mint text-tealbrand text-[11px] font-semibold hover:bg-sky-100 transition">Token Slip</button>
            <button type="button" data-rec-action="noshow" data-id="${escapeHtml(a.id)}" class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium hover:bg-amber-100 transition">No-Show</button>
          </div>
        </div>
      `;
    }).join("");

    wrap.querySelectorAll("[data-inline-vitals]").forEach((inp) => {
      inp.addEventListener("blur", async () => {
        const id = inp.dataset.inlineVitals;
        const val = inp.value.trim();
        const all = readJson("carewell_appointments", []);
        const row = all.find((x) => x.id === id);
        if (row && row.triageVitals !== val) {
          row.triageVitals = val;
          writeJson("carewell_appointments", all);
          try {
            await window.CareWellApi?.updateAppointmentStatus?.(id, { vitals: { bp: val } });
          } catch (_) {}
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
            <button type="button" data-close-rec-modal class="text-slate-400 hover:text-slate-700">✕</button>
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
                <input id="rec-wi-vitals" type="text" placeholder="e.g. 120/80 · 98.6°F" value="" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none font-mono">
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label for="rec-wi-age" class="font-semibold text-slate-700 block mb-1">Age (yrs)</label>
                <input id="rec-wi-age" type="number" min="1" max="115" placeholder="e.g. 32" value="" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none font-mono">
              </div>
              <div>
                <label for="rec-wi-weight" class="font-semibold text-slate-700 block mb-1">Weight (kg)</label>
                <input id="rec-wi-weight" type="number" min="2" max="250" placeholder="e.g. 65" value="" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none font-mono">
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

    $("#form-rec-walkin")?.addEventListener("submit", async (e) => {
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
      try {
        const res = await window.CareWellApi.createWalkinAppointment({
          patientName: name,
          patientPhone: phone,
          age: age ? Number(age) : undefined,
          doctorId,
          slot: "Walk-in",
          paymentMode
        });
        const apt = res.appointment;
        const appts = readJson("carewell_appointments", []);
        const vitalsStr = weight ? `${vitals ? `${vitals} · ` : ""}${weight}kg` : vitals;
        if (vitalsStr) {
          await window.CareWellApi.updateAppointmentStatus(apt.id, { vitals: { bp: vitalsStr } }).catch(() => {});
        }
        appts.unshift({
          ...apt,
          bookingId: apt.bookingId || apt.id,
          phone: apt.patientPhone,
          triageVitals: vitalsStr
        });
        writeJson("carewell_appointments", appts);
        container.innerHTML = "";
        renderWorkspaceData();
        showToast(`Walk-in Token #${apt.tokenNo} (${apt.bookingId}) checked in via ${paymentMode}!`);
      } catch (err) {
        showToast(err?.message || "Could not issue walk-in token.");
      }
    });
    container.querySelectorAll("[data-close-rec-modal]").forEach((b) => {
      b.addEventListener("click", () => { container.innerHTML = ""; });
    });
  }

  window.CareWellReception = {
    async checkIn(id) {
      const vitalsInp = document.querySelector(`[data-inline-vitals="${CSS.escape(id)}"]`);
      const vitals = vitalsInp ? vitalsInp.value.trim() : "";
      const appts = readJson("carewell_appointments", []);
      const row = appts.find((a) => a.id === id);
      if (row) {
        try {
          const res = await window.CareWellApi?.updateAppointmentStatus?.(id, {
            status: "checked-in",
            ...(vitals ? { vitals: { bp: vitals } } : {})
          });
          row.status = res?.appointment?.status || "checked-in";
          if (vitals) row.triageVitals = vitals;
          writeJson("carewell_appointments", appts);
          renderWorkspaceData();
          showToast(`${row.patientName} checked in!`);
        } catch (err) {
          showToast(err?.message || "Could not update check-in status.");
        }
      }
    },
    async markNoShow(id) {
      const appts = readJson("carewell_appointments", []);
      const row = appts.find((a) => a.id === id);
      if (row) {
        try {
          await window.CareWellApi?.updateAppointmentStatus?.(id, { status: "noshow" });
          row.status = "noshow";
          writeJson("carewell_appointments", appts);
          renderWorkspaceData();
          showToast(`${row.patientName} marked No-Show.`);
        } catch (err) {
          showToast(err?.message || "Could not mark No-Show.");
        }
      }
    },
    shareQueueLink(id) {
      const appts = readJson("carewell_appointments", []);
      const row = appts.find((a) => a.id === id);
      if (!row) return;
      const queueUrl = `${window.location.origin}/#queue`;
      const preferredHindi = localStorage.getItem("carewell_lang_v2") === "hi";
      const msg = preferredHindi
        ? `Namaste ${row.patientName}, aapka aroclin token #${row.tokenNo || "—"} active hai. Live queue yahan dekhein: ${queueUrl}`
        : `Hello ${row.patientName}, your aroclin token #${row.tokenNo || "—"} is active. Track the live queue here: ${queueUrl}`;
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
      const currentMode = row.paymentMode || "UPI";
      const container = $("#rec-modal-container");
      if (!container) return;
      container.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div id="printable-rx" class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-md p-6">
            <div class="border-b-2 border-tealbrand pb-3 flex justify-between items-start">
              <div>
                <h3 class="font-display text-xl font-bold text-tealbrand">aroclin · Consultation Receipt</h3>
                <p class="text-[11px] text-slate-500">214, MG Road, Camp, Pune 411001</p>
                <p class="text-[10px] text-slate-500 mt-0.5">+91 98765 43210</p>
              </div>
              <span class="font-mono text-xs font-bold text-slate-700">${escapeHtml(row.bookingId || row.token)}</span>
            </div>
            <div class="my-4 space-y-2 text-xs">
              <div class="flex justify-between"><span class="text-slate-500">Patient:</span><strong>${escapeHtml(row.patientName)}</strong></div>
              <div class="flex justify-between"><span class="text-slate-500">Doctor:</span><strong>${escapeHtml(doc ? doc.name : row.doctorId)}</strong></div>
              <div class="flex justify-between"><span class="text-slate-500">Doctor registration:</span><strong>${escapeHtml(doc?.regNo || "Not provided")}</strong></div>
              <div class="flex justify-between"><span class="text-slate-500">Consultation reason:</span><strong>${escapeHtml(row.reason || "OPD consultation")}</strong></div>
              <div class="flex justify-between"><span class="text-slate-500">Token / Slot:</span><strong>#${escapeHtml(row.tokenNo || "—")} · ${escapeHtml(row.slot)}</strong></div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-slate-500">Payment Mode:</span>
                <select id="rec-receipt-paymode" class="h-8 px-2.5 rounded-lg border border-sky-200 bg-mint text-tealbrand font-semibold text-xs outline-none">
                  ${["UPI", "Cash", "Card", "Pay at Clinic"].map((m) => `<option value="${m}" ${currentMode === m ? "selected" : ""}>${m}</option>`).join("")}
                </select>
              </div>
              <div class="flex justify-between pt-2 border-t border-slate-100"><span class="text-slate-500">Consultation fee estimate:</span><span class="font-mono">₹${baseFee}</span></div>
              <div class="flex justify-between pt-2 border-t border-slate-200 text-sm"><span class="font-bold">Payment status:</span><strong class="text-amber-700">Not verified</strong></div>
              <p class="pt-2 text-[10px] leading-4 text-slate-500">This is an appointment fee estimate, not proof of payment or a GST tax invoice. Ask the clinic desk for a verified receipt after payment.</p>
            </div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" data-print-modal class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">Print / Save PDF</button>
              <button type="button" data-close-rec-modal class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Close</button>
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
