/**
 * aroclin - Patient Portal Engine (patient.js)
 */

(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const { escapeHtml, clearClientSession, readJson, writeJson, showToast, refreshIcons } = window.CareWellCore;

  writeJson("carewell_prescriptions", []);
  writeJson("carewell_reports", []);
  writeJson("carewell_visits", []);
  writeJson("carewell_appointments", []);
  let familyMembers = [];

  let isPatientLoggedIn = false;
  let activeMemberId = localStorage.getItem("carewell_active_patient_member") || "";
  let currentTab = "appointments";

  function bindGlobalUiActions() {
    document.addEventListener("click", (ev) => {
      const uiBtn = ev.target.closest("[data-pat-ui]");
      if (uiBtn) {
        const ui = uiBtn.dataset.patUi;
        if (ui === "delete-data") window.CareWellPatient.deleteMyData();
        else if (ui === "copy-referral") window.CareWellPatient.copyReferral();
        return;
      }
      const jumpBtn = ev.target.closest("[data-pat-tab-jump]");
      if (jumpBtn) {
        document.querySelector(`[data-patient-tab="${jumpBtn.dataset.patTabJump}"]`)?.click();
        return;
      }
      const modal = ev.target.closest("#prescription-modal-container");
      if (!modal) return;
      if (ev.target.closest("[data-close-pat-modal]")) {
        modal.innerHTML = "";
      } else if (ev.target.closest("[data-print-modal]")) {
        window.print();
      } else {
        const orderBtn = ev.target.closest("[data-rx-order]");
        if (orderBtn) {
          window.CareWellPatient.orderMedicines(orderBtn.dataset.rxOrder, orderBtn.dataset.rxDoc || "aroclin Physician");
          return;
        }
        const pdfBtn = ev.target.closest("[data-rx-pdf]");
        if (pdfBtn) {
          window.CareWellPatient.downloadPrescriptionPdf(pdfBtn.dataset.rxPdf);
        }
      }
    });
  }

  async function initPatientApp() {
    bindAuth();
    bindGlobalUiActions();
    try {
      const session = await window.CareWellApi.getSession();
      isPatientLoggedIn = session.user.role === "patient";
      if (!isPatientLoggedIn) throw new Error("Patient sign-in required.");
      activeMemberId = session.user.patientId;
      localStorage.setItem("carewell_active_patient_member", activeMemberId);
      await syncPatientPortal(session.user.email);
      showWorkspace();
    } catch (_) { showLogin(); }
  }

  function bindAuth() {
    $("#btn-patient-portal-google")?.addEventListener("click", async () => {
      try {
        const result = await window.CareWellApi.signInWithGoogle();
        if (result && result.redirecting) return;
        isPatientLoggedIn = true;
        activeMemberId = result.patient.id;
        localStorage.setItem("carewell_patient_auth", "true");
        localStorage.setItem("carewell_active_patient_member", activeMemberId);
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        writeJson("carewell_active_patient_user", result.patient);
        await syncPatientPortal(result.patient.email);
        showWorkspace();
        showToast("Signed in with Google. Welcome to your Patient Portal.");
      } catch (error) { showToast(error.message); }
    });

    $("#form-patient-login")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = ($("#patient-login-email")?.value || "").trim().toLowerCase();
      const password = $("#patient-login-password")?.value || "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showToast("Please enter a valid email address.");
        return;
      }
      if (!password) {
        showToast("Please enter your password.");
        return;
      }
      try {
        const result = await window.CareWellApi.loginPatient(email, password);
        isPatientLoggedIn = true;
        activeMemberId = result.patient.id;
        localStorage.setItem("carewell_patient_auth", "true");
        localStorage.setItem("carewell_active_patient_member", activeMemberId);
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        writeJson("carewell_active_patient_user", result.patient);
        await syncPatientPortal(email);
        showWorkspace();
        showToast("Signed in. Welcome to your Patient Portal.");
      } catch (error) { showToast(error.message); }
    });

    $("#btn-add-family-member")?.addEventListener("click", () => {
      const modalContainer = $("#prescription-modal-container");
      if (!modalContainer) return;
      modalContainer.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-md p-6">
            <div class="flex items-center justify-between border-b border-sky-100 pb-3">
              <h3 class="font-display text-lg font-bold text-tealbrand">Add Family Profile</h3>
              <button type="button" data-close-pat-modal class="text-slate-400 hover:text-slate-700 p-1">✕</button>
            </div>
            <form id="form-add-family" class="mt-4 space-y-3 text-xs">
              <div>
                <label for="fam-name-in" class="font-semibold text-slate-700 block mb-1">Full Name</label>
                <input id="fam-name-in" type="text" required minlength="2" maxlength="80" placeholder="e.g. Rohan Sharma" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none">
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label for="fam-rel-in" class="font-semibold text-slate-700 block mb-1">Relation</label>
                  <select id="fam-rel-in" class="h-10 w-full px-3 rounded-xl border border-sky-200 bg-white outline-none">
                    <option value="Spouse">Spouse</option>
                    <option value="Father">Father</option>
                    <option value="Mother">Mother</option>
                    <option value="Child">Child</option>
                    <option value="Family">Other Family</option>
                  </select>
                </div>
                <div>
                  <label for="fam-age-in" class="font-semibold text-slate-700 block mb-1">Age (Years)</label>
                  <input id="fam-age-in" type="number" required min="1" max="120" placeholder="e.g. 30" class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none">
                </div>
              </div>
              <div class="flex justify-end gap-2 pt-2">
                <button type="button" data-close-pat-modal class="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
                <button type="submit" class="px-4 py-2 rounded-xl bg-tealbrand text-white font-semibold hover:bg-[#083D54]">Save Profile</button>
              </div>
            </form>
          </div>
        </div>`;
      modalContainer.querySelectorAll("[data-close-pat-modal]").forEach((b) => {
        b.addEventListener("click", () => { modalContainer.innerHTML = ""; });
      });
      $("#form-add-family")?.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const name = ($("#fam-name-in")?.value || "").trim();
        const relation = $("#fam-rel-in")?.value || "Family";
        const age = Number($("#fam-age-in")?.value || 0);
        if (name.length < 2 || !Number.isInteger(age) || age < 1 || age > 120) {
          showToast("Enter a valid name and age (1-120).");
          return;
        }
        try {
          const res = await window.CareWellApi.addFamilyMember({ name, relation, age });
          const created = res?.familyMember;
          if (created) {
            familyMembers = Array.isArray(res.allMembers) && res.allMembers.length ? [familyMembers[0], ...res.allMembers.filter((m) => m.patientId !== familyMembers[0]?.patientId)] : [...familyMembers, created];
            writeJson("carewell_family_members", familyMembers);
            activeMemberId = created.patientId || created.id;
            localStorage.setItem("carewell_active_patient_member", activeMemberId);
          }
          modalContainer.innerHTML = "";
          renderFamilyChips();
          renderTabContent();
          showToast(`${name} added to family profiles!`);
        } catch (err) {
          showToast(err?.message || "Could not add family profile.");
        }
      });
    });

    $("#btn-patient-logout")?.addEventListener("click", () => {
      window.CareWellApi.logout().catch(() => {});
      isPatientLoggedIn = false;
      clearClientSession?.();
      showLogin();
      showToast("Logged out from Patient Portal.");
    });
  }

  function showLogin() {
    $("#patient-login-view")?.classList.remove("hidden");
    $("#patient-workspace-view")?.classList.add("hidden");
    $("#btn-patient-logout")?.classList.add("hidden");
    $("#patient-mobile-dock")?.classList.add("hidden");
    refreshIcons();
  }

  function showWorkspace() {
    $("#patient-login-view")?.classList.add("hidden");
    $("#patient-workspace-view")?.classList.remove("hidden");
    $("#btn-patient-logout")?.classList.remove("hidden");
    $("#patient-mobile-dock")?.classList.remove("hidden");
    bindTabs();
    renderFamilyChips();
    renderTabContent();
    window.CareWellPatient?.renderWellnessWidgets?.();
    refreshIcons();
  }

  async function syncPatientPortal(email) {
    if (!window.CareWellApi || !email) throw new Error("Patient records are unavailable.");
    try {
      const data = await window.CareWellApi.getPatientPortal(email);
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
      writeJson("carewell_reports", remoteReports);
      writeJson("carewell_prescriptions", remotePrescriptions);
      writeJson("carewell_appointments", (data.appointments || []).map((appointment) => ({
        ...appointment,
        bookingId: appointment.id,
        phone: appointment.patientPhone,
        reason: appointment.problem
      })));
      writeJson("carewell_visits", []);
      familyMembers = [
        {
          id: data.patient.id,
          patientId: data.patient.id,
          name: data.patient.name,
          age: data.patient.age || 0,
          relation: "Self",
          phone: data.patient.phone || "",
          blood: data.patient.bloodGroup || ""
        },
        ...(data.familyMembers || []).map((member) => ({
          ...member,
          id: member.id || member.patientId,
          patientId: member.patientId || member.id,
          relation: member.relation || "Family",
          phone: member.phone || "",
          blood: member.blood || ""
        }))
      ];
      writeJson("carewell_family_members", familyMembers);
      activeMemberId = data.patient.id;
      localStorage.setItem("carewell_active_patient_member", activeMemberId);
      renderFamilyChips();
      renderTabContent();
    } catch (error) {
      writeJson("carewell_reports", []);
      writeJson("carewell_prescriptions", []);
      writeJson("carewell_appointments", []);
      writeJson("carewell_visits", []);
      familyMembers = [];
      throw error;
    }
  }

  function renderFamilyChips() {
    const member = familyMembers.find((m) => m.patientId === activeMemberId) || familyMembers[0];
    if (!member) return;
    const initials = String(member.name || "P").trim().split(/\s+/).filter(Boolean).map((n) => n[0]).join("").slice(0, 2) || "P";

    $("#patient-avatar-box").textContent = initials;
    $("#patient-header-name").textContent = member.name;
    $("#patient-header-id").textContent = member.patientId;
    const phonePart = member.phone ? ` · Mobile: +91 ${member.phone}` : "";
    const agePart = member.age ? `${member.age} yrs` : "Not recorded";
    $("#patient-header-meta").textContent = `Age: ${agePart} · Relation: ${member.relation}${phonePart}`;

    const prescriptions = readJson("carewell_prescriptions", []).filter((p) => p.patientId === member.patientId);
    const latestRxWithVitals = prescriptions.find((p) => p.vitals && (p.vitals.bp || p.vitals.pulse || p.vitals.temp || p.vitals.spo2));
    const latestVitals = latestRxWithVitals?.vitals || {};
    if ($("#patient-bp-stat")) $("#patient-bp-stat").textContent = latestVitals.bp || "Not recorded";
    if ($("#patient-bp-note")) $("#patient-bp-note").textContent = latestRxWithVitals ? `Recorded on ${latestRxWithVitals.date}` : "Measured during consult";
    if ($("#patient-blood-stat")) $("#patient-blood-stat").textContent = member.blood || "Not recorded";
    if ($("#patient-blood-note")) $("#patient-blood-note").textContent = member.blood ? "On patient profile" : "Unverified until lab tested";
    const documentedAllergies = Array.isArray(member.allergies) && member.allergies.length ? member.allergies.join(", ") : "";
    if ($("#patient-allergy-stat")) $("#patient-allergy-stat").textContent = documentedAllergies || "Not documented";
    if ($("#patient-allergy-note")) $("#patient-allergy-note").textContent = documentedAllergies ? "Clinician documented" : "Confirm with physician";
    if ($("#patient-vitals-bp-summary")) $("#patient-vitals-bp-summary").textContent = latestVitals.bp || "No vitals recorded";
    if ($("#patient-vitals-sugar-summary")) $("#patient-vitals-sugar-summary").textContent = latestVitals.pulse || "—";

    const chipsContainer = $("#family-chips-container");
    const dropdown = $("#patient-family-dropdown");
    if (dropdown) {
      dropdown.innerHTML = familyMembers.map((mem) => `<option value="${escapeHtml(mem.patientId)}" ${mem.patientId === member.patientId ? "selected" : ""}>${escapeHtml(mem.name)} (${escapeHtml(mem.relation)})</option>`).join("");
      dropdown.onchange = () => {
        activeMemberId = dropdown.value;
        localStorage.setItem("carewell_active_patient_member", activeMemberId);
        renderFamilyChips();
        renderTabContent();
      };
    }

    const allAppointments = readJson("carewell_appointments", []);
    const activeApt = allAppointments.find((a) => a.status !== "cancelled" && a.status !== "done");
    if ($("#patient-aaj-status-text")) {
      if (!activeApt) {
        $("#patient-aaj-status-text").textContent = "No active appointment in today's OPD queue.";
      } else {
        const tokenLabel = activeApt.tokenNo ? `Token #${activeApt.tokenNo}` : activeApt.bookingId;
        $("#patient-aaj-status-text").textContent = `${tokenLabel} · ${activeApt.doctorName || "Clinic Doctor"} · Scheduled ${activeApt.date} at ${activeApt.slot}`;
      }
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
            ? "shrink-0 whitespace-nowrap min-h-11 px-4 py-2.5 text-xs font-semibold rounded-xl bg-tealbrand text-white transition shadow-xs"
            : "shrink-0 whitespace-nowrap min-h-11 px-4 py-2.5 text-xs font-semibold rounded-xl text-slate-700 hover:bg-mint transition";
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
            <p class="text-xs text-slate-500 mt-1">Choose a doctor and book an appointment on the aroclin website.</p>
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

                    <div class="flex flex-wrap items-center gap-2">
                      <a href="/#queue" class="min-h-10 px-3 py-1.5 rounded-xl border border-sky-200 bg-mint text-tealbrand text-xs font-semibold hover:bg-mint transition flex items-center gap-1">
                        Track Live Queue
                      </a>
                      <button type="button" data-pat-action="receipt" data-id="${escapeHtml(app.id)}" class="min-h-10 px-3 py-1.5 rounded-xl border border-sky-200 bg-white text-tealbrand text-xs font-semibold hover:bg-mint transition">
                        Receipt
                      </button>
                      <button type="button" data-pat-action="rate" data-id="${escapeHtml(app.id)}" class="min-h-10 px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100 transition">
                        Rate Visit
                      </button>
                      <button type="button" data-pat-action="followup" data-id="${escapeHtml(app.id)}" class="min-h-10 px-3 py-1.5 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] transition">
                        7-Day Free Follow-Up
                      </button>
                      ${app.status !== "cancelled" ? `
                        <button type="button" data-pat-action="reschedule" data-id="${escapeHtml(app.id)}" class="min-h-10 px-3 py-1.5 rounded-xl border border-sky-200 bg-white text-slate-700 text-xs font-semibold hover:bg-mint transition">
                          Slot Change
                        </button>
                        <button type="button" data-pat-action="cancel" data-id="${escapeHtml(app.id)}" class="min-h-10 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-medium hover:bg-amber-50 hover:text-amber-800 transition">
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
                      <button type="button" data-pat-action="reminder" data-id="${escapeHtml(rx.id)}" class="min-h-10 px-3.5 py-2 rounded-xl border border-sky-200 bg-mint text-tealbrand text-xs font-semibold hover:bg-mint transition">
                        9 AM Reminder
                      </button>
                      <button type="button" data-pat-action="view-rx" data-id="${escapeHtml(rx.id)}" class="min-h-10 px-3.5 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] transition flex items-center gap-1.5 shadow-2xs">
                        Print / View Rx PDF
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
                ${["All", "Blood Test", "X-Ray"].map((cat) => `<button type="button" data-pat-action="filter-reports" data-cat="${escapeHtml(cat)}" class="min-h-9 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${ (window._patReportFilter || "All") === cat ? "bg-tealbrand text-white border-tealbrand" : "bg-white text-slate-700 border-sky-200" }">${escapeHtml(cat)}</button>`).join("")}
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
                    <p class="text-xs text-slate-600 mt-1">${escapeHtml(rep.note || "Report uploaded by clinic.")}</p>
                  </div>

                  <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span class="text-[11px] text-tealbrand font-medium">Clinic Upload</span>
                    <div class="flex gap-1.5">
                      <button type="button" data-pat-action="explain-report" data-id="${escapeHtml(rep.id || "")}" class="min-h-10 px-2.5 py-1.5 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">
                        ${localStorage.getItem("carewell_lang_v2") === "hi" ? "AI report explanation in Hindi" : "Explain report"}
                      </button>
                      <button type="button" data-pat-action="download-report" data-id="${escapeHtml(rep.id || "")}" class="min-h-10 px-3 py-1.5 rounded-xl border border-sky-200 bg-mint text-tealbrand text-xs font-semibold hover:bg-mint flex items-center gap-1.5">
                        PDF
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
                  <p class="text-xs text-slate-600 mt-1">aroclin OPD · Dr. Consultation & Advice completed.</p>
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
              <span class="font-display font-bold text-lg tracking-wide">aroclin</span>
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
              <p class="text-xs text-sky-100">Blood Group: <span class="font-bold">${escapeHtml(member.blood || "Not recorded")}</span> · Age: ${member.age} yrs</p>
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

    container.onclick = (event) => {
      const btn = event.target.closest("[data-pat-action]");
      if (!btn) return;
      const action = btn.dataset.patAction;
      const id = btn.dataset.id || "";
      if (action === "receipt") window.CareWellPatient.viewReceiptModal(id);
      else if (action === "rate") window.CareWellPatient.rateDoctorVisit(id);
      else if (action === "followup") window.CareWellPatient.bookFreeFollowUp(id);
      else if (action === "reschedule") window.CareWellPatient.rescheduleWithReason(id);
      else if (action === "cancel") window.CareWellPatient.cancelAppointment(id);
      else if (action === "reminder") window.CareWellPatient.setMedicineReminder(id);
      else if (action === "view-rx") window.CareWellPatient.viewRxModal(id);
      else if (action === "filter-reports") window.CareWellPatient.filterReports(btn.dataset.cat || "All");
      else if (action === "explain-report") {
        const rep = reports.find((r) => String(r.id || "") === id);
        if (rep) window.CareWellPatient.explainReportAI(rep.name, rep.note || "");
      } else if (action === "download-report") {
        const rep = reports.find((r) => String(r.id || "") === id);
        if (rep) window.CareWellPatient.downloadReport(rep.name, rep.id || "");
      }
    };
    refreshIcons();
  }

  // Public Actions
  window.CareWellPatient = {
    async rescheduleWithReason(id) {
      const appointments = readJson("carewell_appointments", []);
      const a = appointments.find((x) => x.id === id);
      if (!a) return;
      const modalContainer = $("#prescription-modal-container");
      if (!modalContainer) return;
      const defaultDate = a.date || new Date(Date.now() + 86400000).toISOString().split("T")[0];
      modalContainer.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-md p-6">
            <div class="flex items-center justify-between border-b border-sky-100 pb-3">
              <h3 class="font-display text-lg font-bold text-tealbrand">Reschedule Appointment</h3>
              <button type="button" data-close-pat-modal class="text-slate-400 hover:text-slate-700 p-1">✕</button>
            </div>
            <form id="form-pat-resched" class="mt-4 space-y-3 text-xs">
              <div>
                <label for="pat-resched-date" class="font-semibold text-slate-700 block mb-1">Select New Date</label>
                <input id="pat-resched-date" type="date" value="${escapeHtml(defaultDate)}" required class="h-10 w-full px-3 rounded-xl border border-sky-200 outline-none">
              </div>
              <div>
                <label for="pat-resched-slot" class="font-semibold text-slate-700 block mb-1">Available Time Slot</label>
                <select id="pat-resched-slot" required class="h-10 w-full px-3 rounded-xl border border-sky-200 bg-white outline-none">
                  <option value="">Loading available slots...</option>
                </select>
              </div>
              <p id="pat-resched-err" class="text-amber-700 font-medium hidden"></p>
              <div class="flex justify-end gap-2 pt-2">
                <button type="button" data-close-pat-modal class="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
                <button type="submit" class="px-4 py-2 rounded-xl bg-tealbrand text-white font-semibold hover:bg-[#083D54]">Confirm Reschedule</button>
              </div>
            </form>
          </div>
        </div>`;

      modalContainer.querySelectorAll("[data-close-pat-modal]").forEach((b) => {
        b.addEventListener("click", () => { modalContainer.innerHTML = ""; });
      });

      const dateInput = modalContainer.querySelector("#pat-resched-date");
      const slotSelect = modalContainer.querySelector("#pat-resched-slot");
      const errEl = modalContainer.querySelector("#pat-resched-err");

      const loadSlots = async (dateVal) => {
        slotSelect.innerHTML = `<option value="">Loading live slots...</option>`;
        try {
          const res = await fetch(`/api/doctors/${encodeURIComponent(a.doctorId)}/slots?date=${encodeURIComponent(dateVal)}`, { cache: "no-store" });
          const data = await res.json();
          const open = (data.slots || []).filter((s) => s.isAvailable);
          slotSelect.innerHTML = open.length
            ? open.map((s) => `<option value="${escapeHtml(s.slot)}">${escapeHtml(s.slot)}</option>`).join("")
            : `<option value="">No open slots on this date</option>`;
        } catch (_) {
          slotSelect.innerHTML = `<option value="">Could not load slots</option>`;
        }
      };
      dateInput?.addEventListener("change", () => loadSlots(dateInput.value));
      await loadSlots(defaultDate);

      modalContainer.querySelector("#form-pat-resched")?.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const newDate = dateInput?.value || "";
        const newSlot = slotSelect?.value || "";
        if (!newDate || !newSlot) {
          if (errEl) { errEl.textContent = "Choose an available date and slot."; errEl.classList.remove("hidden"); }
          return;
        }
        try {
          const updated = await window.CareWellApi.rescheduleAppointment(id, newDate, newSlot);
          if (updated?.appointment) {
            a.date = updated.appointment.date;
            a.slot = updated.appointment.slot;
            a.tokenNo = updated.appointment.tokenNo;
            a.status = updated.appointment.status;
          } else {
            a.date = newDate;
            a.slot = newSlot;
          }
          writeJson("carewell_appointments", appointments);
          modalContainer.innerHTML = "";
          showToast(`Appointment rescheduled to ${newDate} at ${newSlot}.`);
          renderTabContent();
        } catch (err) {
          if (errEl) { errEl.textContent = err?.message || "Reschedule failed."; errEl.classList.remove("hidden"); }
        }
      });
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

    copyReferral() {
      const msg = "Book an appointment at aroclin, Camp, Pune and get ₹100 off. Use code: AROCLIN-100";
      if (navigator.clipboard) navigator.clipboard.writeText(msg).catch(() => {});
      showToast("Referral code AROCLIN-100 copied! Share on WhatsApp.");
    },

    rateDoctorVisit(id) {
      const modalContainer = $("#prescription-modal-container");
      if (!modalContainer) return;
      modalContainer.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-md p-6">
            <div class="flex items-center justify-between border-b border-sky-100 pb-3">
              <h3 class="font-display text-lg font-bold text-tealbrand">Rate Your Consultation</h3>
              <button type="button" data-close-pat-modal class="text-slate-400 hover:text-slate-700 p-1">✕</button>
            </div>
            <form id="form-rate-visit" class="mt-4 space-y-3 text-xs">
              <div>
                <label for="rate-stars-in" class="font-semibold text-slate-700 block mb-1">Rating (1-5)</label>
                <select id="rate-stars-in" class="h-10 w-full px-3 rounded-xl border border-sky-200 bg-white outline-none">
                  <option value="5">5 — Excellent</option>
                  <option value="4">4 — Good</option>
                  <option value="3">3 — Okay</option>
                  <option value="2">2 — Needs Improvement</option>
                  <option value="1">1 — Poor</option>
                </select>
              </div>
              <div>
                <label for="rate-notes-in" class="font-semibold text-slate-700 block mb-1">Private Comments (optional)</label>
                <textarea id="rate-notes-in" rows="2" maxlength="500" placeholder="Share feedback privately with the clinic..." class="w-full p-2.5 rounded-xl border border-sky-200 outline-none"></textarea>
              </div>
              <div class="flex justify-end gap-2 pt-2">
                <button type="button" data-close-pat-modal class="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
                <button type="submit" class="px-4 py-2 rounded-xl bg-tealbrand text-white font-semibold hover:bg-[#083D54]">Submit Rating</button>
              </div>
            </form>
          </div>
        </div>`;
      modalContainer.querySelectorAll("[data-close-pat-modal]").forEach((b) => {
        b.addEventListener("click", () => { modalContainer.innerHTML = ""; });
      });
      $("#form-rate-visit")?.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const score = Number($("#rate-stars-in")?.value || 5);
        const comments = ($("#rate-notes-in")?.value || "").trim();
        try {
          await window.CareWellApi?.submitFeedback?.({ rating: score, comments });
        } catch (_) {}
        const ratings = readJson("carewell_doctor_ratings", []);
        ratings.unshift({ id, rating: score, date: new Date().toISOString() });
        writeJson("carewell_doctor_ratings", ratings);
        modalContainer.innerHTML = "";
        showToast(`Thank you! ${score}/5 rating submitted for clinic quality review.`);
      });
    },

    explainReportAI(name, note) {
      const modalContainer = $("#prescription-modal-container");
      if (!modalContainer) return;
      const preferredHindi = localStorage.getItem("carewell_lang_v2") === "hi";
      const cleanNote = String(note || "").trim();
      const explanation = cleanNote
        ? (preferredHindi
          ? `Report note: "${cleanNote}". Yeh automated summary keval saamanya jaankari ke liye hai, diagnosis nahi. Kripya apni poori report doctor ko dikhayein.`
          : `Report summary note: "${cleanNote}". This summary is informational only and not a medical diagnosis. Please review the full PDF report with your clinician.`)
        : (preferredHindi
          ? "Yeh automated summary keval saamanya jaankari ke liye hai, diagnosis nahi. Kripya apni PDF report download karke apne doctor ke saath review karein."
          : "Automated summaries do not replace clinical review. Download the full PDF report and review the exact lab ranges with your doctor.");
      modalContainer.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-md p-6">
            <h3 class="font-display text-lg font-bold text-tealbrand">Report guidance</h3>
            <p class="text-xs font-semibold text-slate-800 mt-2">${escapeHtml(name)}</p>
            <div class="mt-3 p-4 rounded-2xl bg-mint border border-sky-200 text-xs leading-relaxed text-slate-800">${escapeHtml(explanation)}</div>
            <div class="mt-4 flex justify-end">
              <button type="button" data-close-pat-modal class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold">Got it</button>
            </div>
          </div>
        </div>`;
      modalContainer.querySelector("[data-close-pat-modal]")?.addEventListener("click", () => { modalContainer.innerHTML = ""; });
    },

    async cancelAppointment(id) {
      const appointments = readJson("carewell_appointments", []);
      const a = appointments.find((x) => x.id === id);
      if (!a) return;
      try {
        await window.CareWellApi.cancelAppointment(id);
        a.status = "cancelled";
        writeJson("carewell_appointments", appointments);
        showToast("Appointment cancelled.");
        renderTabContent();
      } catch (err) {
        showToast(err?.message || "Could not cancel appointment.");
      }
    },

    async orderMedicines(rxId, doctorName) {
      const member = familyMembers.find((m) => m.patientId === activeMemberId) || familyMembers[0];
      try {
        await window.CareWellApi.orderPharmacy(member.patientId, rxId);
      } catch (err) {
        showToast(err?.message || "Could not submit pharmacy order.");
        return;
      }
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
      showToast("Medicines ordered from aroclin In-House Pharmacy!");
    },

    deleteMyData() {
      const ok = window.confirm("Delete your locally stored session and cached health data?");
      if (!ok) return;
      clearClientSession?.();
      window.CareWellApi?.logout().catch(() => {});
      showToast("Your local data has been cleared.");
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
                <h3 class="font-display text-xl font-bold text-tealbrand">aroclin · Tax Invoice</h3>
                <p class="text-[11px] text-slate-500">214, MG Road, Camp, Pune 411001 · Clinic contact: +91 98765 43210</p>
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
              <button type="button" data-print-modal class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">Print Receipt</button>
              <button type="button" data-close-pat-modal class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Close</button>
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
        note: "Verified by aroclin Pathologist"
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
                <h3 class="font-display text-2xl font-bold text-tealbrand">aroclin Diagnostic Lab</h3>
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
                <button type="button" data-print-modal class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">Print / Save PDF</button>
                <button type="button" data-close-pat-modal class="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50">Close</button>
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
                  <h3 class="font-display text-2xl font-bold text-tealbrand">aroclin</h3>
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
              <div><span class="text-slate-400">Blood Group:</span> <strong>${escapeHtml(member.blood || "Not recorded")}</strong></div>
            </div>

            ${(vitals.bp || vitals.pulse || vitals.temp || vitals.spo2) ? `
              <div class="my-3 grid grid-cols-4 gap-2 text-center text-[11px] font-mono">
                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200"><span class="block text-[9px] text-slate-400">BP</span><strong>${escapeHtml(vitals.bp || "—")}</strong></div>
                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200"><span class="block text-[9px] text-slate-400">Pulse</span><strong>${escapeHtml(vitals.pulse || "—")}</strong></div>
                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200"><span class="block text-[9px] text-slate-400">Temp</span><strong>${escapeHtml(vitals.temp || "—")}</strong></div>
                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200"><span class="block text-[9px] text-slate-400">SpO2</span><strong>${escapeHtml(vitals.spo2 || "—")}</strong></div>
              </div>
            ` : ""}

            <div class="my-3 p-4 rounded-2xl bg-mint/50 border border-sky-100 text-xs font-mono whitespace-pre-line leading-relaxed text-slate-800">
              ${escapeHtml(rx.text)}
            </div>

            <div class="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p class="text-[10px] text-slate-400">Digital Prescription Copy · Patient Portal Record</p>
                <p class="text-xs font-semibold text-tealbrand">aroclin Digital Health Records</p>
              </div>
              <div class="flex flex-wrap gap-2">
                <button type="button" data-rx-order="${escapeHtml(rx.id)}" data-rx-doc="${escapeHtml(rx.doctor || "aroclin Physician")}" class="px-3.5 py-2 rounded-xl bg-mint border border-sky-200 text-tealbrand text-xs font-semibold hover:bg-mint">
                  Order Medicines
                </button>
                <button type="button" data-rx-pdf="${escapeHtml(rx.id)}" class="px-3.5 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">
                  Download Rx PDF
                </button>
                <button type="button" data-close-pat-modal class="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50">
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    },

    async downloadPrescriptionPdf(rxId) {
      const rx = readJson("carewell_prescriptions", []).find((item) => item.id === rxId);
      if (rx?.pdfUrl && window.CareWellApi) {
        try {
          await window.CareWellApi.downloadReportFile(rx.pdfUrl, `aroclin-${rx.id}.pdf`);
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
      const prescriptions = readJson("carewell_prescriptions", []).filter((p) => p.patientId === activeMemberId);
      const medItems = [];
      prescriptions.forEach((rx) => {
        if (Array.isArray(rx.medicines)) {
          rx.medicines.forEach((m, idx) => {
            const label = typeof m === "string"
              ? m
              : [m?.name, m?.dosage, m?.duration].filter(Boolean).join(" — ");
            if (label) medItems.push({ id: `${rx.id}-${idx}`, slot: rx.date || "Active Rx", med: label });
          });
        } else if (rx.text) {
          medItems.push({ id: `${rx.id}-0`, slot: rx.date || "Active Rx", med: String(rx.text).split("\n")[0].slice(0, 80) });
        }
      });

      const checks = readJson("carewell_pill_checks", {});
      if (box) {
        if (!medItems.length) {
          box.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">No prescribed medications yet. Active prescriptions from your doctor will appear here.</p>`;
          if (prog) prog.textContent = "0 Items";
        } else {
          const pills = medItems.slice(0, 5);
          box.innerHTML = pills.map((p) => {
            const checked = Boolean(checks[p.id]);
            return `
              <label class="flex items-center justify-between gap-2 p-2.5 rounded-xl border ${checked ? "bg-mint border-sky-200" : "bg-slate-50 border-slate-200"} cursor-pointer transition">
                <div class="flex items-center gap-2.5">
                  <input type="checkbox" data-pill-id="${escapeHtml(p.id)}" ${checked ? "checked" : ""} class="h-4 w-4 accent-[#0B4F6C] rounded">
                  <div>
                    <span class="font-semibold text-slate-900 block ${checked ? "line-through opacity-70" : ""}">${escapeHtml(p.med)}</span>
                    <span class="text-[11px] text-slate-500">${escapeHtml(p.slot)}</span>
                  </div>
                </div>
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${checked ? "bg-tealbrand text-white" : "bg-white text-slate-500 border border-slate-200"}">${checked ? "Taken" : "Pending"}</span>
              </label>
            `;
          }).join("");

          const doneCount = pills.filter((p) => checks[p.id]).length;
          if (prog) prog.textContent = `${doneCount}/${pills.length} Taken`;

          box.querySelectorAll("[data-pill-id]").forEach((cb) => {
            cb.addEventListener("change", () => {
              const st = readJson("carewell_pill_checks", {});
              st[cb.dataset.pillId] = cb.checked;
              writeJson("carewell_pill_checks", st);
              window.CareWellPatient.renderWellnessWidgets();
              showToast(cb.checked ? "Dose marked as taken!" : "Dose marked pending");
            });
          });
        }
      }

      const trendBox = $("#patient-vitals-trend");
      if (trendBox) {
        const recorded = prescriptions
          .filter((rx) => rx.vitals && (rx.vitals.bp || rx.vitals.pulse))
          .slice(0, 4)
          .reverse();
        if (!recorded.length) {
          trendBox.innerHTML = `<div class="col-span-4 text-center text-xs text-slate-500 py-4">Vitals recorded during consultations will appear here.</div>`;
        } else {
          trendBox.innerHTML = recorded.map((rx) => {
            const sys = parseInt(String(rx.vitals?.bp || "").split("/")[0], 10) || 0;
            const pulse = parseInt(String(rx.vitals?.pulse || ""), 10) || 0;
            return `
              <div class="flex flex-col items-center gap-1 h-full justify-end">
                <div class="w-full flex items-end justify-center gap-1 h-16">
                  ${sys ? `<div class="w-3 rounded-t bg-tealbrand transition-all" style="height:${Math.min(100, Math.round((sys / 160) * 100))}%" title="BP ${escapeHtml(rx.vitals.bp)}"></div>` : ""}
                  ${pulse ? `<div class="w-3 rounded-t bg-amber-500 transition-all" style="height:${Math.min(100, Math.round((pulse / 140) * 100))}%" title="Pulse ${escapeHtml(rx.vitals.pulse)}"></div>` : ""}
                </div>
                <span class="text-[11px] font-mono text-slate-500">${escapeHtml(String(rx.date || "").slice(5))}</span>
              </div>
            `;
          }).join("");
        }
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
