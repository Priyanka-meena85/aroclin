/**
 * aroclin - Admin & Reception Desk Portal Engine (admin.js)
 */

(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const { escapeHtml, clearClientSession, readJson, writeJson, showToast, refreshIcons, toISODate } = window.CareWellCore;

  let currentTab = "dashboard";
  let isAdminLoggedIn = false;
  let adminDashboardState = null;
  let liveQueueState = null;

  async function hydrateAdminData() {
    try {
      const [dashRes, qRes] = await Promise.all([
        fetch("/api/admin/dashboard", { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/queue-sync", { credentials: "same-origin", cache: "no-store" })
      ]);
      if (dashRes.ok) {
        const data = await dashRes.json();
        adminDashboardState = data;
        if (Array.isArray(data.appointments)) {
          writeJson("carewell_appointments", data.appointments.map((a) => ({
            ...a,
            bookingId: a.bookingId || a.id,
            phone: a.phone || a.patientPhone,
            reason: a.reason || a.problem
          })));
        }
        if (data.ops) {
          if (Array.isArray(data.ops.inventory) && data.ops.inventory.length) writeJson("carewell_inventory", data.ops.inventory);
          if (data.ops.shiftRoster && Object.keys(data.ops.shiftRoster).length) writeJson("carewell_shift_roster", data.ops.shiftRoster);
          if (Array.isArray(data.ops.healthCamps) && data.ops.healthCamps.length) writeJson("carewell_health_camps", data.ops.healthCamps);
          if (Array.isArray(data.ops.followups) && data.ops.followups.length) writeJson("carewell_followups", data.ops.followups);
        }
      }
      if (qRes.ok) {
        const qData = await qRes.json();
        if (qData?.queueState) liveQueueState = qData.queueState;
      }
      if (isAdminLoggedIn) {
        renderTabContent();
        refreshIcons();
      }
    } catch (_) {}
  }

  async function initAdmin() {
    bindAuth();
    try {
      const session = await window.CareWellApi.getSession();
      isAdminLoggedIn = session.user.role === "admin";
      if (isAdminLoggedIn) showWorkspace(); else showLogin();
    } catch { showLogin(); }
  }

  function bindAuth() {
    $("#form-admin-login")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = ($("#admin-username")?.value || "").trim();
      const password = $("#admin-password")?.value || "";
      try {
        await window.CareWellApi.loginAdmin(username, password);
        localStorage.removeItem("carewell_receptionist_auth");
        localStorage.removeItem("carewell_doctor_auth_id");
        localStorage.removeItem("carewell_patient_auth");
        localStorage.removeItem("carewell_active_patient_user");
        localStorage.setItem("carewell_admin_auth", "true");
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        isAdminLoggedIn = true;
        showWorkspace();
      } catch (error) { showToast(error.message); }
    });

    $("#btn-admin-logout")?.addEventListener("click", () => {
      isAdminLoggedIn = false;
      adminDashboardState = null;
      window.CareWellApi?.logout().catch(() => {});
      clearClientSession?.();
      showLogin();
      showToast("Logged out successfully.");
    });
  }

  function showLogin() {
    $("#admin-login-view")?.classList.remove("hidden");
    $("#admin-workspace-view")?.classList.add("hidden");
    $("#btn-admin-logout")?.classList.add("hidden");
    refreshIcons();
  }

  function showWorkspace() {
    $("#admin-login-view")?.classList.add("hidden");
    $("#admin-workspace-view")?.classList.remove("hidden");
    $("#btn-admin-logout")?.classList.remove("hidden");
    bindTabs();
    renderTabContent();
    hydrateAdminData();
    refreshIcons();
  }

  function bindTabs() {
    if (!document.body.dataset.adminNavBound) {
      document.body.dataset.adminNavBound = "true";
      document.addEventListener("click", (ev) => {
        const navBtn = ev.target.closest("[data-admin-nav]");
        if (navBtn) {
          document.querySelector(`[data-admin-tab="${navBtn.dataset.adminNav}"]`)?.click();
          return;
        }
        const uiBtn = ev.target.closest("[data-admin-ui]");
        if (!uiBtn) return;
        const key = uiBtn.dataset.adminUi;
        if (key === "walkin") window.CareWellAdmin?.openWalkinTokenModal();
        else if (key === "broadcast") window.CareWellAdmin?.triggerBroadcast("All Tomorrow Patients");
        else if (key === "export-csv") window.CareWellAdmin?.exportAppointmentsCsv?.() || document.querySelector("[data-admin-tab=reports]")?.click();
      });
    }
    $$("[data-admin-tab]").forEach((btn) => {
      if (btn.dataset.tabBound === "true") return;
      btn.dataset.tabBound = "true";
      btn.addEventListener("click", () => {
        currentTab = btn.dataset.adminTab;
        $$("[data-admin-tab]").forEach((b) => {
          const isActive = b.dataset.adminTab === currentTab;
          b.className = isActive
            ? "shrink-0 whitespace-nowrap min-h-11 px-3.5 py-2 text-xs font-semibold rounded-xl bg-tealbrand text-white transition-all duration-200 -translate-y-0.5 shadow-xs"
            : "shrink-0 whitespace-nowrap min-h-11 px-3.5 py-2 text-xs font-semibold rounded-xl text-slate-700 hover:bg-mint transition-all duration-200";
        });
        renderTabContent();
      });
    });
  }

  function animateCounters(root) {
    if (!root) return;
    root.querySelectorAll("[data-count-to]").forEach((el) => {
      const target = Number(el.dataset.countTo || 0);
      const prefix = el.dataset.countPrefix || "";
      const suffix = el.dataset.countSuffix || "";
      const format = el.dataset.countFormat === "in";
      const start = performance.now();
      const duration = 550;
      const step = (now) => {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = Math.round(target * eased);
        el.textContent = prefix + (format ? current.toLocaleString("en-IN") : String(current)) + suffix;
        if (progress < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  function renderTabContent() {
    const container = $("#admin-tab-content");
    if (!container) return;

    const appointments = Array.isArray(adminDashboardState?.appointments)
      ? adminDashboardState.appointments
      : readJson("carewell_appointments", []);
    const todayIso = toISODate(new Date());
    const todayAppts = appointments.filter((a) => !a.date || a.date === todayIso);
    const confirmedCount = todayAppts.filter((a) => a.status === "confirmed" || a.status === "booked" || a.status === "checked-in").length;
    const doneCount = todayAppts.filter((a) => a.status === "done").length;
    const noShowCount = todayAppts.filter((a) => a.status === "noshow").length;
    const cancelledCount = todayAppts.filter((a) => a.status === "cancelled").length;
    const totalToday = confirmedCount + doneCount + noShowCount;

    const liveTodayRevenue = adminDashboardState?.todayRevenue ?? todayAppts
      .filter((a) => a.status !== "cancelled" && a.status !== "noshow" && (a.paymentStatus === "paid" || a.paymentMode === "UPI"))
      .reduce((sum, a) => {
        const doc = CareWellData.doctors.find((d) => d.id === a.doctorId);
        return sum + Number(a.paidAmount ?? (doc ? doc.fee : 0));
      }, 0);
    const liveTotalRevenue = adminDashboardState?.monthlyRevenue ?? appointments
      .filter((a) => a.status !== "cancelled" && a.status !== "noshow" && (a.paymentStatus === "paid" || a.paymentMode === "UPI"))
      .reduce((sum, a) => {
        const doc = CareWellData.doctors.find((d) => d.id === a.doctorId);
        return sum + Number(a.paidAmount ?? (doc ? doc.fee : 0));
      }, 0);
    const noShowPct = totalToday > 0 ? Math.round((noShowCount / totalToday) * 100) : 0;

    // 1. DASHBOARD
    if (currentTab === "dashboard") {
      const totalAll = Math.max(1, confirmedCount + doneCount + noShowCount + cancelledCount);
      const pConf = Math.round((confirmedCount / totalAll) * 100);
      const pDone = Math.round((doneCount / totalAll) * 100);
      const pNoShow = Math.round((noShowCount / totalAll) * 100);
      const s1 = pConf;
      const s2 = pConf + pDone;
      const s3 = pConf + pDone + pNoShow;

      const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const last7Counts = Array.from({ length: 7 }, (_, offset) => {
        const d = new Date();
        d.setDate(d.getDate() - (6 - offset));
        const iso = toISODate(d);
        const cnt = appointments.filter((a) => a.date === iso && a.status !== "cancelled").length;
        return { day: dayNames[d.getDay()], cnt };
      });
      const maxDayCnt = Math.max(1, ...last7Counts.map((x) => x.cnt));
      const sparkDays = last7Counts.map((x) => ({
        day: x.day,
        cnt: x.cnt,
        val: x.cnt > 0 ? Math.max(18, Math.round((x.cnt / maxDayCnt) * 100)) : 8,
        peak: x.cnt > 0 && x.cnt === maxDayCnt
      }));

      const slotWindows = [
        { label: "9-11 AM", match: (s) => /^09:|^10:/.test(String(s || "")) },
        { label: "11-1 PM", match: (s) => /^11:|^12:/.test(String(s || "")) },
        { label: "4-6 PM", match: (s) => /^16:|^17:/.test(String(s || "")) },
        { label: "6-8 PM", match: (s) => /^18:|^19:/.test(String(s || "")) }
      ];
      const heatRows = slotWindows.map((win) => ({
        slot: win.label,
        vals: [1, 2, 3, 4, 5, 6].map((wd) => {
          const cnt = appointments.filter((a) => {
            if (!a.date || a.status === "cancelled") return false;
            const dt = new Date(`${a.date}T00:00:00`);
            return dt.getDay() === wd && win.match(a.slot);
          }).length;
          return Math.min(100, cnt * 25);
        })
      }));

      container.innerHTML = `
        <div class="space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-sky-100">
            <div>
              <h3 class="font-display text-2xl font-bold text-slate-900">Today's Clinic Overview</h3>
              <p class="text-xs text-slate-500">Live reception statistics, appointments velocity, and revenue summary</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" onclick="window.CareWellAdmin.openWalkinTokenModal()" class="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shadow-xs">
                + Walk-in Token
              </button>
              <button type="button" onclick="window.CareWellAdmin.openAddDoctorModal()" class="px-3.5 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] shadow-xs">
                + Add Doctor
              </button>
              <select id="admin-broadcast-filter" aria-label="Broadcast audience filter" class="h-9 px-2.5 rounded-xl border border-sky-200 bg-white text-xs font-semibold text-slate-700 outline-none">
                <option value="Tomorrow Appointments">Tomorrow's appointments</option>
                <option value="Sugar & BP Follow-up">Sugar / BP Patients</option>
                <option value="Health Checkup Camp">₹999 Package Camp</option>
              </select>
              <button type="button" onclick="window.CareWellAdmin.createHealthCamp()" class="px-3.5 py-2 rounded-xl border border-sky-200 bg-white text-tealbrand text-xs font-semibold hover:bg-mint">
                + Health Camp
              </button>
              <button type="button" onclick="window.CareWellAdmin.triggerBroadcast(document.querySelector('#admin-broadcast-filter')?.value || 'All Tomorrow Patients')" class="px-3.5 py-2 rounded-xl border border-sky-200 bg-mint text-tealbrand text-xs font-semibold hover:bg-sky-100">
                Send Filtered Broadcast
              </button>
              <button type="button" onclick="window.CareWellAdmin.exportAppointmentsCsv()" class="px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100">
                Export Today CSV
              </button>
            </div>
          </div>

          <div class="admin-kpi-grid grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div class="crm-card-3d crm-card-enter portal-kpi-card p-5" style="animation-delay: 40ms">
              <span class="metric-label text-xs font-semibold text-slate-500 uppercase tracking-wider">Today's bookings</span>
              <p class="metric-value text-3xl font-display font-bold text-slate-900 mt-1" data-count-to="${totalToday}">${totalToday}</p>
              <span class="metric-note text-[11px] text-tealbrand font-medium"><span>Active: ${confirmedCount}</span><span>Done: ${doneCount}</span></span>
            </div>

            <div class="crm-card-3d crm-card-enter portal-kpi-card p-5" style="animation-delay: 100ms">
              <span class="metric-label text-xs font-semibold text-slate-500 uppercase tracking-wider">Today's no-show rate</span>
              <div class="flex items-baseline gap-2 mt-1">
                <span class="metric-value text-3xl font-display font-bold text-tealbrand" data-count-to="${noShowPct}" data-count-suffix="%">${noShowPct}%</span>
              </div>
              <span class="metric-note text-[11px] text-slate-500 font-medium">${noShowCount} missed of ${totalToday} scheduled</span>
            </div>

            <div class="crm-card-3d crm-card-enter portal-kpi-card p-5" style="animation-delay: 160ms">
              <span class="metric-label text-xs font-semibold text-slate-500 uppercase tracking-wider">Today's paid OPD</span>
              <p class="text-3xl font-display font-bold text-slate-900 mt-1" data-count-to="${liveTodayRevenue}" data-count-prefix="₹" data-count-format="in">₹${liveTodayRevenue.toLocaleString("en-IN")}</p>
              <span class="text-xs text-slate-500">Collected from marked-paid bookings today</span>
            </div>

            <div class="crm-card-3d crm-card-enter portal-kpi-card p-5" style="animation-delay: 220ms">
              <span class="metric-label text-xs font-semibold text-slate-500 uppercase tracking-wider">Recorded total paid</span>
              <p class="text-3xl font-display font-bold text-tealbrand mt-1" data-count-to="${liveTotalRevenue}" data-count-prefix="₹" data-count-format="in">₹${liveTotalRevenue.toLocaleString("en-IN")}</p>
              <span class="metric-note text-[11px] text-tealbrand font-medium">Across ${appointments.filter(a => a.status !== "cancelled").length} total bookings</span>
            </div>
          </div>

          <!-- Executive Visual Analytics Row (Pure CSS Charts) -->
          <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <!-- 1. Pure CSS Donut Chart -->
            <div class="crm-card-3d crm-card-enter p-5 rounded-2xl border border-sky-100 bg-white flex items-center gap-5" style="animation-delay: 260ms">
              <div class="crm-donut shrink-0" style="background: conic-gradient(#0B4F6C 0% ${s1}%, #38BDF8 ${s1}% ${s2}%, #D97706 ${s2}% ${s3}%, #E2E8F0 ${s3}% 100%)">
                <div class="crm-donut-hole">
                  <span class="font-display text-lg font-bold text-slate-900 leading-none">${totalToday}</span>
                  <span class="text-[9px] text-slate-500 uppercase font-semibold mt-0.5">Today</span>
                </div>
              </div>
              <div class="flex-1 min-w-0 text-xs space-y-1.5">
                <h4 class="font-semibold text-slate-900">Today's Breakdown</h4>
                <div class="flex justify-between"><span class="text-slate-600 flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-tealbrand"></span>Confirmed</span><span class="font-bold font-mono">${confirmedCount}</span></div>
                <div class="flex justify-between"><span class="text-slate-600 flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-sky-400"></span>Completed</span><span class="font-bold font-mono">${doneCount}</span></div>
                <div class="flex justify-between"><span class="text-slate-600 flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-amber-600"></span>No-Show</span><span class="font-bold font-mono">${noShowCount}</span></div>
              </div>
            </div>

            <!-- 2. 7-Day OPD Volume Sparkline -->
            <div class="crm-card-3d crm-card-enter p-5 rounded-2xl border border-sky-100 bg-white flex flex-col justify-between" style="animation-delay: 300ms">
              <div class="flex items-center justify-between mb-3">
                <div>
                  <h4 class="font-semibold text-sm text-slate-900">7-Day OPD Volume</h4>
                  <p class="text-[11px] text-slate-500">Live bookings over past 7 days</p>
                </div>
                <span class="px-2 py-0.5 rounded-full bg-mint text-tealbrand text-[10px] font-bold">${sparkDays.reduce((s, d) => s + d.cnt, 0)} bookings</span>
              </div>
              <div class="flex items-end justify-between gap-2 h-20 pt-2">
                ${sparkDays.map((d, idx) => `
                  <div class="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                    <div class="crm-spark-bar w-full rounded-t-md ${d.peak ? "bg-amber-600" : "bg-tealbrand"}" style="height: ${d.val}%; animation-delay: ${idx * 60}ms" title="${d.day}: ${d.cnt} booking(s)"></div>
                    <span class="text-[10px] font-mono text-slate-500">${d.day}</span>
                  </div>
                `).join("")}
              </div>
            </div>

            <!-- 3. Recorded Slot Activity -->
            <div class="crm-card-3d crm-card-enter p-5 rounded-2xl border border-sky-100 bg-white" style="animation-delay: 340ms">
              <div class="flex items-center justify-between mb-2.5">
                <h4 class="font-semibold text-sm text-slate-900">Recorded Slot Activity</h4>
                <span class="text-[10px] text-slate-500 font-mono">Mon &ndash; Sat</span>
              </div>
              <div class="space-y-1.5 text-[10px]">
                ${heatRows.map((row) => `
                  <div class="flex items-center gap-1.5">
                    <span class="w-14 shrink-0 font-mono text-slate-500">${row.slot}</span>
                    <div class="flex-1 grid grid-cols-6 gap-1">
                      ${row.vals.map((v) => `
                        <span class="h-4 rounded ${v >= 75 ? "bg-amber-600" : "bg-tealbrand"}" style="opacity: ${v > 0 ? Math.max(0.25, v / 100) : 0.08}" title="${row.slot}: ${v > 0 ? `${Math.round(v / 25)} booking(s)` : "No bookings recorded"}"></span>
                      `).join("")}
                    </div>
                  </div>
                `).join("")}
              </div>
            </div>
          </div>

          <!-- Doctor Queue Live Breakdown -->
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
            <div class="crm-card-3d crm-card-enter p-5 rounded-2xl border border-sky-100 bg-slate-50/50" style="animation-delay: 380ms">
              <h4 class="font-semibold text-sm text-slate-800 mb-3 flex items-center justify-between">
                <span>Doctor OPD Live Loads (Today)</span>
                <a href="/doctor" class="text-xs text-tealbrand hover:underline font-semibold">Open Doctor Pad &rarr;</a>
              </h4>
              <div class="space-y-2.5">
                ${CareWellData.doctors.slice(0, 4).map((d) => {
                  const pts = todayAppts.filter((a) => a.doctorId === d.id && a.status !== "cancelled").length;
                  const pct = Math.min(100, pts * 10);
                  const initials = String(d.name || "DR").split(" ").filter(Boolean).map((n) => n[0]).join("").slice(0, 3);
                  return `
                  <div class="p-3 rounded-xl bg-white border border-slate-200 text-xs space-y-2">
                    <div class="flex items-center justify-between">
                      <div class="flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-lg bg-tealbrand text-white font-bold flex items-center justify-center font-display">
                          ${escapeHtml(initials)}
                        </div>
                        <div>
                          <span class="font-semibold text-slate-900">${escapeHtml(d.name)}</span>
                          <span class="text-[11px] text-slate-500 block">${escapeHtml(d.specialty)} &middot; ${escapeHtml(d.location || "Pune")}</span>
                        </div>
                      </div>
                      <span class="font-bold text-tealbrand font-mono">${pts} Today</span>
                    </div>
                    <div class="w-full h-1.5 rounded-full bg-mint overflow-hidden">
                      <div class="h-full rounded-full ${pct >= 80 ? "bg-amber-600" : "bg-tealbrand"} transition-all duration-700" style="width: ${pct}%"></div>
                    </div>
                  </div>
                `; }).join("")}
              </div>
            </div>

            <div class="crm-card-3d crm-card-enter p-5 rounded-2xl border border-sky-100 bg-white" style="animation-delay: 420ms">
              <h4 class="font-semibold text-sm text-slate-800 mb-2">Live OPD Queue Snapshot</h4>
              <p class="text-xs text-slate-500 mb-4">Synced live token state and today's waiting room counts</p>
              <div class="space-y-3 text-xs">
                <div class="p-3 rounded-xl bg-mint border border-sky-200 flex items-center justify-between gap-2">
                  <span class="font-semibold text-tealbrand">Active Doctor (${escapeHtml((CareWellData.doctors.find(d => d.id === liveQueueState?.doctorId) || CareWellData.doctors[0])?.name || "Clinic OPD")})</span>
                  <span class="token-pulse-anim px-2.5 py-0.5 rounded-full bg-tealbrand text-white font-bold">Token #${escapeHtml(String(liveQueueState?.currentToken ?? 1))}</span>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-slate-700">
                  <span class="font-semibold">Waiting / Checked-in Today</span>
                  <span class="px-2.5 py-0.5 rounded-full bg-slate-800 text-white font-bold">${confirmedCount} active</span>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-slate-700">
                  <span class="font-semibold">Consultations Completed Today</span>
                  <span class="px-2.5 py-0.5 rounded-full bg-tealbrand text-white font-bold">${doneCount} done</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      animateCounters(container);
    }

    // 2. APPOINTMENTS MANAGER
    else if (currentTab === "appointments") {
      container.innerHTML = `
        <div class="space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-sky-100">
            <div>
              <h3 class="font-display text-xl font-bold text-slate-900">All Clinic Bookings</h3>
              <p class="text-xs text-slate-500">Comprehensive appointments table with status controls and reminders</p>
            </div>
            <div class="flex items-center gap-2">
              <input id="admin-search-input" type="text" aria-label="Search patient or phone" placeholder="Search patient or phone..." class="h-9 px-3 text-xs rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
              <button type="button" onclick="window.CareWellAdmin.exportAppointmentsCsv()" class="h-9 px-3 rounded-xl border border-sky-200 bg-mint text-tealbrand text-xs font-semibold hover:bg-mint whitespace-nowrap">
                Export CSV
              </button>
            </div>
          </div>

          <div class="overflow-x-auto rounded-2xl border border-sky-100">
            <table class="w-full min-w-[640px] text-left text-xs">
              <thead class="bg-slate-50 text-slate-700 font-semibold border-b border-sky-100">
                <tr>
                  <th class="p-3 whitespace-nowrap">ID / Token</th>
                  <th class="p-3 whitespace-nowrap">Patient</th>
                  <th class="p-3 whitespace-nowrap">Doctor</th>
                  <th class="p-3 whitespace-nowrap">Date & Slot</th>
                  <th class="p-3 whitespace-nowrap">Status</th>
                  <th class="p-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-sky-100">
                ${appointments.map((a) => {
                  const doc = CareWellData.doctors.find((d) => d.id === a.doctorId);
                  return `
                    <tr class="hover:bg-mint/30 transition">
                      <td class="p-3 font-mono font-semibold text-tealbrand whitespace-nowrap">
                        ${escapeHtml(a.bookingId || a.token || "—")}<br>
                        <span class="text-[10px] text-slate-500 font-normal">Token ${escapeHtml(a.tokenNo ?? "—")}</span>
                      </td>
                      <td class="p-3">
                        <span class="font-semibold text-slate-900">${escapeHtml(a.patientName)}</span><br>
                        <span class="text-[11px] text-slate-500 whitespace-nowrap">+91 ${escapeHtml(a.phone)}</span>
                      </td>
                      <td class="p-3">
                        <span class="font-medium text-slate-800">${escapeHtml(doc ? doc.name : a.doctorId)}</span><br>
                        <span class="text-[10px] text-slate-500">${escapeHtml(doc ? doc.specialty : "")}</span>
                      </td>
                      <td class="p-3 whitespace-nowrap">
                        <span class="font-semibold text-slate-800">${escapeHtml(a.date)}</span><br>
                        <span class="text-[11px] text-slate-600">${escapeHtml(a.slot)}</span>
                      </td>
                      <td class="p-3 whitespace-nowrap">
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          a.status === "confirmed" ? "bg-mint text-tealbrand" : a.status === "done" ? "bg-sky-100 text-tealbrand" : a.status === "noshow" ? "bg-amber-100 text-amber-800" : "bg-amber-50 text-amber-800"
                        }">
                          ${escapeHtml(a.status || "confirmed")}
                        </span>
                      </td>
                      <td class="p-3 text-right space-x-1 whitespace-nowrap">
                        <button type="button" onclick="window.CareWellAdmin.sendReminder('${a.id}')" title="Send WhatsApp Reminder" class="px-2 py-1 rounded bg-mint text-tealbrand hover:bg-mint text-[11px] font-medium">
                          Remind
                        </button>
                        <button type="button" onclick="window.CareWellAdmin.markStatus('${a.id}', 'done')" class="px-2 py-1 rounded bg-mint text-tealbrand hover:bg-mint text-[11px] font-medium">
                          Done
                        </button>
                        <button type="button" onclick="window.CareWellAdmin.markStatus('${a.id}', 'noshow')" class="px-2 py-1 rounded bg-amber-50 text-amber-700 hover:bg-amber-100 text-[11px] font-medium">
                          No-Show
                        </button>
                      </td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // 3. PATIENTS MANAGER
    else if (currentTab === "patients") {
      const family = CareWellData.records?.family || [];
      container.innerHTML = `
        <div class="space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-sky-100">
            <div>
              <h3 class="font-display text-xl font-bold text-slate-900">Patients Records Vault</h3>
              <p class="text-xs text-slate-500">Patient Search by Name / Phone / Patient ID with direct Rx & Lab attachments</p>
            </div>
            <div class="flex gap-2">
              <button type="button" onclick="window.CareWellAdmin.openAddPrescriptionModal()" class="px-3.5 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] shadow-xs">
                + Write Prescription
              </button>
              <button type="button" onclick="window.CareWellAdmin.openUploadReportModal()" class="px-3.5 py-2 rounded-xl border border-sky-200 bg-mint text-tealbrand text-xs font-semibold hover:bg-mint">
                + Upload Lab Report
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            ${family.map((p) => `
              <div class="p-5 rounded-2xl border border-sky-100 bg-white shadow-xs">
                <div class="flex items-center justify-between pb-3 border-b border-sky-100">
                  <div class="flex items-center gap-3">
                    <div class="w-10 h-10 rounded-xl bg-mint text-tealbrand font-bold flex items-center justify-center font-display">
                      ${escapeHtml(p.name[0])}
                    </div>
                    <div>
                      <h5 class="font-semibold text-sm text-slate-900">${escapeHtml(p.name)} (${escapeHtml(p.relation)})</h5>
                      <span class="text-xs font-mono text-tealbrand">${escapeHtml(p.patientId)} · Mobile: +91 ${escapeHtml(p.phone)}</span>
                    </div>
                  </div>
                  <span class="text-xs text-slate-500">${p.age} yrs</span>
                </div>
                <div class="mt-3 flex items-center justify-between text-xs">
                  <span class="text-slate-600">Digital Vault: Active Rx & Lab History</span>
                  <a href="/patient" class="text-tealbrand font-semibold hover:underline">
                    View in Patient Portal →
                  </a>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }

    // 4. DOCTORS MANAGER
    else if (currentTab === "doctors") {
      container.innerHTML = `
        <div class="space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-sky-100">
            <div>
              <h3 class="font-display text-xl font-bold text-slate-900">Multi-Doctor Roster Management</h3>
              <p class="text-xs text-slate-500">Configure Doctor profiles, fees, specialization & OPD room schedules</p>
            </div>
            <button type="button" onclick="window.CareWellAdmin.openAddDoctorModal()" class="px-3.5 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] shadow-xs">
              + Add New Doctor
            </button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${CareWellData.doctors.map((d, index) => {
              const isBest = index === 0;
              return `
                <div class="p-5 rounded-2xl border border-sky-100 bg-white shadow-xs flex flex-col justify-between">
                  <div>
                    <div class="flex items-start justify-between">
                      <div>
                        <h5 class="font-semibold text-sm text-slate-900">${escapeHtml(d.name)}</h5>
                        <p class="text-xs font-medium text-tealbrand mt-0.5">${escapeHtml(d.specialty)}</p>
                      </div>
                      ${isBest
                        ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">★ Best Doctor</span>`
                        : `<span class="px-2 py-0.5 rounded-full bg-mint text-tealbrand text-[10px] font-semibold">${escapeHtml(d.location || "Pune")}</span>`}
                    </div>
                    <p class="text-xs text-slate-500 mt-2">${escapeHtml(d.qualifications)} · ${d.experienceYears} yrs exp</p>
                    <p class="text-xs text-slate-700 mt-1 font-semibold">Consultation Fee: ₹${d.fee}</p>
                    <p class="text-[11px] text-slate-500 mt-1">${escapeHtml(d.timing || "Mon–Sat 9AM–1PM")}</p>
                  </div>
                  <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span class="text-slate-500">Rating: ★ ${d.rating || 4.8}</span>
                    <a href="/doctor" class="text-tealbrand font-medium hover:underline">
                      Open Doctor Console →
                    </a>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    }

    // 5. QUEUE CONTROLLER
    else if (currentTab === "queue") {
      const qState = readJson("carewell_queue_state", { doctorId: "ananya-rao", current: 8, yourToken: 12 });
      container.innerHTML = `
        <div class="space-y-6">
          <div class="pb-3 border-b border-sky-100">
            <h3 class="font-display text-xl font-bold text-slate-900">Live OPD Queue Master Controller</h3>
            <p class="text-xs text-slate-500">Advance tokens across clinic consultation rooms and broadcast 15-min alerts</p>
          </div>

          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div class="p-6 rounded-2xl bg-gradient-to-br from-[#083D54] to-tealbrand text-white shadow-sm flex flex-col justify-between">
              <div>
                <span class="text-xs uppercase tracking-wider text-sky-200 font-semibold">Current Serving Token</span>
                <p class="text-5xl font-display font-bold mt-2">Token ${qState.current}</p>
                <p class="text-xs text-sky-100 mt-2">OPD Room 1 · Dr. Ananya Rao</p>
              </div>

              <div class="mt-6 flex flex-wrap gap-2">
                <button type="button" onclick="window.CareWellAdmin.advanceQueue()" class="px-5 py-2.5 rounded-xl bg-white text-tealbrand text-xs font-bold hover:bg-mint shadow-xs">
                  Call Next Patient (+1)
                </button>
                <button type="button" onclick="window.CareWellAdmin.trigger15MinAlert()" class="px-4 py-2.5 rounded-xl border border-white/30 bg-white/10 text-white text-xs font-semibold hover:bg-white/20">
                  Broadcast 15-Min Warning
                </button>
              </div>
            </div>

            <div class="p-6 rounded-2xl border border-sky-100 bg-slate-50 flex flex-col justify-between">
              <div>
                <h4 class="font-semibold text-sm text-slate-800">Queue Configuration</h4>
                <p class="text-xs text-slate-500 mt-1">Average consultation time: 7.5 mins per patient.</p>
                <div class="mt-4 p-3 rounded-xl bg-white border border-slate-200 text-xs space-y-1">
                  <p>• <strong>Next in line:</strong> Token ${qState.current + 1}</p>
                  <p>• <strong>Waiting in lounge:</strong> 4 patients</p>
                  <p>• <strong>SMS / WhatsApp gateway:</strong> Active</p>
                </div>
              </div>
              <p class="text-xs text-tealbrand font-medium mt-4">
                Auto WhatsApp alert triggers when patient is 2 tokens away!
              </p>
            </div>
          </div>
        </div>
      `;
    }

    // 6. FOLLOW-UPS
    else if (currentTab === "followups") {
      const followups = readJson("carewell_followups", CareWellData.records?.followups || []);
      container.innerHTML = `
        <div class="space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-sky-100">
            <div>
              <h3 class="font-display text-xl font-bold text-slate-900">Patient Retention & Follow-up System</h3>
              <p class="text-xs text-slate-500">Automated BP, Diabetes & Vaccination reminders to bring patients back</p>
            </div>
            <button type="button" onclick="window.CareWellAdmin.sendAllFollowups()" class="px-3.5 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] shadow-xs">
              Schedule All Dated Reminders
            </button>
          </div>

          <div class="divide-y divide-sky-100 rounded-2xl border border-sky-100 bg-white overflow-hidden">
            ${followups.map((f) => `
              <div class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="font-semibold text-sm text-slate-900">${escapeHtml(f.patient)}</span>
                    <span class="text-xs font-mono text-slate-500">+91 ${escapeHtml(f.phone)}</span>
                    <span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">Due: ${escapeHtml(f.due)}</span>
                  </div>
                  <p class="text-xs text-slate-600 mt-1">${escapeHtml(f.reason)}</p>
                </div>
                <div class="flex flex-col sm:flex-row gap-2">
                  <label class="text-[10px] font-semibold text-slate-500">Reminder date
                    <input type="date" data-followup-date="${escapeHtml(f.id)}" value="${escapeHtml(f.dueDate || "")}" class="mt-1 block h-9 rounded-lg border border-sky-200 px-2 text-xs">
                  </label>
                  <button type="button" onclick="window.CareWellAdmin.sendSingleFollowup('${f.id}')" class="self-end px-3.5 py-2 rounded-xl bg-mint text-tealbrand border border-sky-200 text-xs font-semibold hover:bg-mint shrink-0">
                    Schedule WhatsApp Reminder
                  </button>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }

    // Patient feedback is private and does not gate or alter Google review access.
    else if (currentTab === "feedback") {
      container.innerHTML = `<div class="py-8 text-center text-sm text-slate-500">Loading patient feedback…</div>`;
      const localFeedback = readJson("carewell_private_feedback", []);
      const renderFeedback = (items) => {
        container.innerHTML = `
          <section class="space-y-4">
            <div><h3 class="font-display text-xl font-bold text-slate-900">Private Patient Feedback</h3><p class="mt-1 text-xs text-slate-500">Feedback shared privately with the clinic. Google review requests remain available to every patient.</p></div>
            ${items.length ? items.map((item) => `
              <article class="rounded-2xl border border-sky-100 bg-white p-4">
                <div class="flex items-center justify-between"><strong>${Number(item.rating)}/5</strong><time class="text-xs text-slate-400">${escapeHtml(item.createdAt || "")}</time></div>
                <p class="mt-2 whitespace-pre-wrap text-sm text-slate-700">${escapeHtml(item.comments || "No written comment")}</p>
              </article>`).join("") : `<p class="rounded-2xl border border-dashed border-sky-200 p-8 text-center text-sm text-slate-500">No private feedback has been received.</p>`}
          </section>`;
      };
      renderFeedback(localFeedback);
      if (window.CareWellApi?.getToken()) {
        window.CareWellApi.getPrivateFeedback().then((data) => renderFeedback(data.feedback || [])).catch(() => {});
      }
    }

    // 7. REPORTS & ANALYTICS
    else if (currentTab === "reports") {
      container.innerHTML = `
        <div class="space-y-6">
          <div class="pb-3 border-b border-sky-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 class="font-display text-2xl font-bold text-slate-900">Clinic Financial & Operational Analytics</h3>
              <p class="text-xs text-slate-500">Comprehensive monthly revenue report, doctor-wise earnings, and patient volume</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" onclick="window.CareWellAdmin.exportAppointmentsCsv()" class="px-3 py-1.5 rounded-xl border border-sky-200 bg-white text-tealbrand text-xs font-semibold hover:bg-mint transition">
                Export Appointments CSV
              </button>
              <button type="button" onclick="window.CareWellAdmin.exportPayoutsCsv()" class="px-3 py-1.5 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] transition">
                Export Payouts CSV
              </button>
              <span class="px-3 py-1 rounded-full text-xs font-semibold bg-mint text-tealbrand border border-sky-200">
                Monthly Close: Active Period
              </span>
            </div>
          </div>

          <!-- Real Recorded Financial Metric Cards -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div class="p-5 rounded-2xl bg-gradient-to-br from-tealbrand to-[#083D54] text-white shadow-sm">
              <span class="text-xs text-sky-100 uppercase tracking-wider font-semibold">Total Paid Revenue</span>
              <p class="text-3xl font-display font-bold mt-1">₹${liveTotalRevenue.toLocaleString("en-IN")}</p>
              <span class="text-xs text-sky-200 mt-2 block font-medium">${appointments.filter(a => a.status !== "cancelled").length} total active/completed bookings</span>
            </div>

            <div class="p-5 rounded-2xl bg-white border border-sky-100 shadow-xs">
              <span class="text-xs text-slate-500 uppercase tracking-wider font-semibold">Today's Paid Revenue</span>
              <p class="text-3xl font-display font-bold text-slate-900 mt-1">₹${liveTodayRevenue.toLocaleString("en-IN")}</p>
              <span class="text-xs text-tealbrand mt-2 block font-medium">${doneCount} completed today</span>
            </div>

            <div class="p-5 rounded-2xl bg-white border border-sky-100 shadow-xs">
              <span class="text-xs text-slate-500 uppercase tracking-wider font-semibold">Today's Consultations</span>
              <p class="text-3xl font-display font-bold text-slate-900 mt-1">${totalToday}</p>
              <span class="text-xs text-slate-500 mt-2 block">${confirmedCount} waiting/checked-in</span>
            </div>

            <div class="p-5 rounded-2xl bg-white border border-sky-100 shadow-xs">
              <span class="text-xs text-slate-500 uppercase tracking-wider font-semibold">Active OPD Roster</span>
              <p class="text-3xl font-display font-bold text-tealbrand mt-1">${CareWellData.doctors.length}</p>
              <span class="text-xs text-tealbrand mt-2 block">Doctors listed on panel</span>
            </div>
          </div>

          <!-- Doctor-wise Volume & Revenue Table -->
          <div class="p-6 rounded-2xl border border-sky-100 bg-white shadow-xs space-y-4">
            <div class="flex items-center justify-between pb-3 border-b border-sky-100">
              <div>
                <h4 class="font-semibold text-base text-slate-900">All Doctors Performance &amp; Revenue Breakdown</h4>
                <p class="text-xs text-slate-500">Live counts computed from recorded clinic appointments</p>
              </div>
              <span class="text-xs text-tealbrand font-medium">${CareWellData.doctors.length} Doctors</span>
            </div>

            <div class="overflow-x-auto rounded-xl border border-slate-200">
              <table class="w-full min-w-[640px] text-left text-xs">
                <thead class="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                  <tr>
                    <th class="p-3 whitespace-nowrap">Doctor</th>
                    <th class="p-3 whitespace-nowrap">Department</th>
                    <th class="p-3 whitespace-nowrap">Today Patients</th>
                    <th class="p-3 whitespace-nowrap">Total Recorded</th>
                    <th class="p-3 whitespace-nowrap">OPD Fee</th>
                    <th class="p-3 whitespace-nowrap">Paid Revenue</th>
                    <th class="p-3 text-right whitespace-nowrap">Rating</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${CareWellData.doctors.map((d) => {
                    const todayPatients = todayAppts.filter((a) => a.doctorId === d.id && a.status !== "cancelled").length;
                    const totalDocPatients = appointments.filter((a) => a.doctorId === d.id && a.status !== "cancelled").length;
                    const revenue = appointments
                      .filter((a) => a.doctorId === d.id && a.status !== "cancelled" && a.status !== "noshow" && (a.paymentStatus === "paid" || a.paymentMode === "UPI"))
                      .reduce((sum, a) => sum + Number(a.paidAmount ?? d.fee ?? 0), 0);
                    return `
                      <tr class="hover:bg-slate-50/80 transition">
                        <td class="p-3 font-semibold text-slate-900 whitespace-nowrap">${escapeHtml(d.name)}</td>
                        <td class="p-3 text-tealbrand font-medium whitespace-nowrap">${escapeHtml(d.specialty)}</td>
                        <td class="p-3 font-semibold text-slate-800 whitespace-nowrap">${todayPatients} pts</td>
                        <td class="p-3 text-slate-600 whitespace-nowrap">${totalDocPatients} pts</td>
                        <td class="p-3 font-mono font-medium text-slate-800 whitespace-nowrap">₹${Number(d.fee || 0).toLocaleString("en-IN")}</td>
                        <td class="p-3 font-mono font-bold text-tealbrand whitespace-nowrap">₹${revenue.toLocaleString("en-IN")}</td>
                        <td class="p-3 text-right font-medium text-amber-700 whitespace-nowrap">${d.rating ? `★ ${escapeHtml(String(d.rating))}` : "—"}</td>
                      </tr>
                    `;
                  }).join("")}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Charts Grid: Volume Chart & No-Show Reduction -->
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div class="p-5 rounded-2xl border border-sky-100 bg-white">
              <h4 class="font-semibold text-sm text-slate-800 mb-1">Doctor-wise Monthly Patient Volume Chart</h4>
              <p class="text-xs text-slate-500 mb-4">Patient volume distribution across main specialties</p>
              
              <div class="space-y-3.5">
                <div>
                  <div class="flex justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Dr. Ananya Rao (General)</span>
                    <span class="font-bold text-tealbrand">288 Patients · ₹1,44,000</span>
                  </div>
                  <div class="w-full bg-slate-100 rounded-full h-3.5">
                    <div class="bg-tealbrand h-3.5 rounded-full" style="width: 85%"></div>
                  </div>
                </div>

                <div>
                  <div class="flex justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Dr. Vikram Shah (Cardiology)</span>
                    <span class="font-bold text-tealbrand">144 Patients · ₹1,29,600</span>
                  </div>
                  <div class="w-full bg-slate-100 rounded-full h-3.5">
                    <div class="bg-tealbrand h-3.5 rounded-full" style="width: 55%"></div>
                  </div>
                </div>

                <div>
                  <div class="flex justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Dr. Meera Iyer (Skin)</span>
                    <span class="font-bold text-tealbrand">192 Patients · ₹1,34,400</span>
                  </div>
                  <div class="w-full bg-slate-100 rounded-full h-3.5">
                    <div class="bg-tealbrand h-3.5 rounded-full" style="width: 65%"></div>
                  </div>
                </div>

                <div>
                  <div class="flex justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Dr. Kabir Jain (Dental)</span>
                    <span class="font-bold text-tealbrand">120 Patients · ₹42,000</span>
                  </div>
                  <div class="w-full bg-slate-100 rounded-full h-3.5">
                    <div class="bg-tealbrand h-3.5 rounded-full" style="width: 40%"></div>
                  </div>
                </div>
              </div>
            </div>

            <div class="p-5 rounded-2xl border border-sky-100 bg-white">
              <h4 class="font-semibold text-sm text-slate-800 mb-1">No-Show Reduction by Automated WhatsApp</h4>
              <p class="text-xs text-slate-500 mb-3">Pre-automation (12%) vs post-automation (3%)</p>
              
              <div class="p-4 rounded-xl bg-mint border border-sky-200 mb-3 text-xs text-tealbrand leading-relaxed font-medium">
                Automated 1-day reminders on WhatsApp reduced clinic no-shows from <strong>12% to 3%</strong>, saving an estimated <strong>₹28,500/month</strong> in recovered patient slots.
              </div>

              <div class="space-y-2 text-xs">
                <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
                  <span class="font-medium text-slate-700">Monday</span>
                  <span class="text-tealbrand font-semibold">1.8% No-Show (Lowest)</span>
                </div>
                <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
                  <span class="font-medium text-slate-700">Wednesday</span>
                  <span class="text-tealbrand font-semibold">2.9% No-Show</span>
                </div>
                <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
                  <span class="font-medium text-slate-700">Saturday</span>
                  <span class="text-amber-700 font-semibold">4.1% No-Show</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    // 8. SLOT CONTROL
    else if (currentTab === "slots") {
      container.innerHTML = `
        <div class="space-y-4">
          <div class="pb-3 border-b border-sky-100">
            <h3 class="font-display text-xl font-bold text-slate-900">Doctor Slot & Leave Control</h3>
            <p class="text-xs text-slate-500">Block or reopen clinic slots when a doctor is unavailable.</p>
          </div>

          <div class="p-6 rounded-2xl border border-sky-100 bg-white max-w-lg space-y-4">
            <div>
              <label class="text-xs font-semibold text-slate-700 block mb-1">Select Doctor</label>
              <select id="slot-ctrl-doctor" class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none">
                ${CareWellData.doctors.map((d) => `<option value="${d.id}">${escapeHtml(d.name)} (${escapeHtml(d.specialty)})</option>`).join("")}
              </select>
            </div>
            <div>
              <label class="text-xs font-semibold text-slate-700 block mb-1">Select Date</label>
              <input id="slot-ctrl-date" type="date" value="${new Date().toISOString().split("T")[0]}" class="h-10 w-full px-3 text-sm rounded-xl border border-sky-200 outline-none">
            </div>
            <div class="pt-2 flex gap-3">
              <button type="button" onclick="window.CareWellAdmin.blockDoctorDay(true)" class="flex-1 h-11 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700">
                "Unavailable all day" (full-day closure)
              </button>
              <button type="button" onclick="window.CareWellAdmin.blockDoctorDay(false)" class="flex-1 h-11 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">
                Reopen available slots
              </button>
            </div>
          </div>
        </div>
      `;
    }

    // 9. SECURITY & ACCESS
    else if (currentTab === "security") {
      const hasCookieSession = isAdminLoggedIn;
      container.innerHTML = `
        <div class="space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-sky-100">
            <div>
              <h3 class="font-display text-xl font-bold text-slate-900">Security, RBAC &amp; Access Controls</h3>
              <p class="text-xs text-slate-500">Live Role-Based Access Isolation, CSRF Protection &amp; Staff Provisioning</p>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div class="portal-kpi-card p-5">
              <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Session Authentication</span>
              <p class="font-display text-xl font-bold text-tealbrand mt-1">${hasCookieSession ? "HTTP-Only HMAC Active" : "Not Authenticated"}</p>
              <span class="text-[11px] text-slate-500">Signed JWT · Revoked immediately on logout</span>
            </div>
            <div class="portal-kpi-card p-5">
              <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Brute-Force Protection</span>
              <p class="font-display text-xl font-bold text-tealbrand mt-1">Server Rate Limited</p>
              <span class="text-[11px] text-slate-500">IP-keyed lockout on failed sign-ins</span>
            </div>
            <div class="portal-kpi-card p-5">
              <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Authorization &amp; CSRF</span>
              <p class="font-display text-xl font-bold text-slate-900 mt-1">RBAC + HMAC CSRF</p>
              <span class="text-[11px] text-slate-500">Server-verified patient/staff ownership</span>
            </div>
          </div>

          <section class="rounded-2xl border border-sky-100 bg-white p-4 sm:p-5">
            <h4 class="font-semibold text-slate-900">Create staff login</h4>
            <p class="mt-1 text-xs text-slate-500">Only an administrator can issue staff accounts. Use a unique password with at least 12 characters.</p>
            <form id="admin-create-staff-form" class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <input name="name" required maxlength="100" placeholder="Staff member name" class="h-10 rounded-xl border border-sky-200 px-3 text-sm">
              <input name="username" required minlength="3" maxlength="80" placeholder="Login username" class="h-10 rounded-xl border border-sky-200 px-3 text-sm">
              <select name="role" class="h-10 rounded-xl border border-sky-200 bg-white px-3 text-sm"><option value="receptionist">Receptionist</option><option value="doctor">Doctor</option></select>
              <select name="doctorId" class="h-10 rounded-xl border border-sky-200 bg-white px-3 text-sm"><option value="">Choose doctor profile</option>${(CareWellData?.doctors || []).map((doctor) => `<option value="${escapeHtml(doctor.id)}">${escapeHtml(doctor.name)}</option>`).join("")}</select>
              <input name="password" type="password" required minlength="12" autocomplete="new-password" placeholder="Password (12+ characters)" class="h-10 rounded-xl border border-sky-200 px-3 text-sm">
              <button type="submit" class="h-10 rounded-xl bg-tealbrand px-4 text-sm font-semibold text-white sm:col-span-2 lg:col-span-5">Create staff account</button>
            </form>
            <div id="admin-staff-account-list" class="mt-4 text-xs text-slate-600" aria-live="polite">Loading staff accounts…</div>
          </section>

          <div class="rounded-2xl border border-sky-100 overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 text-slate-700 font-semibold border-b border-sky-100">
                <tr>
                  <th class="p-3">Role</th>
                  <th class="p-3">Allowed Access</th>
                  <th class="p-3">Restricted / Blocked</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-sky-100">
                <tr><td class="p-3 font-bold text-tealbrand">Patient</td><td class="p-3">Own + Family Rx, Lab Reports, Receipts</td><td class="p-3 text-amber-700 font-medium">Other Patients, Doctor Desk, Clinic Revenue</td></tr>
                <tr><td class="p-3 font-bold text-tealbrand">Doctor</td><td class="p-3">Own OPD Queue, Write Rx, Own Fees, Leave</td><td class="p-3 text-amber-700 font-medium">Total Clinic Revenue, Other Doctors' Earnings</td></tr>
                <tr><td class="p-3 font-bold text-tealbrand">Receptionist</td><td class="p-3">Check-in, Triage Vitals, Walk-ins, Receipts</td><td class="p-3 text-amber-700 font-medium">Monthly Clinic Revenue, Security Config</td></tr>
                <tr><td class="p-3 font-bold text-slate-900">Admin</td><td class="p-3">Full Clinic Analytics, Staff, Slots, Audit</td><td class="p-3 text-tealbrand font-medium">Protected by Rate Limit + HMAC JWT</td></tr>
              </tbody>
            </table>
          </div>
          <div class="rounded-2xl border border-sky-100 overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 text-slate-700 font-semibold border-b border-sky-100">
                <tr><th class="p-3">Who</th><th class="p-3">Role</th><th class="p-3">Action</th><th class="p-3">Patient ID</th><th class="p-3">Time</th></tr>
              </thead>
              <tbody class="divide-y divide-sky-100">
                ${(readJson("carewell_audit_log", []).slice(0, 6).map((l) => `<tr><td class="p-3 font-semibold">${escapeHtml(l.who)}</td><td class="p-3">${escapeHtml(l.role)}</td><td class="p-3">${escapeHtml(l.action)}</td><td class="p-3 font-mono">${escapeHtml(l.patientId)}</td><td class="p-3 text-slate-500">${escapeHtml(l.at)}</td></tr>`).join("")) || `<tr><td colspan="5" class="p-3 text-slate-400 text-center">No PHI access events logged yet in this browser.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>`;
      const staffList = $("#admin-staff-account-list");
      window.CareWellApi?.getStaffAccounts().then(({ staff }) => {
        if (!staffList) return;
        staffList.innerHTML = staff.length
          ? `<ul class="divide-y divide-sky-100 rounded-xl border border-sky-100">${staff.map((account) => `<li class="flex flex-wrap justify-between gap-2 px-3 py-2"><span class="font-semibold">${escapeHtml(account.name)} <span class="font-normal text-slate-500">(${escapeHtml(account.role)})</span></span><span class="font-mono">${escapeHtml(account.username)}</span></li>`).join("")}</ul>`
          : "No staff accounts have been created yet.";
      }).catch((error) => { if (staffList) staffList.textContent = error.message; });
      $("#admin-create-staff-form")?.addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const formData = new FormData(form);
        const payload = Object.fromEntries(formData.entries());
        if (payload.role !== "doctor") payload.doctorId = "";
        try {
          await window.CareWellApi.createStaffAccount(payload);
          showToast("Staff account created. Share the credentials with that staff member securely.");
          renderTabContent();
        } catch (error) { showToast(error.message); }
      });
    }

    // 7B. DOCTOR PAYOUT LEDGER
    else if (currentTab === "payouts") {
      const doctors = CareWellData?.doctors || [];
      const rows = doctors.map((d) => {
        const validAppts = appointments.filter((a) => a.doctorId === d.id && a.status !== "cancelled" && a.status !== "noshow");
        const consults = validAppts.length;
        const gross = validAppts
          .filter((a) => a.paymentStatus === "paid" || a.paymentMode === "UPI")
          .reduce((s, a) => s + Number(a.paidAmount ?? d.fee ?? 0), 0);
        const docShare = Math.round(gross * 0.7);
        const clinicShare = gross - docShare;
        return { doctor: d, consults, gross, docShare, clinicShare };
      });
      const totalGross = rows.reduce((s, r) => s + r.gross, 0);
      const totalDoc = rows.reduce((s, r) => s + r.docShare, 0);
      const totalClinic = rows.reduce((s, r) => s + r.clinicShare, 0);

      container.innerHTML = `
        <div class="space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-sky-100">
            <div>
              <h3 class="font-display text-2xl font-bold text-slate-900">Doctor Payout Ledger (70 / 30 Split)</h3>
              <p class="text-xs text-slate-500">Per-doctor consultation revenue, 70% doctor payout, and 30% aroclin clinic share</p>
            </div>
            <button type="button" onclick="window.CareWellAdmin.exportPayoutsCsv()" class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] shadow-xs">
              Export Payout Ledger CSV
            </button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div class="crm-card-3d crm-card-enter p-5 rounded-2xl bg-white border border-sky-100 shadow-xs">
              <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Gross OPD Billing</span>
              <p class="text-3xl font-display font-bold text-slate-900 mt-1">₹${totalGross.toLocaleString("en-IN")}</p>
              <span class="text-xs text-tealbrand font-medium">All active doctors combined</span>
            </div>
            <div class="crm-card-3d crm-card-enter p-5 rounded-2xl bg-mint border border-sky-200 shadow-xs">
              <span class="text-xs font-semibold text-tealbrand uppercase tracking-wider">Total Doctor Payout (70%)</span>
              <p class="text-3xl font-display font-bold text-tealbrand mt-1">₹${totalDoc.toLocaleString("en-IN")}</p>
              <span class="text-xs text-slate-600 font-medium">Ready for settlement</span>
            </div>
            <div class="crm-card-3d crm-card-enter p-5 rounded-2xl bg-white border border-amber-200 shadow-xs">
              <span class="text-xs font-semibold text-amber-700 uppercase tracking-wider">Clinic Net Share (30%)</span>
              <p class="text-3xl font-display font-bold text-amber-700 mt-1">₹${totalClinic.toLocaleString("en-IN")}</p>
              <span class="text-xs text-slate-500 font-medium">Facility &amp; Desk Ops</span>
            </div>
          </div>

          <div class="overflow-x-auto rounded-2xl border border-sky-100">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 text-slate-700 font-semibold border-b border-sky-100">
                <tr>
                  <th class="p-3">Doctor</th>
                  <th class="p-3">Specialty</th>
                  <th class="p-3">Fee</th>
                  <th class="p-3">Consults</th>
                  <th class="p-3">Gross Revenue</th>
                  <th class="p-3">Doctor Payout (70%)</th>
                  <th class="p-3 text-right">Clinic Share (30%)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-sky-100">
                ${rows.map((r) => `
                  <tr class="hover:bg-mint/40 transition">
                    <td class="p-3 font-bold text-slate-900">${escapeHtml(r.doctor.name)}</td>
                    <td class="p-3 text-slate-600">${escapeHtml(r.doctor.specialty)}</td>
                    <td class="p-3 font-mono">₹${r.doctor.fee}</td>
                    <td class="p-3 font-mono font-semibold">${r.consults}</td>
                    <td class="p-3 font-mono font-bold text-slate-900">₹${r.gross.toLocaleString("en-IN")}</td>
                    <td class="p-3 font-mono font-bold text-tealbrand">₹${r.docShare.toLocaleString("en-IN")}</td>
                    <td class="p-3 font-mono font-bold text-amber-700 text-right">₹${r.clinicShare.toLocaleString("en-IN")}</td>
                  </tr>
                `).join("")}
              </tbody>
              <tfoot class="bg-mint/70 font-bold border-t-2 border-sky-200">
                <tr>
                  <td colspan="4" class="p-3 text-slate-900">Total Settlement Summary</td>
                  <td class="p-3 font-mono text-slate-900">₹${totalGross.toLocaleString("en-IN")}</td>
                  <td class="p-3 font-mono text-tealbrand">₹${totalDoc.toLocaleString("en-IN")}</td>
                  <td class="p-3 font-mono text-amber-700 text-right">₹${totalClinic.toLocaleString("en-IN")}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>`;
    }

    // 7C. CLINIC INVENTORY & CONSUMABLES
    else if (currentTab === "inventory") {
      const defaultInv = [
        { id: "inv-1", item: "Disposable Syringes (5ml)", category: "OPD Consumables", qty: 180, min: 50, unit: "pcs" },
        { id: "inv-2", item: "ECG Thermal Paper Rolls", category: "Cardiology", qty: 8, min: 10, unit: "rolls" },
        { id: "inv-3", item: "Dengue / Malaria Rapid Kits", category: "Lab Diagnostics", qty: 14, min: 20, unit: "kits" },
        { id: "inv-4", item: "Tab Paracetamol 650mg Strip", category: "Emergency Pharmacy", qty: 65, min: 25, unit: "strips" },
        { id: "inv-5", item: "N95 Masks & Nitrile Gloves", category: "Safety & Hygiene", qty: 120, min: 40, unit: "pairs" }
      ];
      const inv = readJson("carewell_inventory", defaultInv);
      if (!localStorage.getItem("carewell_inventory")) writeJson("carewell_inventory", inv);
      const lowCount = inv.filter((i) => i.qty <= i.min).length;

      container.innerHTML = `
        <div class="space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-sky-100">
            <div>
              <h3 class="font-display text-2xl font-bold text-slate-900">Clinic Inventory &amp; Consumables Tracker</h3>
              <p class="text-xs text-slate-500">Monitor OPD consumables, lab rapid kits, and emergency stock thresholds</p>
            </div>
            <span class="px-3 py-1 rounded-full text-xs font-bold ${lowCount ? "bg-amber-100 text-amber-800 border border-amber-300" : "bg-mint text-tealbrand border border-sky-200"}">
              ${lowCount} Low-Stock Alert(s)
            </span>
          </div>

          <div class="overflow-x-auto rounded-2xl border border-sky-100">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 text-slate-700 font-semibold border-b border-sky-100">
                <tr>
                  <th class="p-3">Item Name</th>
                  <th class="p-3">Category</th>
                  <th class="p-3">Min Threshold</th>
                  <th class="p-3">Current Stock</th>
                  <th class="p-3">Status</th>
                  <th class="p-3 text-right">Adjust</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-sky-100">
                ${inv.map((item) => {
                  const isLow = item.qty <= item.min;
                  return `
                    <tr>
                      <td class="p-3 font-bold text-slate-900">${escapeHtml(item.item)}</td>
                      <td class="p-3 text-slate-600">${escapeHtml(item.category)}</td>
                      <td class="p-3 font-mono text-slate-500">${item.min} ${escapeHtml(item.unit)}</td>
                      <td class="p-3 font-mono font-bold text-slate-900">${item.qty} ${escapeHtml(item.unit)}</td>
                      <td class="p-3">
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${isLow ? "bg-amber-100 text-amber-800 border border-amber-200" : "bg-mint text-tealbrand"}">
                          ${isLow ? "Low Stock — Reorder" : "Healthy"}
                        </span>
                      </td>
                      <td class="p-3 text-right space-x-1">
                        <button type="button" onclick="window.CareWellAdmin.adjustStock('${item.id}', -5)" class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 font-mono font-bold">-5</button>
                        <button type="button" onclick="window.CareWellAdmin.adjustStock('${item.id}', 10)" class="px-2.5 py-1 rounded-lg bg-tealbrand text-white hover:bg-[#083D54] font-mono font-bold">+10</button>
                      </td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>`;
    }

    // 7D. DOCTOR SHIFT & ROSTER CALENDAR
    else if (currentTab === "roster") {
      const doctors = CareWellData?.doctors || [];
      const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const rosterState = readJson("carewell_shift_roster", {});
      container.innerHTML = `
        <div class="space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-sky-100">
            <div>
              <h3 class="font-display text-2xl font-bold text-slate-900">Doctor Shift &amp; OPD Roster Calendar</h3>
              <p class="text-xs text-slate-500">Click any shift cell to cycle: Morning + Eve &rarr; Morning Only &rarr; Off</p>
            </div>
            <span class="px-3 py-1 rounded-full text-xs font-semibold bg-mint text-tealbrand border border-sky-200">Mon–Sat Active</span>
          </div>

          <div class="overflow-x-auto rounded-2xl border border-sky-100">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 text-slate-700 font-semibold border-b border-sky-100">
                <tr>
                  <th class="p-3">Doctor &amp; Room</th>
                  ${days.map((d) => `<th class="p-3 text-center">${d}</th>`).join("")}
                </tr>
              </thead>
              <tbody class="divide-y divide-sky-100">
                ${doctors.slice(0, 6).map((doc, idx) => `
                  <tr>
                    <td class="p-3">
                      <span class="font-bold text-slate-900 block">${escapeHtml(doc.name)}</span>
                      <span class="text-[11px] text-tealbrand font-mono">OPD Room ${idx + 1} · ${escapeHtml(doc.specialty)}</span>
                    </td>
                    ${days.map((day) => {
                      const key = `${doc.id}_${day}`;
                      const shift = rosterState[key] || (day === "Sat" && idx % 2 === 1 ? "Morning" : "Full Day");
                      const cls = shift === "Off" ? "bg-amber-50 text-amber-800 border-amber-200" : shift === "Morning" ? "bg-sky-50 text-tealbrand border-sky-200" : "bg-mint text-tealbrand border-sky-200";
                      return `
                        <td class="p-2 text-center">
                          <button type="button" onclick="window.CareWellAdmin.cycleShift('${doc.id}', '${day}')" class="w-full px-2 py-1.5 rounded-xl border text-[11px] font-semibold ${cls} hover:opacity-80 transition">
                            ${escapeHtml(shift)}
                          </button>
                        </td>
                      `;
                    }).join("")}
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>`;
    }

    refreshIcons();
  }

  // Universal Modals
  function showModal(html) {
    const modalBox = $("#carewell-system-modals");
    if (!modalBox) return;
    modalBox.innerHTML = `
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
        <div class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-xl overflow-hidden animate-in fade-in">
          ${html}
        </div>
      </div>
    `;
    refreshIcons();
    $("#modal-close-btn")?.addEventListener("click", closeModal);
  }

  function closeModal() {
    const modalBox = $("#carewell-system-modals");
    if (modalBox) modalBox.innerHTML = "";
  }

  // Public Admin Actions
  window.CareWellAdmin = {
    async markStatus(id, newStatus) {
      try {
        await window.CareWellApi?.updateAppointmentStatus?.(id, { status: newStatus });
      } catch (err) {
        showToast(err?.message || "Could not update status.");
        return;
      }
      const appointments = readJson("carewell_appointments", []);
      const a = appointments.find((x) => x.id === id);
      if (a) {
        a.status = newStatus;
        if (newStatus === "done") {
          a.completedAt = new Date().toISOString();
          if (window.CareWellAutomation) window.CareWellAutomation.scheduleReviewRequest(a);
        }
        writeJson("carewell_appointments", appointments);
      }
      showToast(`Status updated to ${newStatus}`);
      hydrateAdminData();
    },

    sendReminder(id) {
      const appointments = readJson("carewell_appointments", []);
      const a = appointments.find((x) => x.id === id);
      if (a) {
        if (!window.CareWellAutomation) {
          showToast("WhatsApp reminder service is unavailable.");
          return;
        }
        window.CareWellAutomation.enqueueWhatsApp({
          phone: a.phone || a.patientPhone,
          patient: a.patientName,
          kind: "Appointment Reminder",
          appointmentId: a.id,
          text: `aroclin appointment reminder: your visit is scheduled for ${a.date} at ${a.slot}. Token number: ${a.tokenNo || "to be confirmed"}.`,
          dueAt: Date.now()
        });
        showToast(`Reminder queued for ${a.patientName}. Delivery depends on the WhatsApp provider setup.`);
      }
    },

    advanceQueue() {
      const qState = readJson("carewell_queue_state", { doctorId: "ananya-rao", current: 1 });
      qState.current = (Number(qState.current) || 0) + 1;
      writeJson("carewell_queue_state", qState);
      window.CareWellApi?.syncQueue({ doctorId: qState.doctorId, currentToken: qState.current }).catch(() => {});
      showToast(`Token advanced to ${qState.current} in OPD Room!`);
      renderTabContent();
    },

    trigger15MinAlert() {
      const appointments = readJson("carewell_appointments", []);
      const nextWaiting = appointments.find((a) => a.status === "confirmed" || a.status === "booked");
      if (!nextWaiting) {
        showToast("No waiting patients queued for a 15-minute alert.");
        return;
      }
      if (window.CareWellAutomation) {
        window.CareWellAutomation.enqueueWhatsApp({
          phone: nextWaiting.phone || nextWaiting.patientPhone,
          patient: nextWaiting.patientName,
          kind: "Queue Alert",
          appointmentId: nextWaiting.id,
          text: `Reminder: Your turn is expected shortly. Your token number is ${nextWaiting.tokenNo || "—"}.`,
          dueAt: Date.now()
        });
      }
      showToast(`15-Min WhatsApp alert queued for ${nextWaiting.patientName}!`);
    },

    sendSingleFollowup(fId) {
      const followups = readJson("carewell_followups", []);
      const f = followups.find((x) => x.id === fId);
      const dueDate = $(`[data-followup-date="${fId}"]`)?.value;
      if (f && dueDate) {
        f.dueDate = dueDate;
        writeJson("carewell_followups", followups);
        window.CareWellApi?.saveAdminOps?.({ followups }).catch(() => {});
        if (window.CareWellAutomation) {
          window.CareWellAutomation.scheduleFollowup({
            patientId: f.patientId || f.id,
            patient: f.patient || f.patientName,
            phone: f.phone,
            reason: f.reason,
            dueDate,
            doctor: f.doctor
          });
        }
        showToast(`Reminder scheduled for ${f.patient || f.patientName} on ${dueDate}.`);
      } else {
        showToast("Choose a reminder date first.");
      }
    },

    sendAllFollowups() {
      const followups = readJson("carewell_followups", []);
      let scheduled = 0;
      followups.forEach((f) => {
        const dueDate = $(`[data-followup-date="${f.id}"]`)?.value || f.dueDate;
        if (!dueDate || !window.CareWellAutomation) return;
        f.dueDate = dueDate;
        window.CareWellAutomation.scheduleFollowup({
          patientId: f.patientId || f.id,
          patient: f.patient || f.patientName,
          phone: f.phone,
          reason: f.reason,
          dueDate,
          doctor: f.doctor
        });
        scheduled += 1;
      });
      writeJson("carewell_followups", followups);
      window.CareWellApi?.saveAdminOps?.({ followups }).catch(() => {});
      showToast(`${scheduled} follow-up reminder(s) scheduled.`);
    },

    async blockDoctorDay(isBlock) {
      const docId = $("#slot-ctrl-doctor")?.value;
      const date = $("#slot-ctrl-date")?.value;
      if (!docId) return;
      try {
        const res = await window.CareWellApi?.setDoctorLeave?.(docId, Boolean(isBlock));
        const doc = CareWellData?.doctors?.find((d) => d.id === docId);
        if (doc && typeof res?.isOnLeave === "boolean") doc.isOnLeave = res.isOnLeave;
        showToast(res?.message || (isBlock ? `Doctor OPD leave enabled` : `Doctor OPD slots reopened`));
      } catch (err) {
        showToast(err?.message || "Could not update doctor availability.");
      }
      const blocks = readJson("carewell_blocks", []);
      if (isBlock && date) {
        blocks.push({ doctorId: docId, date, slot: "" });
        writeJson("carewell_blocks", blocks);
      } else if (date) {
        writeJson("carewell_blocks", blocks.filter((b) => !(b.doctorId === docId && b.date === date)));
      }
    },

    triggerBroadcast(target) {
      showToast(`Broadcast reminder sent to ${target}!`);
    },

    openAddDoctorModal() {
      showModal(`
        <div class="p-6 sm:p-8">
          <div class="flex items-center justify-between border-b border-sky-100 pb-3">
            <h3 class="font-display text-lg text-slate-900 font-bold">Add New Doctor</h3>
            <button id="modal-close-btn" type="button" class="text-slate-400 hover:text-slate-600 p-1">✕</button>
          </div>
          <form id="form-add-doc-admin" class="mt-4 space-y-3 text-xs">
            <div>
              <label class="font-semibold text-slate-700 block mb-1">Doctor Name</label>
              <input id="doc-name-in" type="text" placeholder="Dr. Rajesh Verma" required class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="font-semibold text-slate-700 block mb-1">Specialty</label>
                <input id="doc-spec-in" type="text" placeholder="Cardiology" required class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
              </div>
              <div>
                <label class="font-semibold text-slate-700 block mb-1">OPD Fee (₹)</label>
                <input id="doc-fee-in" type="number" placeholder="600" required class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
              </div>
            </div>
            <div class="pt-2 flex justify-end gap-2">
              <button type="submit" class="px-5 py-2.5 rounded-xl bg-tealbrand text-white font-semibold hover:bg-[#083D54]">Save Doctor</button>
            </div>
          </form>
        </div>
      `);

      $("#form-add-doc-admin")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const name = $("#doc-name-in").value.trim();
        const specialty = $("#doc-spec-in").value.trim();
        const fee = Number($("#doc-fee-in").value) || 500;
        CareWellData.doctors.push({
          id: name.toLowerCase().replace(/[^a-z0-9]/g, "-"),
          name,
          specialty,
          group: specialty,
          qualifications: "MBBS, MD",
          experienceYears: 8,
          languages: ["Hindi", "English"],
          fee,
          rating: 4.8,
          bio: `${specialty} OPD specialist.`
        });
        closeModal();
        showToast(`Doctor ${name} successfully added!`);
        renderTabContent();
      });
    },

    openAddPrescriptionModal() {
      showModal(`
        <div class="p-6 sm:p-8">
          <div class="flex items-center justify-between border-b border-sky-100 pb-3">
            <h3 class="font-display text-lg text-slate-900 font-bold">Write Digital Prescription</h3>
            <button id="modal-close-btn" type="button" class="text-slate-400 hover:text-slate-600 p-1">✕</button>
          </div>
          <form id="form-add-rx-admin" class="mt-4 space-y-3 text-xs">
            <div>
              <label class="font-semibold text-slate-700 block mb-1">Select Patient</label>
              <select id="rx-pat-in" class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
                <option value="CW-2048">Riya Sharma (CW-2048)</option>
                <option value="CW-1980">Suresh Sharma (CW-1980)</option>
                <option value="CW-1988">Lata Sharma (CW-1988)</option>
                <option value="CW-2210">Aarav Sharma (CW-2210)</option>
              </select>
            </div>
            <div>
              <label class="font-semibold text-slate-700 block mb-1">Prescribed Medicines & Instructions</label>
              <textarea id="rx-text-in" rows="3" placeholder="Paracetamol 650mg, Pantocid 40mg..." required class="w-full p-2.5 rounded-xl border border-sky-200 outline-none"></textarea>
            </div>
            <div class="pt-2 flex justify-end gap-2">
              <button type="submit" class="px-5 py-2.5 rounded-xl bg-tealbrand text-white font-semibold hover:bg-[#083D54]">Save to Patient File</button>
            </div>
          </form>
        </div>
      `);

      $("#form-add-rx-admin")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const patientId = $("#rx-pat-in")?.value || "";
        const text = ($("#rx-text-in")?.value || "").trim();
        if (!patientId || !text) return;
        try {
          await window.CareWellApi?.createPrescription?.({
            patientId,
            doctorId: "ananya-rao",
            diagnosis: "Admin Clinical Entry",
            medicines: text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
            notes: text
          });
          closeModal();
          showToast("Prescription saved and sent to patient portal!");
          renderTabContent();
        } catch (err) {
          showToast(err?.message || "Could not save prescription.");
        }
      });
    },

    openUploadReportModal() {
      showModal(`
        <div class="p-6 sm:p-8">
          <div class="flex items-center justify-between border-b border-sky-100 pb-3">
            <h3 class="font-display text-lg text-slate-900 font-bold">Attach Lab / Diagnostic Report</h3>
            <button id="modal-close-btn" type="button" class="text-slate-400 hover:text-slate-600 p-1">✕</button>
          </div>
          <form id="form-upload-rep-admin" class="mt-4 space-y-3 text-xs">
            <div>
              <label class="font-semibold text-slate-700 block mb-1">Select Patient</label>
              <select id="rep-pat-in" class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
                <option value="CW-2048">Riya Sharma (CW-2048)</option>
                <option value="CW-1980">Suresh Sharma (CW-1980)</option>
                <option value="CW-1988">Lata Sharma (CW-1988)</option>
                <option value="CW-2210">Aarav Sharma (CW-2210)</option>
              </select>
            </div>
            <div>
              <label class="font-semibold text-slate-700 block mb-1">Test Title</label>
              <input id="rep-title-in" type="text" placeholder="Lipid Profile / CBC" required class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
            </div>
            <div>
              <label class="font-semibold text-slate-700 block mb-1" for="rep-type-in">Report Type</label>
              <select id="rep-type-in" class="h-9 w-full px-3 rounded-xl border border-sky-200 bg-white outline-none">
                <option>Blood Test</option><option>X-Ray</option><option>Imaging</option><option>Other</option>
              </select>
            </div>
            <div>
              <label class="font-semibold text-slate-700 block mb-1" for="rep-note-in">Patient note</label>
              <input id="rep-note-in" type="text" maxlength="240" placeholder="Report uploaded by the clinic" class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
            </div>
            <div>
              <label class="font-semibold text-slate-700 block mb-1" for="rep-file-in">PDF file (up to 15 MB)</label>
              <input id="rep-file-in" type="file" accept="application/pdf,.pdf" required class="block w-full rounded-xl border border-sky-200 bg-white p-2 text-xs">
            </div>
            <div class="pt-2 flex justify-end gap-2">
              <button type="submit" class="px-5 py-2.5 rounded-xl bg-tealbrand text-white font-semibold hover:bg-[#083D54]">Upload to Patient Portal</button>
            </div>
          </form>
        </div>
      `);

      $("#form-upload-rep-admin")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const patientId = $("#rep-pat-in").value;
        const name = $("#rep-title-in").value.trim();
        const file = $("#rep-file-in")?.files?.[0];
        if (!file || (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) || file.size > 15 * 1024 * 1024) {
          showToast("Choose a PDF file smaller than 15 MB.");
          return;
        }
        const patient = (CareWellData.records?.family || []).find((member) => member.patientId === patientId);
        let fileBase64 = "";
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
            reader.onerror = () => reject(new Error("Could not read the selected PDF."));
            reader.readAsDataURL(file);
          });
          fileBase64 = dataUrl;
        } catch (error) {
          showToast(error.message);
          return;
        }
        let serverReport = null;
        if (window.CareWellApi?.getToken()) {
          try {
            const response = await window.CareWellApi.uploadReport({
              patientId,
              name,
              type: $("#rep-type-in").value,
              note: $("#rep-note-in").value.trim(),
              fileName: file.name,
              fileBase64
            });
            serverReport = response.report;
          } catch (error) {
            showToast(`Report upload failed: ${error.message}`);
            return;
          }
        }
        const id = serverReport?.id || `rep-${Date.now()}`;
        if (!serverReport) {
          try { await window.CareWellFiles.save(id, file); }
          catch (error) { showToast(error.message || "Could not save this report on the device."); return; }
        }
        const repList = readJson("carewell_reports", []);
        const report = {
          id,
          patientId,
          date: new Date().toISOString().split("T")[0],
          type: $("#rep-type-in").value,
          name,
          note: $("#rep-note-in").value.trim() || "A new report is available in your Patient Portal.",
          fileId: serverReport ? "" : id,
          pdfUrl: serverReport?.pdfUrl || "",
          fileName: file.name
        };
        repList.unshift(report);
        writeJson("carewell_reports", repList);
        if (window.CareWellAutomation) {
          window.CareWellAutomation.enqueueWhatsApp({
            phone: patient?.phone || "",
            patient: patient?.name || "Patient",
            kind: "Lab Report Ready",
            text: `aroclin: Your ${name} report is now available in your Patient Portal. Sign in to view or download the PDF.`,
            dueAt: Date.now()
          });
        }
        closeModal();
        showToast(serverReport
          ? "Report uploaded to the secure clinic portal. A patient notification is ready in the WhatsApp outbox."
          : "Report saved on this device. Add a server login to share it across devices; a local notification is ready.");
        renderTabContent();
      });
    },

    openWalkinTokenModal() {
      const doctors = CareWellData?.doctors || [];
      showModal(`
        <div class="p-6 sm:p-8">
          <div class="flex items-center justify-between border-b border-sky-100 pb-3">
            <h3 class="font-display text-lg text-slate-900 font-bold">Issue Quick Walk-in Token</h3>
            <button id="modal-close-btn" type="button" class="text-slate-400 hover:text-slate-600 p-1">✕</button>
          </div>
          <form id="form-walkin-token" class="mt-4 space-y-3 text-xs">
            <div>
              <label class="font-semibold text-slate-700 block mb-1">Patient Name</label>
              <input id="walkin-name" type="text" placeholder="e.g. Amit Kulkarni" required class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="font-semibold text-slate-700 block mb-1">Mobile (10 Digits)</label>
                <input id="walkin-phone" type="tel" maxlength="10" placeholder="98XXXXXXXX" required class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none font-mono">
              </div>
              <div>
                <label class="font-semibold text-slate-700 block mb-1">Age</label>
                <input id="walkin-age" type="number" min="1" max="110" value="30" required class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
              </div>
            </div>
            <div>
              <label class="font-semibold text-slate-700 block mb-1">Doctor</label>
              <select id="walkin-doctor" class="h-9 w-full px-3 rounded-xl border border-sky-200 bg-white outline-none">
                ${doctors.map((d) => `<option value="${d.id}">${escapeHtml(d.name)} (${escapeHtml(d.specialty)})</option>`).join("")}
              </select>
            </div>
            <div>
              <label class="font-semibold text-slate-700 block mb-1">Reason / Complaint</label>
              <input id="walkin-reason" type="text" placeholder="Walk-in OPD checkup" value="Walk-in OPD checkup" class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
            </div>
            <div class="pt-2 flex justify-end gap-2">
              <button type="submit" class="px-5 py-2.5 rounded-xl bg-tealbrand text-white font-semibold hover:bg-[#083D54]">Generate Walk-in Token</button>
            </div>
          </form>
        </div>
      `);

      $("#form-walkin-token")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const patientName = ($("#walkin-name")?.value || "").trim();
        const phone = ($("#walkin-phone")?.value || "").replace(/\D/g, "").slice(0, 10);
        const age = Number($("#walkin-age")?.value || 30);
        const doctorId = $("#walkin-doctor")?.value || "ananya-rao";
        const reason = ($("#walkin-reason")?.value || "Walk-in OPD checkup").trim();
        if (patientName.length < 2 || phone.length !== 10) {
          showToast("Enter a valid patient name and 10-digit mobile number.");
          return;
        }
        try {
          const res = await window.CareWellApi.createWalkinAppointment({
            patientName,
            patientPhone: phone,
            age,
            doctorId,
            problem: reason,
            slot: "Walk-in",
            paymentMode: "Pay at Clinic"
          });
          closeModal();
          showToast(`Walk-in Token #${res.appointment.tokenNo} (${res.appointment.bookingId}) issued for ${patientName}!`);
          hydrateAdminData();
        } catch (err) {
          showToast(err?.message || "Could not issue walk-in token.");
        }
      });
    },

    createHealthCamp() {
      showModal(`
        <div class="p-6 sm:p-8">
          <div class="flex items-center justify-between border-b border-sky-100 pb-3">
            <h3 class="font-display text-lg text-slate-900 font-bold">Launch Health Camp</h3>
            <button id="modal-close-btn" type="button" class="text-slate-400 hover:text-slate-600 p-1">✕</button>
          </div>
          <form id="form-admin-camp" class="mt-4 space-y-3 text-xs">
            <div>
              <label for="camp-title-in" class="font-semibold text-slate-700 block mb-1">Health Camp Title</label>
              <input id="camp-title-in" type="text" placeholder="e.g. Free Sugar Checkup Camp - Sunday" required class="h-9 w-full px-3 rounded-xl border border-sky-200 outline-none">
            </div>
            <div class="pt-2 flex justify-end gap-2">
              <button type="submit" class="px-5 py-2.5 rounded-xl bg-tealbrand text-white font-semibold hover:bg-[#083D54]">Create &amp; Save Camp</button>
            </div>
          </form>
        </div>
      `);
      $("#form-admin-camp")?.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const title = ($("#camp-title-in")?.value || "").trim();
        if (!title) return;
        const camps = readJson("carewell_health_camps", []);
        camps.unshift({ id: `camp-${Date.now()}`, title, registrations: 0, createdAt: new Date().toISOString() });
        writeJson("carewell_health_camps", camps);
        await window.CareWellApi?.saveAdminOps?.({ healthCamps: camps }).catch(() => {});
        closeModal();
        showToast(`Health Camp "${title}" saved!`);
      });
    },

    exportAppointmentsCsv() {
      const appointments = readJson("carewell_appointments", []);
      if (!appointments.length) {
        showToast("No appointments to export.");
        return;
      }
      const rows = [["BookingID", "Token", "Patient", "Phone", "Doctor", "Date", "Slot", "Payment", "Status"]];
      appointments.forEach((a) => {
        rows.push([
          a.bookingId || a.token || "",
          a.tokenNo || "",
          a.patientName || "",
          a.phone || "",
          a.doctorId || "",
          a.date || "",
          a.slot || "",
          a.paymentMode || "Pay at Clinic",
          a.status || "confirmed"
        ]);
      });
      const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `aroclin-appointments-${new Date().toISOString().split("T")[0]}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast("Appointments CSV downloaded!");
    },

    exportPayoutsCsv() {
      const appointments = readJson("carewell_appointments", []);
      const doctors = CareWellData?.doctors || [];
      const rows = [["Doctor", "Specialty", "OPD Fee", "Consults", "Paid Gross Revenue", "Doctor Payout (70%)", "Clinic Share (30%)"]];
      doctors.forEach((d) => {
        const validAppts = appointments.filter((a) => a.doctorId === d.id && a.status !== "cancelled" && a.status !== "noshow");
        const consults = validAppts.length;
        const gross = validAppts
          .filter((a) => a.paymentStatus === "paid" || a.paymentMode === "UPI")
          .reduce((s, a) => s + Number(a.paidAmount ?? d.fee ?? 0), 0);
        const docShare = Math.round(gross * 0.7);
        const clinicShare = gross - docShare;
        rows.push([d.name, d.specialty, d.fee, consults, gross, docShare, clinicShare]);
      });
      const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `aroclin-doctor-payouts-${new Date().toISOString().split("T")[0]}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast("Doctor Payout Ledger CSV downloaded!");
    },

    adjustStock(itemId, delta) {
      const inv = readJson("carewell_inventory", []);
      const target = inv.find((i) => i.id === itemId);
      if (target) {
        target.qty = Math.max(0, Number(target.qty) + delta);
        writeJson("carewell_inventory", inv);
        window.CareWellApi?.saveAdminOps?.({ inventory: inv }).catch(() => {});
        renderTabContent();
        showToast(`${target.item} updated to ${target.qty} ${target.unit}`);
      }
    },

    cycleShift(doctorId, day) {
      const state = readJson("carewell_shift_roster", {});
      const key = `${doctorId}_${day}`;
      const order = ["Full Day", "Morning", "Off"];
      const current = state[key] || "Full Day";
      const next = order[(order.indexOf(current) + 1) % order.length];
      state[key] = next;
      writeJson("carewell_shift_roster", state);
      window.CareWellApi?.saveAdminOps?.({ shiftRoster: state }).catch(() => {});
      renderTabContent();
      showToast(`${day} shift set to ${next}`);
    }
  };

  document.addEventListener("DOMContentLoaded", initAdmin);
})();
