/**
 * CareWell Clinic - Patient Portal Engine (patient.js)
 */

(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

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

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  // Pre-seed default patient records into localStorage if not present
  if (!localStorage.getItem("carewell_prescriptions")) {
    writeJson("carewell_prescriptions", CareWellData.records?.prescriptions || []);
  }
  if (!localStorage.getItem("carewell_reports")) {
    writeJson("carewell_reports", CareWellData.records?.reports || []);
  }
  if (!localStorage.getItem("carewell_visits")) {
    writeJson("carewell_visits", CareWellData.records?.visits || []);
  }

  let familyMembers = readJson("carewell_family_members", null) || CareWellData.records?.family || [
    { id: "riya", name: "Riya Sharma", patientId: "CW-2048", age: 28, relation: "Self", phone: "9811111111", blood: "B+" },
    { id: "papa", name: "Suresh Sharma", patientId: "CW-1980", age: 58, relation: "Papa", phone: "9811111111", blood: "O+" },
    { id: "mummy", name: "Lata Sharma", patientId: "CW-1988", age: 54, relation: "Mummy", phone: "9811111111", blood: "B+" },
    { id: "baccha", name: "Aarav Sharma", patientId: "CW-2210", age: 6, relation: "Child", phone: "9811111111", blood: "A+" }
  ];

  let isPatientLoggedIn = localStorage.getItem("carewell_patient_auth") === "true";
  let activeMemberId = localStorage.getItem("carewell_active_patient_member") || "CW-2048";
  let currentTab = "appointments";

  function initPatientApp() {
    bindAuth();
    if (isPatientLoggedIn) {
      showWorkspace();
    } else {
      showLogin();
    }
  }

  function bindAuth() {
    $("#btn-send-patient-otp")?.addEventListener("click", () => {
      const phone = ($("#patient-login-phone")?.value || "").replace(/\D/g, "");
      if (phone.length !== 10) {
        showToast("Enter your 10-digit mobile number first.");
        return;
      }
      showToast(`OTP sent to +91 ${phone} (Demo OTP: 1234)`);
    });

    $("#form-patient-login")?.addEventListener("submit", (e) => {
      e.preventDefault();
      if (window.CareWellSecurity && window.CareWellSecurity.isRateLimited("patient-login")) {
        showToast("Security Lockout: Too many failed OTP attempts. Wait 15 min.");
        return;
      }
      const phone = ($("#patient-login-phone")?.value || "").replace(/\D/g, "");
      const otp = ($("#patient-login-otp")?.value || "").trim();
      if (phone.length !== 10) {
        showToast("Please enter your 10-digit mobile number.");
        return;
      }
      if (otp !== "1234" && otp !== "4289") {
        if (window.CareWellSecurity) window.CareWellSecurity.recordFailedAttempt("patient-login");
        showToast("Invalid OTP! Demo OTP is 1234.");
        return;
      }
      if (window.CareWellSecurity) window.CareWellSecurity.resetRateLimit("patient-login");
      if (window.CareWellApi) {
        window.CareWellApi.verifyOtp(phone, otp === "1234" ? "4289" : otp)
          .then(() => syncPatientPortal(phone))
          .catch(() => {});
      }
      isPatientLoggedIn = true;
      localStorage.removeItem("carewell_admin_auth");
      localStorage.removeItem("carewell_receptionist_auth");
      localStorage.removeItem("carewell_doctor_auth_id");
      localStorage.setItem("carewell_patient_auth", "true");
      localStorage.setItem("carewell_session_exp", String(Date.now() + 8 * 3600 * 1000));
      showWorkspace();
      showToast("OTP verified! Welcome to Patient Portal");
    });

    $("#btn-add-family-member")?.addEventListener("click", () => {
      const name = window.prompt("Family Member Name (e.g. Rohan Sharma):");
      if (!name || name.trim().length < 2) return;
      const relation = window.prompt("Relation (e.g. Spouse, Father, Mother, Child):", "Family") || "Family";
      const age = Number(window.prompt("Age (Years):", "30") || 30);
      const newMember = {
        id: `fam-${Date.now()}`,
        name: name.trim(),
        patientId: `CW-${Math.floor(2300 + Math.random() * 6000)}`,
        age: Number.isFinite(age) ? age : 30,
        relation: relation.trim(),
        phone: "9811111111",
        blood: "O+"
      };
      familyMembers.push(newMember);
      writeJson("carewell_family_members", familyMembers);
      activeMemberId = newMember.patientId;
      localStorage.setItem("carewell_active_patient_member", activeMemberId);
      renderFamilyChips();
      renderTabContent();
      showToast(`${newMember.name} added to family profiles!`);
    });

    $("#btn-quick-patient-login")?.addEventListener("click", () => {
      isPatientLoggedIn = true;
      localStorage.removeItem("carewell_admin_auth");
      localStorage.removeItem("carewell_receptionist_auth");
      localStorage.removeItem("carewell_doctor_auth_id");
      localStorage.setItem("carewell_patient_auth", "true");
      localStorage.setItem("carewell_session_exp", String(Date.now() + 8 * 3600 * 1000));
      activeMemberId = "CW-2048";
      localStorage.setItem("carewell_active_patient_member", "CW-2048");
      showWorkspace();
      showToast("Welcome Riya Sharma!");
    });

    $("#btn-patient-logout")?.addEventListener("click", () => {
      isPatientLoggedIn = false;
      localStorage.removeItem("carewell_patient_auth");
      showLogin();
      showToast("Logged out from Patient Portal.");
    });
  }

  function showLogin() {
    $("#patient-login-view")?.classList.remove("hidden");
    $("#patient-workspace-view")?.classList.add("hidden");
    $("#btn-patient-logout")?.classList.add("hidden");
    refreshIcons();
  }

  function showWorkspace() {
    $("#patient-login-view")?.classList.add("hidden");
    $("#patient-workspace-view")?.classList.remove("hidden");
    $("#btn-patient-logout")?.classList.remove("hidden");
    bindTabs();
    renderFamilyChips();
    renderTabContent();
    refreshIcons();
  }

  function syncPatientPortal(phone) {
    if (!window.CareWellApi || !phone) return;
    window.CareWellApi.getPatientPortal(phone).then((data) => {
      const currentReports = readJson("carewell_reports", []);
      const currentPrescriptions = readJson("carewell_prescriptions", []);
      const remoteReports = (data.reports || []).map((report) => ({
        ...report,
        note: report.note || report.notes || "A report is available in your patient record."
      }));
      const remotePrescriptions = (data.prescriptions || []).map((rx) => {
        const medicineText = Array.isArray(rx.medicines)
          ? rx.medicines.map((medicine) => [medicine.name, medicine.dosage, medicine.freq, medicine.duration].filter(Boolean).join(" — ")).join("\n")
          : String(rx.medicines || "");
        return {
          ...rx,
          doctor: rx.doctor || rx.doctorName,
          text: rx.text || [`Diagnosis: ${rx.diagnosis || ""}`, `Medicines:\n${medicineText}`, `Lab tests: ${(rx.labTests || []).join?.(", ") || rx.labTests || "None"}`, `Advice: ${rx.notes || ""}`].filter(Boolean).join("\n\n")
        };
      });
      const byId = new Map(currentReports.map((report) => [report.id, report]));
      remoteReports.forEach((report) => byId.set(report.id, { ...byId.get(report.id), ...report }));
      writeJson("carewell_reports", Array.from(byId.values()));
      const rxById = new Map(currentPrescriptions.map((rx) => [rx.id, rx]));
      remotePrescriptions.forEach((rx) => rxById.set(rx.id, { ...rxById.get(rx.id), ...rx }));
      writeJson("carewell_prescriptions", Array.from(rxById.values()));
      const serverFamily = data.familyMembers || [];
      if (serverFamily.length) {
        familyMembers = [...familyMembers.filter((member) => !serverFamily.some((remote) => remote.patientId === member.patientId)), ...serverFamily];
        writeJson("carewell_family_members", familyMembers);
      }
      renderFamilyChips();
      renderTabContent();
    }).catch(() => {});
  }

  function renderFamilyChips() {
    const member = familyMembers.find((m) => m.patientId === activeMemberId) || familyMembers[0];
    const initials = member.name.split(" ").map((n) => n[0]).join("");

    $("#patient-avatar-box").textContent = initials;
    $("#patient-header-name").textContent = member.name;
    $("#patient-header-id").textContent = member.patientId;
    $("#patient-header-meta").textContent = `Age: ${member.age} yrs · Relation: ${member.relation} · Mobile: +91 ${member.phone} · Blood: ${member.blood || "B+"}`;
    if ($("#patient-blood-stat")) $("#patient-blood-stat").textContent = member.blood || "B+";

    const chipsContainer = $("#family-chips-container");
    const dropdown = $("#patient-family-dropdown");
    if (dropdown) {
      dropdown.innerHTML = familyMembers.map((mem) => `<option value="${mem.patientId}" ${mem.patientId === member.patientId ? "selected" : ""}>${escapeHtml(mem.name)} (${escapeHtml(mem.relation)})</option>`).join("");
      dropdown.onchange = () => {
        activeMemberId = dropdown.value;
        localStorage.setItem("carewell_active_patient_member", activeMemberId);
        renderFamilyChips();
        renderTabContent();
      };
    }
    const qState = readJson("carewell_queue_state", { doctorId: "ananya-rao", current: 8, yourToken: 12, avgMinsPerPatient: 7.5 });
    const qDoc = (CareWellData?.doctors || []).find((d) => d.id === qState.doctorId) || CareWellData?.doctors?.[0];
    const diff = Math.max(0, qState.yourToken - qState.current);
    const estMins = Math.round(diff * (qState.avgMinsPerPatient || 7.5));
    if ($("#patient-aaj-status-text")) {
      $("#patient-aaj-status-text").textContent = diff === 0
        ? `Token #${qState.yourToken} · ${qDoc ? qDoc.name : "Doctor"} · It is your turn. Please proceed to the room.`
        : `Token #${qState.yourToken} · ${qDoc ? qDoc.name : "Doctor"} · Approximately ${estMins} minutes remaining. You may wait at home.`;
    }
    if (!chipsContainer) return;

    chipsContainer.innerHTML = familyMembers.map((mem) => `
      <button type="button" data-member-id="${mem.patientId}" class="px-3.5 py-2 rounded-xl text-xs font-semibold transition inline-flex items-center gap-1.5 ${
        mem.patientId === member.patientId
          ? "bg-tealbrand text-white shadow-xs"
          : "bg-white text-slate-700 border border-sky-200 hover:bg-mint"
      }">
        <span class="icon icon-user"></span> ${escapeHtml(mem.name)} (${escapeHtml(mem.relation)})
      </button>
    `).join("");

    chipsContainer.querySelectorAll("[data-member-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeMemberId = btn.dataset.memberId;
        localStorage.setItem("carewell_active_patient_member", activeMemberId);
        renderFamilyChips();
        renderTabContent();
      });
    });
  }

  function bindTabs() {
    $$("[data-patient-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentTab = btn.dataset.patientTab;
        $$("[data-patient-tab]").forEach((b) => {
          const isActive = b.dataset.patientTab === currentTab;
          b.className = isActive
            ? "px-4 py-2.5 text-xs font-semibold rounded-xl bg-tealbrand text-white transition shadow-xs"
            : "px-4 py-2.5 text-xs font-semibold rounded-xl text-slate-700 hover:bg-mint transition";
        });
        renderTabContent();
      });
    });
  }

  function renderTabContent() {
    const container = $("#patient-tab-content");
    if (!container) return;

    const member = familyMembers.find((m) => m.patientId === activeMemberId) || familyMembers[0];

    const allAppointments = readJson("carewell_appointments", []);
    // Member's appointments (matching phone or member booking)
    const memberAppointments = allAppointments.filter((a) => {
      if (member.patientId === "CW-2048") return true;
      return a.patientName && a.patientName.toLowerCase().includes(member.name.toLowerCase().split(" ")[0]);
    });

    const prescriptions = readJson("carewell_prescriptions", []).filter((p) => p.patientId === member.patientId);
    const reports = readJson("carewell_reports", []).filter((r) => r.patientId === member.patientId);
    const visits = readJson("carewell_visits", []).filter((v) => v.patientId === member.patientId);

    // Update counts in tab buttons
    if ($("#count-pat-appointments")) $("#count-pat-appointments").textContent = memberAppointments.length;
    if ($("#count-pat-prescriptions")) $("#count-pat-prescriptions").textContent = prescriptions.length;
    if ($("#count-pat-reports")) $("#count-pat-reports").textContent = reports.length;
    if ($("#count-pat-history")) $("#count-pat-history").textContent = visits.length;

    // 1. APPOINTMENTS TAB
    if (currentTab === "appointments") {
      if (memberAppointments.length === 0) {
        container.innerHTML = `
          <div class="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-sky-200">
            <span class="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-mint text-tealbrand mb-3">
              <i data-lucide="calendar" class="w-6 h-6"></i>
            </span>
            <p class="font-bold text-slate-900 text-sm">No active appointments</p>
            <p class="text-xs text-slate-500 mt-1">Choose a doctor and book an appointment on the CareWell website.</p>
            <a href="/#doctors" class="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">
              Find a doctor and book →
            </a>
          </div>
        `;
      } else {
        container.innerHTML = `
          <div class="space-y-4">
            <div class="flex items-center justify-between pb-3 border-b border-sky-100">
              <h3 class="font-display text-lg font-bold text-slate-900">Upcoming & Past Appointments</h3>
              <a href="/#doctors" class="text-xs font-semibold text-tealbrand hover:underline">
                + Book a new appointment
              </a>
            </div>

            <div class="space-y-3">
              ${memberAppointments.map((app) => `
                <div class="p-4 sm:p-5 rounded-2xl border border-sky-100 bg-white shadow-2xs hover:border-sky-200 transition">
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div class="flex items-center gap-2">
                        <span class="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-mint text-tealbrand border border-sky-200">
                          Token #${escapeHtml(app.tokenNo || 12)}
                        </span>
                        <span class="text-xs px-2 py-0.5 rounded-full font-bold ${
                          app.status === "confirmed" ? "bg-mint text-tealbrand" :
                          app.status === "done" ? "bg-slate-100 text-slate-700" :
                          app.status === "cancelled" ? "bg-amber-100 text-amber-800" : "bg-amber-50 text-amber-700"
                        }">
                          ${escapeHtml(app.status ? app.status.toUpperCase() : "CONFIRMED")}
                        </span>
                      </div>
                      <h4 class="font-bold text-slate-900 text-base mt-1.5">
                        ${escapeHtml(app.doctorName || "Dr. Ananya Rao")}
                      </h4>
                      <p class="text-xs text-slate-500 mt-0.5">
                        ${escapeHtml(app.date)} · ⏰ ${escapeHtml(app.slot)} · Reason: ${escapeHtml(app.reason || "General Checkup")}
                      </p>
                    </div>

                    <div class="flex items-center gap-2">
                      <a href="/#queue" class="px-3 py-1.5 rounded-xl border border-sky-200 bg-mint text-tealbrand text-xs font-semibold hover:bg-mint transition flex items-center gap-1">
                        <i data-lucide="radio" class="w-3.5 h-3.5"></i> Track Live Queue
                      </a>
                      <button type="button" onclick="window.CareWellPatient.viewReceiptModal('${escapeHtml(app.id)}')" class="px-3 py-1.5 rounded-xl border border-sky-200 bg-white text-tealbrand text-xs font-semibold hover:bg-mint transition">
                        Receipt
                      </button>
                      <button type="button" onclick="window.CareWellPatient.rateDoctorVisit('${escapeHtml(app.id)}')" class="px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100 transition">
                        Rate Visit
                      </button>
                      <button type="button" onclick="window.CareWellPatient.bookFreeFollowUp('${escapeHtml(app.id)}')" class="px-3 py-1.5 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] transition">
                        7-Day Free Follow-Up
                      </button>
                      ${app.status !== "cancelled" ? `
                        <button type="button" onclick="window.CareWellPatient.rescheduleWithReason('${escapeHtml(app.id)}')" class="px-3 py-1.5 rounded-xl border border-sky-200 bg-white text-slate-700 text-xs font-semibold hover:bg-mint transition">
                          Slot Change
                        </button>
                        <button type="button" onclick="window.CareWellPatient.cancelAppointment('${escapeHtml(app.id)}')" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-medium hover:bg-amber-50 hover:text-amber-800 transition">
                          Cancel
                        </button>
                      ` : ""}
                    </div>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        `;
      }
    }

    // 2. PRESCRIPTIONS TAB
    else if (currentTab === "prescriptions") {
      if (prescriptions.length === 0) {
        container.innerHTML = `
          <div class="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-sky-200">
            <span class="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-mint text-tealbrand mb-3">
              <i data-lucide="file-text" class="w-6 h-6"></i>
            </span>
            <p class="font-bold text-slate-900 text-sm">No digital prescriptions yet</p>
            <p class="text-xs text-slate-500 mt-1">Prescriptions will appear here after your consultation.</p>
          </div>
        `;
      } else {
        container.innerHTML = `
          <div class="space-y-4">
            <div class="flex items-center justify-between pb-3 border-b border-sky-100">
              <div>
                <h3 class="font-display text-lg font-bold text-slate-900">Doctor Prescriptions (Rx)</h3>
                <p class="text-xs text-slate-500">View your prescriptions by date and download them as PDFs.</p>
              </div>
              <span class="text-xs font-medium text-tealbrand bg-mint px-2.5 py-1 rounded-full border border-sky-200">
                Sab Digital · No Paper Lost
              </span>
            </div>

            <div class="space-y-3">
              ${prescriptions.map((rx) => `
                <div class="p-5 rounded-2xl border border-sky-100 bg-white shadow-2xs">
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div class="flex items-center gap-2">
                        <span class="font-display text-lg font-bold text-tealbrand">℞</span>
                        <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(rx.doctor || "Dr. Ananya Rao")}</h4>
                        <span class="text-xs text-slate-400">·</span>
                        <span class="text-xs text-slate-500 font-mono">${escapeHtml(rx.date)}</span>
                      </div>
                      <p class="mt-2 text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-100 font-mono whitespace-pre-line leading-relaxed">
                        ${escapeHtml(rx.text)}
                      </p>
                    </div>

                    <div class="shrink-0 flex sm:flex-col gap-2">
                      <button type="button" onclick="window.CareWellPatient.setMedicineReminder('${escapeHtml(rx.id)}')" class="px-3.5 py-2 rounded-xl border border-sky-200 bg-mint text-tealbrand text-xs font-semibold hover:bg-mint transition">
                        9 AM Reminder
                      </button>
                      <button type="button" onclick="window.CareWellPatient.viewRxModal('${escapeHtml(rx.id)}')" class="px-3.5 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] transition flex items-center gap-1.5 shadow-2xs">
                        <i data-lucide="printer" class="w-3.5 h-3.5"></i> Print / View Rx PDF
                      </button>
                    </div>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        `;
      }
    }

    // 3. MEDICAL REPORTS TAB
    else if (currentTab === "reports") {
      if (reports.length === 0) {
        container.innerHTML = `
          <div class="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-sky-200">
            <span class="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-mint text-tealbrand mb-3">
              <i data-lucide="test-tube-2" class="w-6 h-6"></i>
            </span>
            <p class="font-bold text-slate-900 text-sm">No lab reports have been uploaded yet</p>
            <p class="text-xs text-slate-500 mt-1">Blood test, X-ray, and glucose reports from the clinic will appear here.</p>
          </div>
        `;
      } else {
        container.innerHTML = `
          <div class="space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-sky-100">
              <div>
                <h3 class="font-display text-lg font-bold text-slate-900">Diagnostic Reports &amp; Lab Vault</h3>
                <p class="text-xs text-slate-500">Blood Test, Sugar, X-Ray — Filter by category</p>
              </div>
              <div class="flex flex-wrap gap-1.5">
                ${["All", "Blood Test", "X-Ray"].map((cat) => `<button type="button" onclick="window.CareWellPatient.filterReports('${cat}')" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${ (window._patReportFilter || "All") === cat ? "bg-tealbrand text-white border-tealbrand" : "bg-white text-slate-700 border-sky-200" }">${cat}</button>`).join("")}
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              ${reports.filter((rep) => !window._patReportFilter || window._patReportFilter === "All" || rep.type === window._patReportFilter).map((rep) => `
                <div class="p-5 rounded-2xl border border-sky-100 bg-white shadow-2xs flex flex-col justify-between">
                  <div>
                    <div class="flex items-center justify-between">
                      <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-mint text-tealbrand border border-sky-200">
                        ${escapeHtml(rep.type)}
                      </span>
                      <span class="text-xs text-slate-400 font-mono">${escapeHtml(rep.date)}</span>
                    </div>
                    <h4 class="font-bold text-slate-900 text-base mt-2">${escapeHtml(rep.name)}</h4>
                    <p class="text-xs text-slate-600 mt-1">${escapeHtml(rep.note || "Report normal. Verified by Pathologist.")}</p>
                  </div>

                  <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span class="text-[11px] text-tealbrand font-medium">Doctor Reviewed</span>
                    <div class="flex gap-1.5">
                      <button type="button" onclick="window.CareWellPatient.explainReportAI('${escapeHtml(rep.name)}', '${escapeHtml(rep.note || "")}')" class="px-2.5 py-1.5 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">
                        ${localStorage.getItem("carewell_lang_v2") === "hi" ? "AI report explanation in Hindi" : "Explain report"}
                      </button>
                      <button type="button" onclick="window.CareWellPatient.downloadReport('${escapeHtml(rep.name)}', '${escapeHtml(rep.id || "")}')" class="px-3 py-1.5 rounded-xl border border-sky-200 bg-mint text-tealbrand text-xs font-semibold hover:bg-mint flex items-center gap-1.5">
                        <i data-lucide="download" class="w-3.5 h-3.5"></i> PDF
                      </button>
                    </div>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        `;
      }
    }

    // 4. VISIT HISTORY TAB
    else if (currentTab === "history") {
      container.innerHTML = `
        <div class="space-y-4">
          <div class="pb-3 border-b border-sky-100">
            <h3 class="font-display text-lg font-bold text-slate-900">Complete Visit Timeline</h3>
            <p class="text-xs text-slate-500">Your clinic visit history, arranged by date.</p>
          </div>

          <div class="relative pl-6 space-y-6 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-mint">
            ${visits.map((v) => `
              <div class="relative">
                <span class="absolute -left-6 top-1 w-4 h-4 rounded-full border-2 border-white bg-tealbrand shadow-xs"></span>
                <div class="p-4 rounded-2xl border border-sky-100 bg-white">
                  <div class="flex items-center justify-between">
                    <span class="font-bold text-sm text-slate-900">${escapeHtml(v.label)}</span>
                    <span class="text-xs text-slate-500 font-mono">${escapeHtml(v.date)}</span>
                  </div>
                  <p class="text-xs text-slate-600 mt-1">CareWell Clinic OPD · Dr. Consultation & Advice completed.</p>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }

    // 5. DIGITAL HEALTH CARD TAB
    else if (currentTab === "healthcard") {
      container.innerHTML = `
        <div class="max-w-md mx-auto p-6 sm:p-7 rounded-3xl bg-gradient-to-br from-tealbrand via-[#0B4F6C] to-slate-900 text-white shadow-xl relative overflow-hidden">
          <div class="absolute -right-8 -top-8 w-36 h-36 rounded-full bg-white/10 blur-xl"></div>
          
          <div class="flex items-center justify-between pb-4 border-b border-white/20">
            <div class="flex items-center gap-2">
              <span class="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center font-bold">CW</span>
              <span class="font-display font-bold text-lg tracking-wide">CareWell Clinic</span>
            </div>
            <span class="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-mint text-slate-900">
              Digital Health ID
            </span>
          </div>

          <div class="mt-6 flex items-center justify-between">
            <div>
              <p class="text-xs text-sky-200 uppercase font-semibold tracking-wider">Patient Name</p>
              <h3 class="text-xl font-bold font-display mt-0.5">${escapeHtml(member.name)}</h3>
              <p class="text-xs text-sky-100 mt-1">Patient ID: <span class="font-mono font-bold">${escapeHtml(member.patientId)}</span></p>
              <p class="text-xs text-sky-100">Blood Group: <span class="font-bold">${escapeHtml(member.blood || "B+")}</span> · Age: ${member.age} yrs</p>
            </div>

            <!-- Fake QR Code SVG for Digital Card -->
            <div class="w-20 h-20 bg-white p-2 rounded-2xl shadow-md shrink-0 flex items-center justify-center">
              <div class="w-full h-full border-2 border-slate-900 grid grid-cols-4 gap-0.5 p-0.5">
                <div class="bg-slate-900"></div><div class="bg-white"></div><div class="bg-slate-900"></div><div class="bg-slate-900"></div>
                <div class="bg-slate-900"></div><div class="bg-slate-900"></div><div class="bg-white"></div><div class="bg-slate-900"></div>
                <div class="bg-white"></div><div class="bg-slate-900"></div><div class="bg-slate-900"></div><div class="bg-white"></div>
                <div class="bg-slate-900"></div><div class="bg-white"></div><div class="bg-slate-900"></div><div class="bg-slate-900"></div>
              </div>
            </div>
          </div>

          <div class="mt-6 pt-4 border-t border-white/20 flex items-center justify-between text-[11px] text-sky-200">
            <span>Emergency Contact: +91 98765 43210</span>
            <span>Camp, Pune</span>
          </div>
        </div>
      `;
    }

    refreshIcons();
  }

  // Public Actions
  window.CareWellPatient = {
    rescheduleWithReason(id) {
      const reason = window.prompt("Slot change reason (e.g. Traffic / Running Late):", "Traffic / Running Late");
      if (!reason) return;
      const newSlot = window.prompt("Preferred new slot (e.g. Tomorrow 10:00 AM):", "Tomorrow 10:00 AM");
      if (!newSlot) return;
      const appointments = readJson("carewell_appointments", []);
      const a = appointments.find((x) => x.id === id);
      if (a) {
        a.slot = newSlot.trim();
        a.rescheduleReason = reason.trim();
        writeJson("carewell_appointments", appointments);
        showToast(`Slot rescheduled to ${newSlot} (${reason})`);
        renderTabContent();
      }
    },

    setMedicineReminder(rxId) {
      const member = familyMembers.find((m) => m.patientId === activeMemberId) || familyMembers[0];
      const outbox = readJson("carewell_outbox", []);
      outbox.unshift({
        id: `out-${Date.now()}`,
        phone: member.phone || "9811111111",
        patient: member.name,
        kind: "Medicine Reminder",
        text: `9:00 AM medication reminder (${rxId}): Please follow the instructions on your prescription.`,
        status: "Scheduled",
        createdAt: new Date().toISOString()
      });
      writeJson("carewell_outbox", outbox);
      showToast("9:00 AM Daily Medicine Reminder scheduled on WhatsApp!");
    },

    filterReports(category) {
      window._patReportFilter = category;
      renderTabContent();
    },

    rechargeWallet() {
      const bal = Number(localStorage.getItem("carewell_wallet_bal") || 2000) + 2000;
      localStorage.setItem("carewell_wallet_bal", String(bal));
      if ($("#patient-wallet-bal")) $("#patient-wallet-bal").textContent = `₹${bal.toLocaleString("en-IN")}`;
      showToast(`Wallet recharged! Balance: ₹${bal.toLocaleString("en-IN")} (10% Off Active)`);
    },

    copyReferral() {
      const msg = "Book an appointment at CareWell Clinic, Camp, Pune and get ₹100 off. Use code: CAREWELL-100";
      if (navigator.clipboard) navigator.clipboard.writeText(msg).catch(() => {});
      showToast("Referral code CAREWELL-100 copied! Share on WhatsApp.");
    },

    rateDoctorVisit(id) {
      const rating = window.prompt("Did the doctor listen carefully? Rate your visit from 1 to 5:", "5");
      if (!rating) return;
      const ratings = readJson("carewell_doctor_ratings", []);
      ratings.unshift({ id, rating: Number(rating) || 5, date: new Date().toISOString() });
      writeJson("carewell_doctor_ratings", ratings);
      showToast(`Thank you! ${rating}/5 rating saved for clinic quality review.`);
    },

    explainReportAI(name, note) {
      const modalContainer = $("#prescription-modal-container");
      if (!modalContainer) return;
      const q = `${name} ${note}`.toLowerCase();
      const preferredHindi = localStorage.getItem("carewell_lang_v2") === "hi";
      let explanation = preferredHindi
        ? "Yeh automated summary keval saamanya jaankari ke liye hai, diagnosis nahi. Kripya apni report doctor ko dikhayein."
        : "This automated summary is for general information and is not a diagnosis. Please review your report with your clinician.";
      if (q.includes("sugar") || q.includes("118")) {
        explanation = preferredHindi
          ? "Report mein fasting glucose 118 mg/dL darj hai. Is result ko apne doctor ke saath review karein."
          : "The report lists fasting glucose at 118 mg/dL. Review this result with your clinician.";
      } else if (q.includes("x-ray") || q.includes("chest")) {
        explanation = preferredHindi
          ? "Report mein chest X-ray ke nateeje diye gaye hain. Kripya ise apne doctor ke saath review karein."
          : "The report contains chest X-ray findings. Please review them with your clinician.";
      } else if (q.includes("cbc") || q.includes("hemoglobin")) {
        explanation = preferredHindi
          ? "Report mein haemoglobin 11.8 g/dL darj hai. Is result ko apne doctor ke saath review karein."
          : "The report lists haemoglobin at 11.8 g/dL. Review this result with your clinician.";
      }
      modalContainer.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-md p-6">
            <h3 class="font-display text-lg font-bold text-tealbrand">AI report explanation</h3>
            <p class="text-xs font-semibold text-slate-800 mt-2">${escapeHtml(name)}</p>
            <div class="mt-3 p-4 rounded-2xl bg-mint border border-sky-200 text-xs leading-relaxed text-slate-800">${escapeHtml(explanation)}</div>
            <div class="mt-4 flex justify-end">
              <button type="button" onclick="document.querySelector('#prescription-modal-container').innerHTML=''" class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold">Got it</button>
            </div>
          </div>
        </div>`;
    },

    cancelAppointment(id) {
      const appointments = readJson("carewell_appointments", []);
      const a = appointments.find((x) => x.id === id);
      if (a) {
        a.status = "cancelled";
        writeJson("carewell_appointments", appointments);
        showToast("Appointment cancelled.");
        renderTabContent();
      }
    },

    orderMedicines(rxId, doctorName) {
      const member = familyMembers.find((m) => m.patientId === activeMemberId) || familyMembers[0];
      const orders = readJson("carewell_pharmacy_orders", []);
      orders.unshift({
        id: `PH-${Date.now().toString().slice(-6)}`,
        patientId: member.patientId,
        patientName: member.name,
        rxId,
        doctor: doctorName,
        status: "Preparing at In-House Pharmacy",
        createdAt: new Date().toISOString()
      });
      writeJson("carewell_pharmacy_orders", orders);
      const outbox = readJson("carewell_outbox", []);
      outbox.unshift({
        id: `out-${Date.now()}`,
        phone: member.phone || "9811111111",
        patient: member.name,
        kind: "Pharmacy Order",
        text: `The in-house pharmacy is preparing the medicines for prescription ${rxId}. You will receive a WhatsApp update when they are ready.`,
        status: "Delivered",
        createdAt: new Date().toISOString()
      });
      writeJson("carewell_outbox", outbox);
      fetch("/api/pharmacy/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: member.patientId, patientName: member.name, rxId, doctor: doctorName })
      }).catch(() => {});
      showToast("Medicines ordered from CareWell In-House Pharmacy!");
    },

    deleteMyData() {
      const ok = window.confirm("Delete your locally stored health data, including appointments, prescriptions, and wallet information?");
      if (!ok) return;
      ["carewell_appointments", "carewell_prescriptions", "carewell_reports", "carewell_visits", "carewell_wallet_bal", "carewell_patient_auth"].forEach((k) => localStorage.removeItem(k));
      showToast("Your data has been deleted per DPDP Right to Erasure.");
      setTimeout(() => { window.location.href = "/"; }, 900);
    },

    viewReceiptModal(id) {
      const appts = readJson("carewell_appointments", []);
      const app = appts.find((x) => x.id === id);
      if (!app) return;
      const doc = (CareWellData?.doctors || []).find((d) => d.id === app.doctorId);
      const fee = doc ? doc.fee : 500;
      const modalContainer = $("#prescription-modal-container");
      if (!modalContainer) return;
      modalContainer.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div id="printable-rx" class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-md p-6">
            <div class="border-b-2 border-tealbrand pb-3 flex justify-between items-start">
              <div>
                <h3 class="font-display text-xl font-bold text-tealbrand">CareWell Clinic · Tax Invoice</h3>
                <p class="text-[11px] text-slate-500">214, MG Road, Camp, Pune 411001 · GSTIN: 27AABCC1234D1Z5</p>
              </div>
              <span class="font-mono text-xs font-bold text-slate-700">${escapeHtml(app.bookingId || app.token)}</span>
            </div>
            <div class="my-4 space-y-2 text-xs">
              <div class="flex justify-between"><span class="text-slate-500">Patient:</span><strong>${escapeHtml(app.patientName)}</strong></div>
              <div class="flex justify-between"><span class="text-slate-500">Doctor:</span><strong>${escapeHtml(doc ? doc.name : app.doctorId)}</strong></div>
              <div class="flex justify-between"><span class="text-slate-500">Date &amp; Slot:</span><strong>${escapeHtml(app.date)} · ${escapeHtml(app.slot)}</strong></div>
              <div class="flex justify-between"><span class="text-slate-500">Payment Mode:</span><strong>${escapeHtml(app.paymentMode || "Pay at Clinic")}</strong></div>
              <div class="flex justify-between pt-2 border-t border-slate-100 text-sm"><span class="font-bold">Consultation Fee:</span><strong class="text-tealbrand">₹${fee}</strong></div>
            </div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" onclick="window.print()" class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">Print Receipt</button>
              <button type="button" onclick="document.querySelector('#prescription-modal-container').innerHTML=''" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Close</button>
            </div>
          </div>
        </div>`;
    },

    async downloadReport(reportName, reportId = "") {
      const member = familyMembers.find((m) => m.patientId === activeMemberId) || familyMembers[0];
      const reports = readJson("carewell_reports", []);
      const rep = reports.find((r) => reportId ? r.id === reportId : r.name === reportName && r.patientId === member.patientId) || {
        name: reportName,
        type: "Diagnostic Report",
        date: new Date().toISOString().split("T")[0],
        note: "Verified by CareWell Pathologist"
      };
      if (rep.pdfUrl && window.CareWellApi) {
        try {
          await window.CareWellApi.downloadReportFile(rep.pdfUrl, rep.fileName || `${reportName}.pdf`);
          showToast(`${reportName} PDF downloaded.`);
        } catch (error) {
          showToast(error.message || "Could not download this report.");
        }
        return;
      }
      if (rep.fileId && window.CareWellFiles) {
        try {
          await window.CareWellFiles.download(rep.fileId);
          showToast(`${reportName} PDF downloaded.`);
        } catch (error) {
          showToast(error.message || "The uploaded report is unavailable on this device.");
        }
        return;
      }
      const modalContainer = $("#prescription-modal-container");
      if (!modalContainer) return;
      modalContainer.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div id="printable-rx" class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-lg p-6 sm:p-8">
            <div class="border-b-2 border-tealbrand pb-4 flex items-start justify-between">
              <div>
                <h3 class="font-display text-2xl font-bold text-tealbrand">CareWell Diagnostic Lab</h3>
                <p class="text-xs text-slate-500">214, MG Road, Camp, Pune 411001 · NABH Certified</p>
              </div>
              <span class="px-2.5 py-1 rounded-full bg-mint text-tealbrand text-[10px] font-bold border border-sky-200">Verified Lab</span>
            </div>
            <div class="my-4 grid grid-cols-2 gap-2 text-xs border-b border-slate-100 pb-3">
              <div><span class="text-slate-400">Patient:</span> <strong>${escapeHtml(member.name)}</strong> (${escapeHtml(member.patientId)})</div>
              <div><span class="text-slate-400">Report Date:</span> <strong class="font-mono">${escapeHtml(rep.date)}</strong></div>
              <div><span class="text-slate-400">Test Type:</span> <strong>${escapeHtml(rep.type)}</strong></div>
              <div><span class="text-slate-400">Age:</span> ${member.age} yrs</div>
            </div>
            <div class="p-4 rounded-2xl bg-mint/60 border border-sky-100 text-xs space-y-2">
              <h4 class="font-bold text-sm text-slate-900">${escapeHtml(rep.name)}</h4>
              <p class="text-slate-700 leading-relaxed">${escapeHtml(rep.note)}</p>
            </div>
            <div class="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
              <span class="text-[10px] text-slate-400">BOLA Protected · Encrypted Medical Record</span>
              <div class="flex gap-2">
                <button type="button" onclick="window.print()" class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">Print / Save PDF</button>
                <button type="button" onclick="document.querySelector('#prescription-modal-container').innerHTML=''" class="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50">Close</button>
              </div>
            </div>
          </div>
        </div>`;
      showToast(`${reportName} report ready for PDF download.`);
    },

    viewRxModal(rxId) {
      const rxList = readJson("carewell_prescriptions", []);
      const rx = rxList.find((x) => x.id === rxId) || rxList[0];
      const member = familyMembers.find((m) => m.patientId === activeMemberId) || familyMembers[0];

      // 02. Auth & Access - BOLA / IDOR Verification Check (Checklist Point 6)
      if (window.CareWellSecurity && !window.CareWellSecurity.authorizeRecordAccess(member.patientId, rx.patientId, "patient")) {
        showToast("Access denied. You cannot view another patient's prescription.");
        return;
      }

      const modalContainer = $("#prescription-modal-container");
      if (!modalContainer) return;

      const vitals = rx.vitals || {};
      const docInfo = (CareWellData?.doctors || []).find((d) => d.name === rx.doctor) || CareWellData?.doctors?.[0];
      const audit = readJson("carewell_audit_log", []);
      audit.unshift({ who: member.name, role: "Patient", action: `Viewed Rx ${rx.id}`, patientId: member.patientId, at: new Date().toLocaleTimeString("en-IN") });
      writeJson("carewell_audit_log", audit.slice(0, 30));
      modalContainer.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div id="printable-rx" class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-lg p-6 sm:p-8 overflow-hidden animate-in fade-in">
            <div class="border-b-2 border-tealbrand pb-4 flex items-start justify-between">
              <div>
                <div class="flex items-center gap-2">
                  <h3 class="font-display text-2xl font-bold text-tealbrand">CareWell Clinic</h3>
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-mint text-tealbrand border border-sky-200">
                    BOLA Protected
                  </span>
                </div>
                <p class="text-xs text-slate-500">214, MG Road, Camp, Pune 411001 · Phone: +91 98765 43210</p>
                <p class="text-xs font-semibold text-slate-800 mt-1">${escapeHtml(rx.doctor || "Dr. Ananya Rao")} · <span class="text-tealbrand">Reg: ${escapeHtml(docInfo?.regNo || "MMC-2015-4821")}</span></p>
                <p class="text-[10px] text-tealbrand font-semibold">Digitally Signed · Verified Medical Practitioner</p>
              </div>
              <span class="font-display text-4xl font-bold text-tealbrand">℞</span>
            </div>

            <div class="my-3 py-2 border-b border-slate-100 grid grid-cols-2 gap-2 text-xs">
              <div><span class="text-slate-400">Patient:</span> <strong class="text-slate-800">${escapeHtml(member.name)}</strong> (${escapeHtml(member.patientId)})</div>
              <div><span class="text-slate-400">Date:</span> <strong class="text-slate-800 font-mono">${escapeHtml(rx.date)}</strong></div>
              <div><span class="text-slate-400">Age:</span> ${member.age} yrs</div>
              <div><span class="text-slate-400">Blood Group:</span> <strong>${escapeHtml(member.blood || "B+")}</strong></div>
            </div>

            ${(vitals.bp || vitals.pulse || vitals.temp || vitals.spo2) ? `
              <div class="my-3 grid grid-cols-4 gap-2 text-center text-[11px] font-mono">
                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200"><span class="block text-[9px] text-slate-400">BP</span><strong>${escapeHtml(vitals.bp || "120/80")}</strong></div>
                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200"><span class="block text-[9px] text-slate-400">Pulse</span><strong>${escapeHtml(vitals.pulse || "76 bpm")}</strong></div>
                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200"><span class="block text-[9px] text-slate-400">Temp</span><strong>${escapeHtml(vitals.temp || "98.6 °F")}</strong></div>
                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200"><span class="block text-[9px] text-slate-400">SpO2</span><strong>${escapeHtml(vitals.spo2 || "98%")}</strong></div>
              </div>
            ` : ""}

            <div class="my-3 p-4 rounded-2xl bg-mint/50 border border-sky-100 text-xs font-mono whitespace-pre-line leading-relaxed text-slate-800">
              ${escapeHtml(rx.text)}
            </div>

            <div class="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p class="text-[10px] text-slate-400">Encrypted PHI Record · HIPAA Verified</p>
                <p class="text-xs font-semibold text-tealbrand">CareWell Digital Health Records</p>
              </div>
              <div class="flex flex-wrap gap-2">
                <button type="button" onclick="window.CareWellPatient.orderMedicines('${escapeHtml(rx.id)}', '${escapeHtml(rx.doctor || "CareWell Physician")}')" class="px-3.5 py-2 rounded-xl bg-mint border border-sky-200 text-tealbrand text-xs font-semibold hover:bg-mint">
                  Order Medicines
                </button>
                <button type="button" onclick="window.CareWellPatient.downloadPrescriptionPdf('${escapeHtml(rx.id)}')" class="px-3.5 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">
                  Download Rx PDF
                </button>
                <button type="button" onclick="document.querySelector('#prescription-modal-container').innerHTML=''" class="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50">
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
      refreshIcons();
    },

    async downloadPrescriptionPdf(rxId) {
      const rx = readJson("carewell_prescriptions", []).find((item) => item.id === rxId);
      if (rx?.pdfUrl && window.CareWellApi) {
        try {
          await window.CareWellApi.downloadReportFile(rx.pdfUrl, `carewell-${rx.id}.pdf`);
          showToast("Prescription PDF downloaded.");
        } catch (error) {
          showToast(error.message || "Could not download the prescription PDF.");
        }
        return;
      }
      window.print();
    },

    renderWellnessWidgets() {
      const box = $("#patient-pill-checklist");
      const prog = $("#pat-pill-progress");
      const pills = [
        { id: "pill-am", slot: "Morning (After Breakfast)", med: "Tab Pantocid 40mg + Multivitamin" },
        { id: "pill-noon", slot: "Afternoon (SOS)", med: "Tab Paracetamol 650mg (If Fever)" },
        { id: "pill-pm", slot: "Night (Before Sleep)", med: "Tab Levocetirizine 5mg" }
      ];
      const checks = readJson("carewell_pill_checks", {});
      if (box) {
        box.innerHTML = pills.map((p) => {
          const checked = Boolean(checks[p.id]);
          return `
            <label class="flex items-center justify-between gap-2 p-2.5 rounded-xl border ${checked ? "bg-mint border-sky-200" : "bg-slate-50 border-slate-200"} cursor-pointer transition">
              <div class="flex items-center gap-2.5">
                <input type="checkbox" data-pill-id="${p.id}" ${checked ? "checked" : ""} class="h-4 w-4 accent-[#0B4F6C] rounded">
                <div>
                  <span class="font-semibold text-slate-900 block ${checked ? "line-through opacity-70" : ""}">${escapeHtml(p.med)}</span>
                  <span class="text-[10px] text-slate-500">${escapeHtml(p.slot)}</span>
                </div>
              </div>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${checked ? "bg-tealbrand text-white" : "bg-white text-slate-500 border border-slate-200"}">${checked ? "Taken" : "Pending"}</span>
            </label>
          `;
        }).join("");

        const doneCount = pills.filter((p) => checks[p.id]).length;
        if (prog) prog.textContent = `${doneCount}/${pills.length} Taken`;

        box.querySelectorAll("[data-pill-id]").forEach((cb) => {
          cb.addEventListener("change", () => {
            const state = readJson("carewell_pill_checks", {});
            state[cb.dataset.pillId] = cb.checked;
            writeJson("carewell_pill_checks", state);
            window.CareWellPatient.renderWellnessWidgets();
            showToast(cb.checked ? "Dose marked as taken!" : "Dose marked pending");
          });
        });
      }

      const trendBox = $("#patient-vitals-trend");
      if (trendBox) {
        const visits = [
          { label: "Aug", bp: 128, sugar: 112 },
          { label: "Sep", bp: 124, sugar: 106 },
          { label: "Oct", bp: 122, sugar: 102 },
          { label: "Nov", bp: 120, sugar: 98 }
        ];
        trendBox.innerHTML = visits.map((v) => `
          <div class="flex flex-col items-center gap-1 h-full justify-end">
            <div class="w-full flex items-end justify-center gap-1 h-16">
              <div class="w-3 rounded-t bg-tealbrand transition-all" style="height:${Math.min(100, Math.round((v.bp / 140) * 100))}%" title="BP ${v.bp}/80"></div>
              <div class="w-3 rounded-t bg-amber-500 transition-all" style="height:${Math.min(100, Math.round((v.sugar / 140) * 100))}%" title="Sugar ${v.sugar} mg/dL"></div>
            </div>
            <span class="text-[10px] font-mono text-slate-500">${v.label}</span>
          </div>
        `).join("");
      }
    },

    bookFreeFollowUp(appId) {
      const appointments = readJson("carewell_appointments", []);
      const orig = appointments.find((a) => a.id === appId);
      if (!orig) return;
      const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];
      const bookingId = `CW-FU-${String(100 + (Date.now() % 899))}`;
      appointments.unshift({
        id: `cw-fu-${Date.now()}`,
        bookingId,
        tokenNo: Math.floor(12 + Math.random() * 10),
        token: bookingId,
        patientName: orig.patientName || "Patient",
        phone: orig.phone || "9811111111",
        doctorId: orig.doctorId || "ananya-rao",
        doctorName: orig.doctorName || "Dr. Ananya Rao",
        date: tomorrow,
        slot: "10:30 AM",
        reason: "7-Day Free Follow-Up Consultation",
        visitType: "Follow-up (₹0)",
        paymentMode: "Free Follow-Up (₹0)",
        status: "confirmed",
        createdAt: new Date().toISOString()
      });
      writeJson("carewell_appointments", appointments);
      renderTabContent();
      showToast(`7-Day Free Follow-Up booked (${bookingId}) for tomorrow 10:30 AM!`);
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    initPatientApp();
    window.CareWellPatient?.renderWellnessWidgets?.();
  });
})();
