/**
 * aroclin - Doctor OPD Workspace Engine (doctor.js)
 */

(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const { escapeHtml, clearClientSession, readJson, writeJson, showToast, refreshIcons } = window.CareWellCore;

  let activeDoctorId = "";
  let consultSeconds = 0;
  let consultTimerInterval = null;

  const DRUG_FORMULARY = [
    "Tab. Paracetamol 650mg TDS x 3d",
    "Tab. Pantocid 40mg OD (Empty stomach)",
    "Tab. Azithromycin 500mg OD x 3d",
    "Tab. Cetirizine 10mg HS x 5d",
    "Tab. Telmisartan 40mg OD (Morning)",
    "Tab. Amlodipine 5mg OD",
    "Tab. Metformin 500mg BD with meals",
    "Tab. Montelukast + Levocetirizine HS",
    "Syp. Paracetamol 250mg/5ml SOS",
    "ORS Hydration 2L/day"
  ];

  function startConsultTimer(reset = false) {
    if (reset) consultSeconds = 0;
    if (consultTimerInterval) clearInterval(consultTimerInterval);
    const updateDisplay = () => {
      const el = $("#doc-consult-timer");
      if (!el) return;
      const mins = String(Math.floor(consultSeconds / 60)).padStart(2, "0");
      const secs = String(consultSeconds % 60).padStart(2, "0");
      el.textContent = `${mins}:${secs}`;
    };
    updateDisplay();
    consultTimerInterval = setInterval(() => {
      consultSeconds += 1;
      updateDisplay();
    }, 1000);
  }

  function renderDrugPills(filter = "") {
    const wrap = $("#rx-drug-pills");
    if (!wrap) return;
    const q = filter.trim().toLowerCase();
    const list = DRUG_FORMULARY.filter((d) => !q || d.toLowerCase().includes(q)).slice(0, 8);
    wrap.innerHTML = list.map((drug) => `
      <button type="button" data-add-drug="${escapeHtml(drug)}" class="px-2 py-1 rounded-lg bg-white border border-sky-200 text-[10px] font-medium text-slate-700 hover:border-tealbrand hover:text-tealbrand transition">
        + ${escapeHtml(drug)}
      </button>
    `).join("") || `<span class="text-[10px] text-slate-400">No matching drug in formulary.</span>`;

    wrap.querySelectorAll("[data-add-drug]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const medsEl = $("#rx-doc-medicines");
        if (!medsEl) return;
        const val = medsEl.value.trim();
        const nextLine = btn.dataset.addDrug;
        medsEl.value = val ? `${val}\n${nextLine}` : nextLine;
        medsEl.dispatchEvent(new Event("input"));
        showToast(`Added ${nextLine.split(" ").slice(0, 2).join(" ")}`);
      });
    });
  }

  async function initDoctorApp() {
    bindAuth();
    document.addEventListener("click", (ev) => {
      const uiBtn = ev.target.closest("[data-doc-ui]");
      if (uiBtn) {
        const act = uiBtn.dataset.docUi;
        if (act === "toggle-leave") window.CareWellDoctor.toggleLeave();
        else if (act === "call-next") window.CareWellDoctor.callNextPatient();
        else if (act === "mark-done") window.CareWellDoctor.markConsultDone();
        else if (act === "view-history") window.CareWellDoctor.viewCurrentPatientHistory();
        else if (act === "print-rx") window.CareWellDoctor.printCurrentRx();
        return;
      }
      const modal = ev.target.closest("#doctor-modal-container");
      if (!modal) return;
      if (ev.target.closest("[data-close-doctor-modal]")) modal.innerHTML = "";
      else if (ev.target.closest("[data-print-modal]")) window.print();
    });
    try {
      const session = await window.CareWellApi.getSession();
      if (session.user.role !== "doctor" || !session.user.doctorId) throw new Error("Doctor access required.");
      activeDoctorId = session.user.doctorId;
      localStorage.setItem("carewell_doctor_auth_id", activeDoctorId);
      showWorkspace();
    } catch { showLogin(); }
  }

  function populateDoctorSelect() {
    const select = $("#doc-select-profile");
    if (!select) return;
    select.innerHTML = CareWellData.doctors.map((d) => `
      <option value="${d.id}" ${d.id === "ananya-rao" ? "selected" : ""}>
        ${escapeHtml(d.name)} (${escapeHtml(d.specialty)} · ${escapeHtml(d.location || "Pune")})
      </option>
    `).join("");
  }

  function bindAuth() {
    $("#form-doc-login")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = ($("#doc-select-profile")?.value || "").trim();
      const password = $("#doc-pin-input")?.value || "";
      try {
        const result = await window.CareWellApi.loginDoctor(username, password);
        activeDoctorId = result.doctor.id;
        localStorage.setItem("carewell_doctor_auth_id", activeDoctorId);
        localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
        showWorkspace();
      } catch (error) { showToast(error.message); }
    });

    $("#btn-doc-logout")?.addEventListener("click", () => {
      activeDoctorId = "";
      window.CareWellApi?.logout().catch(() => {});
      clearClientSession?.();
      showLogin();
      showToast("Doctor logged out.");
    });

    $("#form-doc-rx")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await handleSaveRx();
    });

    const rxTemplates = {
      fever: {
        diagnosis: "Acute Viral Fever",
        meds: "1. Tab Paracetamol 650mg SOS / TDS x 3 days\n2. Tab Pantocid 40mg OD before breakfast\n3. ORS Hydration 2L/day",
        advice: "Rest, plenty of warm fluids. Review after 3 days if fever persists."
      },
      acidity: {
        diagnosis: "Acute Gastritis / Acidity",
        meds: "1. Cap Pantoprazole + Domperidone OD empty stomach x 5 days\n2. Syp Sucralfate 10ml before meals\n3. Avoid spicy/oily food",
        advice: "Eat small light meals on time. Drink lukewarm water."
      },
      bp: {
        diagnosis: "Essential Hypertension Follow-up",
        meds: "1. Tab Telmisartan 40mg OD morning\n2. Low sodium diet (<5g salt/day)\n3. Daily 30-min brisk walk",
        advice: "Monitor BP twice weekly. Repeat Lipid Profile in 3 months."
      },
      skin: {
        diagnosis: "Allergic Contact Dermatitis",
        meds: "1. Tab Levocetirizine 5mg HS x 5 days\n2. Mometasone Furoate 0.1% Cream BD thin layer\n3. Gentle fragrance-free moisturizer",
        advice: "Avoid harsh soaps and direct sun exposure."
      },
      child: {
        diagnosis: "Pediatric Upper Respiratory Infection",
        meds: "1. Syp Paracetamol 250mg/5ml — 5ml SOS for fever\n2. Saline Nasal Drops 2 drops each nostril TDS\n3. Warm fluids & steam inhalation",
        advice: "Bring vaccination card on next follow-up."
      }
    };

    $$("[data-rx-tpl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tpl = rxTemplates[btn.dataset.rxTpl];
        if (!tpl) return;
        if ($("#rx-doc-diagnosis")) $("#rx-doc-diagnosis").value = tpl.diagnosis;
        if ($("#rx-doc-medicines")) $("#rx-doc-medicines").value = tpl.meds;
        if ($("#rx-doc-advice")) $("#rx-doc-advice").value = tpl.advice;
        showToast("Prescription template loaded.");
      });
    });

    $("#rx-drug-search")?.addEventListener("input", (e) => {
      renderDrugPills(e.target.value);
    });

    $$("[data-complaint]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const text = chip.dataset.complaint || "";
        const probInput = $("#rx-doc-problem");
        if (probInput) {
          const cur = probInput.value.trim();
          probInput.value = cur && !cur.toLowerCase().includes(text.toLowerCase()) ? `${cur}, ${text}` : text;
        }
        if ($("#curr-pat-problem")) $("#curr-pat-problem").textContent = $("#rx-doc-problem")?.value || text;
        if ($("#rx-doc-diagnosis") && !$("#rx-doc-diagnosis").value.trim()) {
          $("#rx-doc-diagnosis").value = text;
        }
        showToast(`Added complaint: ${text}`);
      });
    });

    $("#rx-doc-medicines")?.addEventListener("input", checkAllergyAndInteractions);
    $("#btn-doc-print-rx")?.addEventListener("click", () => window.CareWellDoctor.printCurrentRx());

    $$("[data-icd10]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if ($("#rx-doc-diagnosis")) $("#rx-doc-diagnosis").value = btn.dataset.icd10 || "";
        showToast(`ICD-10 set: ${btn.dataset.icd10}`);
      });
    });

    $("#btn-doc-dispatch-order")?.addEventListener("click", () => {
      const patName = $("#curr-pat-name")?.textContent || "Patient";
      const patId = $("#curr-pat-id")?.textContent || "CW-2048";
      const lab = $("#rx-lab-tests")?.value || "None";
      const meds = ($("#rx-doc-medicines")?.value || "").trim();
      const orders = readJson("carewell_lab_orders", []);
      orders.unshift({
        id: `ord-${Date.now()}`,
        patientId: patId,
        patientName: patName,
        labTest: lab,
        medicines: meds || "As prescribed",
        status: "Dispatched to Desk & Pharmacy",
        createdAt: new Date().toISOString()
      });
      writeJson("carewell_lab_orders", orders);
      showToast(`Lab (${lab}) & Pharmacy order dispatched to Front Desk for ${patName}!`);
    });

    const startDictation = (selector, button) => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        showToast("Voice dictation is not supported in this browser. Please type the entry.");
        return;
      }
      const rec = new SR();
      rec.lang = localStorage.getItem("carewell_lang_v2") === "hi" ? "hi-IN" : "en-IN";
      rec.interimResults = false;
      if (button) { button.disabled = true; button.dataset.originalLabel = button.textContent.trim(); button.textContent = "Listening…"; }
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || "";
        const target = $(selector);
        if (transcript && target) {
          target.value = selector === "#rx-doc-medicines" && target.value.trim()
            ? `${target.value.trim()}\n${transcript}`
            : transcript;
          target.dispatchEvent(new Event("input", { bubbles: true }));
          showToast(`Dictated: "${transcript}"`);
        }
      };
      rec.onerror = () => showToast("Voice dictation stopped.");
      rec.onend = () => {
        if (button) { button.disabled = false; button.textContent = button.dataset.originalLabel || "Voice Dictate"; }
      };
      try { rec.start(); } catch (error) { rec.onend?.(); showToast("Could not start voice dictation."); }
    };

    $("#btn-doc-voice-dictate")?.addEventListener("click", (event) => startDictation("#rx-doc-diagnosis", event.currentTarget));
    $("#btn-doc-voice-medicines")?.addEventListener("click", (event) => startDictation("#rx-doc-medicines", event.currentTarget));

    $("#btn-doc-copy-prev-rx")?.addEventListener("click", () => {
      const patId = $("#curr-pat-id")?.textContent?.trim() || "CW-2048";
      const rxList = readJson("carewell_prescriptions", []);
      const prev = rxList.find((r) => r.patientId === patId) || rxList[0];
      if (!prev) {
        showToast("No previous prescription found to copy.");
        return;
      }
      if ($("#rx-doc-medicines")) $("#rx-doc-medicines").value = prev.text || "";
      showToast(`Copied previous Rx from ${prev.date} (${prev.doctor})`);
    });

    ["#rx-doc-diagnosis", "#rx-doc-medicines", "#rx-doc-advice"].forEach((sel) => {
      $(sel)?.addEventListener("input", () => {
        const draft = {
          diagnosis: $("#rx-doc-diagnosis")?.value || "",
          medicines: $("#rx-doc-medicines")?.value || "",
          advice: $("#rx-doc-advice")?.value || ""
        };
        writeJson("carewell_rx_draft", draft);
        const status = $("#rx-autosave-status");
        if (status) status.textContent = "Draft saved";
      });
    });
  }

  function showLogin() {
    $("#doc-login-view")?.classList.remove("hidden");
    $("#doc-workspace-view")?.classList.add("hidden");
    $("#btn-doc-logout")?.classList.add("hidden");
    $("#doc-active-badge")?.classList.add("hidden");
    refreshIcons();
  }

  async function showWorkspace() {
    $("#doc-login-view")?.classList.add("hidden");
    $("#doc-workspace-view")?.classList.remove("hidden");
    $("#btn-doc-logout")?.classList.remove("hidden");
    $("#doc-active-badge")?.classList.remove("hidden");
    try {
      const wsRes = await fetch(`/api/doctor/${encodeURIComponent(activeDoctorId)}/workspace`, { credentials: "same-origin" });
      if (wsRes.ok) {
        const ws = await wsRes.json();
        if (Array.isArray(ws.appointments)) {
          writeJson("carewell_appointments", ws.appointments.map((a) => ({
            ...a,
            bookingId: a.id,
            phone: a.patientPhone,
            reason: a.problem
          })));
        }
        if (ws.queue) {
          writeJson("carewell_queue_state", { doctorId: activeDoctorId, current: ws.queue.currentToken || 1 });
        }
      }
    } catch (_) {}
    renderDoctorData();
    renderDrugPills();
    startConsultTimer(false);
    const draft = readJson("carewell_rx_draft", null);
    if (draft && $("#rx-doc-medicines") && !$("#rx-doc-medicines").value.trim() && draft.medicines) {
      $("#rx-doc-medicines").value = draft.medicines;
      if ($("#rx-autosave-status")) $("#rx-autosave-status").textContent = "Draft restored";
    }
    refreshIcons();
  }

  function renderDoctorData() {
    const doctor = CareWellData.doctors.find((d) => d.id === activeDoctorId) || CareWellData.doctors[0];
    const initials = doctor.name.replace(/^Dr\.\s*/i, "").split(/\s+/).map((p) => p[0]).join("");

    $("#doc-initials").textContent = initials;
    $("#doc-welcome-name").textContent = doctor.name;
    $("#doc-specialty-sub").textContent = `${doctor.specialty} · ${doctor.qualifications || "MBBS, MD"} · Consultation Fee: ₹${doctor.fee}`;
    $("#doc-room-tag").textContent = activeDoctorId === "vikram-shah" ? "OPD Room 2" : "OPD Room 1";

    // Queue & Active Patient
    const qState = readJson("carewell_queue_state", { doctorId: activeDoctorId, current: 1 });
    $("#doc-current-token-num").textContent = qState.current || 1;

    // Load upcoming waiting list for THIS doctor only
    const allAppointments = readJson("carewell_appointments", []);
    const doctorAppointments = allAppointments.filter((a) => a.doctorId === activeDoctorId && a.status !== "cancelled");
    const waitingList = $("#doc-waiting-list");
    if (waitingList) {
      if (doctorAppointments.length === 0) {
        waitingList.innerHTML = `
          <div class="p-3 rounded-xl bg-slate-50 text-slate-500 text-center">
            No patients are currently waiting for this doctor.
          </div>
        `;
      } else {
        waitingList.innerHTML = doctorAppointments.slice(0, 4).map((a, i) => `
          <div class="p-2.5 rounded-xl ${i === 0 ? "bg-mint border border-sky-200" : "bg-slate-50 border border-slate-200"} flex items-center justify-between text-xs">
            <div>
              <span class="font-bold text-slate-800">Token ${escapeHtml(a.tokenNo || (qState.current + i + 1))}: ${escapeHtml(a.patientName)}</span>
              <span class="text-[11px] text-slate-500 block">${escapeHtml(a.reason || "OPD Checkup")}</span>
            </div>
            <span class="px-2 py-0.5 rounded text-[11px] ${i === 0 ? "bg-tealbrand text-white font-bold" : "text-slate-500 font-mono"}">
              ${i === 0 ? "Next" : escapeHtml(a.slot || "—")}
            </span>
          </div>
        `).join("");
      }
    }

    // Set Active Patient In Room details
    const activePatient = doctorAppointments[0] || null;
    if (!activePatient) {
      $("#curr-pat-name").textContent = "No patient in queue";
      $("#curr-pat-id").textContent = "—";
      $("#curr-pat-demographics").textContent = "—";
      $("#curr-pat-phone").textContent = "—";
      $("#curr-pat-problem").textContent = "—";
      if ($("#rx-doc-problem")) $("#rx-doc-problem").value = "";
      $("#rx-doc-patient-name").value = "";
    } else {
      $("#curr-pat-name").textContent = activePatient.patientName;
      $("#curr-pat-id").textContent = activePatient.patientId || activePatient.bookingId || "—";
      $("#curr-pat-demographics").textContent = `${activePatient.age ? `${activePatient.age} yrs` : "Age unrecorded"}`;
      $("#curr-pat-phone").textContent = activePatient.phone ? `+91 ${activePatient.phone}` : "—";
      $("#curr-pat-problem").textContent = activePatient.reason || "General OPD consultation";
      if ($("#rx-doc-problem")) $("#rx-doc-problem").value = activePatient.reason || "";
      $("#rx-doc-patient-name").value = `${activePatient.patientName} (${activePatient.patientId || activePatient.bookingId || ""})`;
    }
    checkAllergyAndInteractions();

    // Calculate this doctor's own personal confirmed bookings
    const seenCount = doctorAppointments.length;
    const personalEarnings = seenCount * (doctor.fee || doctor.fees || 500);
    const dayStatsBox = document.querySelector("#doc-workspace-view .bg-mint .space-y-2");
    if (dayStatsBox) {
      dayStatsBox.innerHTML = `
        <div class="flex justify-between py-1 border-b border-sky-200/60 text-xs">
          <span class="text-slate-600">Confirmed Bookings:</span>
          <span class="font-bold text-slate-900">${seenCount} Patients</span>
        </div>
        <div class="flex justify-between py-1 border-b border-sky-200/60 text-xs">
          <span class="text-slate-600">Estimated Consultation Fee:</span>
          <span class="font-bold text-tealbrand">₹${personalEarnings.toLocaleString("en-IN")}</span>
        </div>
        <div class="flex justify-between py-1 text-xs">
          <span class="text-slate-600">Current Queue Token:</span>
          <span class="font-medium text-slate-900">#${qState.current || 1}</span>
        </div>
      `;
    }

    // Check if doctor has blocked tomorrow
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];
    const blocks = readJson("carewell_blocks", []);
    const isBlocked = blocks.some((b) => b.doctorId === activeDoctorId && b.date === tomorrow);
    const leaveBtn = $("#btn-doc-leave-status");
    if (leaveBtn) {
      leaveBtn.textContent = isBlocked ? "Leave active (mark available)" : "Mark unavailable (take leave)";
    }
  }

  function getActivePatientAllergies() {
    const patId = $("#curr-pat-id")?.textContent?.trim() || "";
    if (!patId || patId === "—") return [];
    const patients = readJson("carewell_patients", []);
    const found = patients.find((p) => p.id === patId || p.bookingId === patId);
    if (found && Array.isArray(found.allergies) && found.allergies.length > 0) {
      return found.allergies;
    }
    return [];
  }

  function checkAllergyAndInteractions() {
    const banner = $("#rx-alert-banner");
    const alertText = $("#rx-alert-text");
    if (!banner || !alertText) return;
    const meds = ($("#rx-doc-medicines")?.value || "").toLowerCase();
    const allergies = getActivePatientAllergies();
    const warnings = [];

    const allergyMap = {
      penicillin: ["penicillin", "amoxicillin", "augmentin", "ampicillin"],
      sulfa: ["sulfa", "sulfamethoxazole", "cotrimoxazole", "bactrim"]
    };

    allergies.forEach((alg) => {
      const key = alg.toLowerCase();
      const triggers = allergyMap[key] || [key];
      if (triggers.some((t) => meds.includes(t))) {
        warnings.push(`ALLERGY CONFLICT: Patient is allergic to ${alg}! Avoid prescribing matching beta-lactam/sulfa agent.`);
      }
    });

    if (meds.includes("ibuprofen") && meds.includes("telmisartan")) {
      warnings.push("DRUG INTERACTION: Ibuprofen + Telmisartan may reduce antihypertensive effect and stress renal function.");
    }
    if (meds.includes("azithromycin") && meds.includes("ondansetron")) {
      warnings.push("DRUG INTERACTION: Azithromycin + Ondansetron carries additive QT-prolongation risk.");
    }

    if (warnings.length > 0) {
      alertText.innerHTML = warnings.join(" <br> ");
      banner.classList.remove("hidden");
    } else if (allergies.length > 0) {
      alertText.textContent = `Known Patient Allergies: ${allergies.join(", ")} (No conflict in current Rx)`;
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  async function handleSaveRx() {
    const doctor = CareWellData.doctors.find((d) => d.id === activeDoctorId) || CareWellData.doctors[0];
    const medicines = $("#rx-doc-medicines").value.trim();
    const advice = $("#rx-doc-advice").value.trim();
    const diagnosis = $("#rx-doc-diagnosis").value.trim();

    if (!medicines) {
      showToast("Please enter prescribed medicines.");
      return;
    }

    const fullRxText = `${diagnosis ? `Diagnosis: ${diagnosis}\n\n` : ""}Medicines:\n${medicines}\n\nLab Tests: ${$("#rx-lab-tests")?.value || "None"}\nAdvice: ${advice}${$("#rx-doc-followup-date")?.value ? `\nFollow-up Date: ${$("#rx-doc-followup-date").value}` : ""}`;
    const vitals = {
      bp: $("#rx-vitals-bp")?.value.trim() || "",
      pulse: $("#rx-vitals-pulse")?.value.trim() || "",
      temp: $("#rx-vitals-temp")?.value.trim() || "",
      spo2: $("#rx-vitals-spo2")?.value.trim() || ""
    };

    const rxList = readJson("carewell_prescriptions", []);
    const patientName = $("#curr-pat-name")?.textContent || "Patient";
    const patientId = $("#curr-pat-id")?.textContent || "";
    if (!patientId || patientId === "—") {
      showToast("Select a valid patient from the queue before saving an Rx.");
      return;
    }
    const medLines = medicines.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const labVal = $("#rx-lab-tests")?.value || "";
    const labArr = labVal && labVal !== "None / Clinical Observation Only" ? [labVal] : [];
    let serverPrescription = null;
    try {
      const response = await window.CareWellApi.createPrescription({
        patientId,
        patientName,
        doctorId: activeDoctorId,
        diagnosis,
        vitals,
        medicines: medLines,
        labTests: labArr,
        notes: advice,
        followupDate: $("#rx-doc-followup-date")?.value || ""
      });
      serverPrescription = response.prescription;
    } catch (error) {
      showToast(`Prescription could not be saved to the clinic server: ${error.message}`);
      return;
    }
    const rxId = serverPrescription?.id || `rx-${Date.now()}`;
    rxList.unshift({
      id: rxId,
      patientName,
      patientId,
      date: serverPrescription?.date || new Date().toISOString().split("T")[0],
      doctor: serverPrescription?.doctorName || doctor.name,
      vitals: serverPrescription?.vitals || vitals,
      text: fullRxText,
      diagnosis,
      medicines,
      labTests: $("#rx-lab-tests")?.value || "None",
      advice,
      pdfUrl: serverPrescription?.pdfUrl || "",
      createdAt: new Date().toISOString()
    });
    writeJson("carewell_prescriptions", rxList);

    const phone = $("#curr-pat-phone")?.textContent?.replace(/\D/g, "") || "9811111111";
    // The PDF endpoint is protected; direct patients to the portal so their
    // patient login can authorize the download.
    const prescriptionUrl = new URL("/patient", location.origin).href;
    if (window.CareWellAutomation) {
      window.CareWellAutomation.enqueueWhatsApp({
        phone,
        patient: patientName,
        kind: "Prescription PDF",
        text: `${doctor.name} has prepared your clinic prescription. Sign in to the Patient Portal to download the PDF: ${prescriptionUrl}`,
        dueAt: Date.now()
      });
    }

    const followupDate = $("#rx-doc-followup-date")?.value;
    if (followupDate && window.CareWellAutomation) {
      window.CareWellAutomation.scheduleFollowup({
        patientId,
        patient: patientName,
        phone,
        reason: diagnosis || "clinic follow-up",
        dueDate: followupDate,
        doctor: doctor.name
      });
    }

    showToast("Prescription saved. Review it and choose Print / Save PDF; the patient alert is ready in the outbox.");
    window.CareWellDoctor.printCurrentRx();
  }

  // Public Doctor Actions
  window.CareWellDoctor = {
    async callNextPatient() {
      const qState = readJson("carewell_queue_state", { doctorId: activeDoctorId, current: 1 });
      qState.current = (Number(qState.current) || 0) + 1;
      try {
        if (activeDoctorId && window.CareWellApi?.callDoctorNextQueue) {
          const res = await window.CareWellApi.callDoctorNextQueue(activeDoctorId);
          if (res?.currentToken) qState.current = Number(res.currentToken);
        }
      } catch (_) {}
      writeJson("carewell_queue_state", qState);
      window.CareWellApi?.syncQueue({ doctorId: activeDoctorId, currentToken: qState.current }).catch(() => {});
      const doc = CareWellData.doctors.find((d) => d.id === activeDoctorId) || CareWellData.doctors[0];
      if ("speechSynthesis" in window) {
        try {
          const u = new SpeechSynthesisUtterance(`Token number ${qState.current}, ${doc.name} ke paas aaiye.`);
          u.lang = "hi-IN";
          window.speechSynthesis.speak(u);
        } catch (e) {}
      }
      showToast(`Token ${qState.current} called into OPD Room!`);
      startConsultTimer(true);
      renderDoctorData();
    },

    async markConsultDone() {
      const patientId = $("#curr-pat-id")?.textContent?.trim() || "";
      const appointments = readJson("carewell_appointments", []);
      const appointment = appointments.find((item) => (
        (patientId && (item.patientId === patientId || item.bookingId === patientId || item.id === patientId))
        && !["done", "cancelled", "noshow"].includes(item.status)
      )) || appointments.find((item) => item.doctorId === activeDoctorId && !["done", "cancelled", "noshow"].includes(item.status));

      if (!appointment) {
        showToast("No active consultation found in queue.");
        return;
      }
      try {
        await window.CareWellApi?.updateAppointmentStatus?.(appointment.id, { status: "done" });
      } catch (err) {
        showToast(err?.message || "Could not update appointment on server.");
      }
      appointment.status = "done";
      appointment.completedAt = new Date().toISOString();
      writeJson("carewell_appointments", appointments);

      const phone = ($("#curr-pat-phone")?.textContent || appointment.phone || appointment.patientPhone || "").replace(/\D/g, "");
      if (window.CareWellAutomation && phone.length === 10) {
        window.CareWellAutomation.scheduleReviewRequest({
          id: appointment.id,
          patientId: appointment.patientId || patientId,
          patientName: $("#curr-pat-name")?.textContent || appointment.patientName || "Patient",
          phone
        });
      }
      showToast("Consultation marked complete.");
      await window.CareWellDoctor.callNextPatient();
    },

    viewCurrentPatientHistory() {
      const modal = $("#doctor-modal-container");
      if (!modal) return;
      const patientId = $("#curr-pat-id")?.textContent?.trim() || "";
      const patName = $("#curr-pat-name")?.textContent?.trim() || "Patient";
      const visits = readJson("carewell_visits", []).filter((v) => !patientId || v.patientId === patientId);
      const reports = readJson("carewell_reports", []).filter((r) => !patientId || r.patientId === patientId);
      modal.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-lg p-6 sm:p-7">
            <div class="flex items-center justify-between border-b border-sky-100 pb-3">
              <div>
                <h3 class="font-display text-lg font-bold text-slate-900">Patient Clinical History (${escapeHtml(patName)}${patientId ? ` · ${escapeHtml(patientId)}` : ""})</h3>
                <p class="text-xs text-slate-500">Previous OPD visits and lab diagnostics</p>
              </div>
              <button type="button" data-close-doctor-modal class="h-9 w-9 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100">×</button>
            </div>
            <div class="mt-4 space-y-4 text-xs max-h-[60vh] overflow-y-auto">
              <div>
                <h4 class="font-bold text-tealbrand uppercase tracking-wider text-[11px] mb-2">Recent Visits</h4>
                <div class="space-y-1.5">
                  ${visits.map((v) => `<div class="p-2.5 rounded-xl bg-mint/60 border border-sky-100 flex justify-between"><span class="font-semibold text-slate-800">${escapeHtml(v.label)}</span><span class="font-mono text-slate-500">${escapeHtml(v.date)}</span></div>`).join("") || "<p class='text-slate-400'>No prior visits</p>"}
                </div>
              </div>
              <div>
                <h4 class="font-bold text-tealbrand uppercase tracking-wider text-[11px] mb-2">Lab &amp; Diagnostic Reports</h4>
                <div class="space-y-1.5">
                  ${reports.map((r) => `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200"><div class="flex justify-between font-semibold text-slate-900"><span>${escapeHtml(r.name)} (${escapeHtml(r.type)})</span><span class="font-mono text-slate-500">${escapeHtml(r.date)}</span></div><p class="text-slate-600 mt-0.5">${escapeHtml(r.note)}</p></div>`).join("") || "<p class='text-slate-400'>No lab reports</p>"}
                </div>
              </div>
            </div>
          </div>
        </div>`;
      modal.querySelector("[data-close-doctor-modal]")?.addEventListener("click", () => { modal.innerHTML = ""; });
    },

    async toggleLeave() {
      if (!activeDoctorId) return;
      try {
        const res = await window.CareWellApi?.setDoctorLeave?.(activeDoctorId);
        const doc = CareWellData.doctors.find((d) => d.id === activeDoctorId);
        if (doc && typeof res?.isOnLeave === "boolean") doc.isOnLeave = res.isOnLeave;
        showToast(res?.message || "OPD leave status updated.");
      } catch (err) {
        showToast(err?.message || "Could not update leave status.");
      }
      renderDoctorData();
    },

    printCurrentRx() {
      const doctor = CareWellData.doctors.find((d) => d.id === activeDoctorId) || CareWellData.doctors[0];
      const regNo = doctor.regNo || "Verified Clinic Practitioner";
      const patName = $("#curr-pat-name")?.textContent || "Patient";
      const patId = $("#curr-pat-id")?.textContent || "—";
      const problem = $("#rx-doc-problem")?.value.trim() || $("#curr-pat-problem")?.textContent?.trim() || "OPD Consultation";
      const diagnosis = $("#rx-doc-diagnosis")?.value.trim() || "Clinical Assessment";
      const meds = $("#rx-doc-medicines")?.value.trim() || "No medicines entered";
      const advice = $("#rx-doc-advice")?.value.trim() || "—";
      const followUp = $("#rx-doc-followup-date")?.value || "As advised";
      const bp = $("#rx-vitals-bp")?.value.trim() || "—";
      const pulse = $("#rx-vitals-pulse")?.value.trim() || "—";
      const temp = $("#rx-vitals-temp")?.value.trim() || "—";
      const spo2 = $("#rx-vitals-spo2")?.value.trim() || "—";
      const lab = $("#rx-lab-tests")?.value || "None";

      const modal = $("#doctor-modal-container");
      if (!modal) return;
      modal.innerHTML = `
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div id="printable-rx" class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-2xl p-6 sm:p-8 max-h-[90vh] overflow-y-auto">
            <div class="border-b-2 border-tealbrand pb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 class="font-display text-2xl font-bold text-tealbrand">aroclin Multi-Speciality Clinic</h3>
                <p class="text-xs text-slate-500">214, MG Road, Camp, Pune 411001 · Ph: +91 20 2634 8800</p>
              </div>
              <div class="text-right text-xs">
                <p class="font-bold text-slate-900">${escapeHtml(doctor.name)}</p>
                <p class="text-slate-600">${escapeHtml(doctor.qualifications || "MBBS, MD")} · ${escapeHtml(doctor.specialty)}</p>
                <p class="font-mono text-[11px] text-tealbrand font-semibold">Reg. No: ${escapeHtml(regNo)}</p>
              </div>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 my-4 p-3 rounded-2xl bg-mint border border-sky-100 text-xs">
              <div><span class="text-slate-500 block text-[10px]">Patient</span><strong>${escapeHtml(patName)} (${escapeHtml(patId)})</strong></div>
              <div><span class="text-slate-500 block text-[10px]">Date</span><strong>${new Date().toLocaleDateString("en-IN")}</strong></div>
              <div><span class="text-slate-500 block text-[10px]">BP / Pulse</span><strong class="font-mono">${escapeHtml(bp)} · ${escapeHtml(pulse)}</strong></div>
              <div><span class="text-slate-500 block text-[10px]">Temp / SpO2</span><strong class="font-mono">${escapeHtml(temp)} · ${escapeHtml(spo2)}</strong></div>
            </div>

            <div class="space-y-3 text-xs">
              <div>
                <span class="font-bold uppercase tracking-wider text-[10px] text-slate-500">Chief Complaint &amp; Diagnosis</span>
                <p class="font-semibold text-slate-900 mt-0.5">${escapeHtml(problem)} &mdash; <span class="text-tealbrand">${escapeHtml(diagnosis)}</span></p>
              </div>
              <div class="p-4 rounded-2xl border border-sky-100 bg-slate-50">
                <span class="font-display text-lg font-bold text-tealbrand block mb-1">℞ Prescribed Medicines</span>
                <pre class="whitespace-pre-wrap font-mono text-xs text-slate-800 leading-relaxed">${escapeHtml(meds)}</pre>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span class="font-bold uppercase tracking-wider text-[10px] text-slate-500">Recommended Lab Tests</span>
                  <p class="text-slate-800 mt-0.5">${escapeHtml(lab)}</p>
                </div>
                <div>
                  <span class="font-bold uppercase tracking-wider text-[10px] text-slate-500">Advice &amp; Follow-up</span>
                  <p class="text-slate-800 mt-0.5">${escapeHtml(advice)} (Next: <strong>${escapeHtml(followUp)}</strong>)</p>
                </div>
              </div>
            </div>

            <div class="mt-6 pt-4 border-t border-slate-200 flex items-end justify-between">
              <div class="text-[11px] text-slate-500">
                <p>Digitally signed OPD Prescription</p>
                <p class="font-mono">Verified via aroclin Clinical Desk</p>
              </div>
              <div class="text-right">
                <p class="font-display italic text-xl text-tealbrand font-bold border-b border-slate-400 px-3 pb-0.5">${escapeHtml(doctor.name)}</p>
                <p class="text-[10px] font-mono text-slate-600 mt-1">${escapeHtml(regNo)} · Authorised Signatory</p>
              </div>
            </div>

            <div class="mt-5 flex justify-end gap-2 print:hidden">
              <button type="button" data-print-modal class="px-4 py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54]">Print Rx</button>
              <button type="button" data-close-doctor-modal class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Close</button>
            </div>
          </div>
        </div>`;
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    initDoctorApp();
    let idleTimer;
    const resetIdle = () => {
      clearTimeout(idleTimer);
      if (activeDoctorId) {
        idleTimer = setTimeout(() => {
          clearClientSession?.();
          showToast("Auto-logged out after 5 min inactivity for patient privacy.");
          showLogin();
        }, 5 * 60 * 1000);
      }
    };
    ["mousemove", "keydown", "click"].forEach((ev) => document.addEventListener(ev, resetIdle));
    resetIdle();
  });
})();
