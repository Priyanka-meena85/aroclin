/**
 * aroclin - Full System Engine (system.js)
 * Implements:
 * 1. Live Token / Queue System (No 2-hour wait, live tracking, 15-min WhatsApp alerts)
 * 2. WhatsApp Automation (1-Confirm, 2-Cancel, Auto-booking chat, Reminders, Outbox)
 * 3. AI Calling System (100% Missed Call Recovery, Interactive Voice Agent, Auto-booking)
 * 4. Patient Portal (Email & Password / Google Auth, Family Profiles, Prescriptions PDF, Reports, Visit Timeline)
 * 5. Admin Dashboard / Clinic Desk (Today's Bookings, No-Show 3%, Appointments Manager, Patients Manager with Add Rx & Upload Report, Doctors Manager, Follow-up System, Reports & Analytics, Slot Control)
 */

(function () {
  "use strict";

  const $s = (selector) => document.querySelector(selector);
  const $$s = (selector) => document.querySelectorAll(selector);
  const {
    escapeHtml: sEscapeHtml,
    readJson: sReadJson,
    writeJson: sWriteJson,
    refreshIcons: sRefreshIcons,
    showToast: sShowToast
  } = window.CareWellCore;

  // --- SEEDING SYSTEM DATA ---
  function initSystemStorage() {
    // 1. Prescriptions
    if (!localStorage.getItem("carewell_prescriptions")) {
      sWriteJson("carewell_prescriptions", CareWellData.records?.prescriptions || []);
    }
    // 2. Reports
    if (!localStorage.getItem("carewell_reports")) {
      sWriteJson("carewell_reports", CareWellData.records?.reports || []);
    }
    // 3. Visits
    if (!localStorage.getItem("carewell_visits")) {
      sWriteJson("carewell_visits", CareWellData.records?.visits || []);
    }
    // 4. Follow-ups
    if (!localStorage.getItem("carewell_followups")) {
      sWriteJson("carewell_followups", CareWellData.records?.followups || []);
    }
    // 5. Missed Calls
    if (!localStorage.getItem("carewell_calls")) {
      sWriteJson("carewell_calls", CareWellData.records?.calls || []);
    }
    // 6. Queue State
    if (!localStorage.getItem("carewell_queue_state")) {
      sWriteJson("carewell_queue_state", {
        doctorId: "ananya-rao",
        current: 8,
        yourToken: 12,
        avgMinsPerPatient: 7.5
      });
    }
    // 7. WhatsApp Simulator Chat
    if (!localStorage.getItem("carewell_wa_chat")) {
      sWriteJson("carewell_wa_chat", [
        {
          sender: "bot",
          time: "10:30 AM",
          text: "Hello Riya, your appointment with Dr. Ananya Rao is scheduled for tomorrow at 11:30 AM.\nToken No: 12 (Booking ID: CW-2048).\n\nReply:\n1 to confirm\n2 to cancel"
        }
      ]);
    }
    // 8. Outbox initial
    if (!localStorage.getItem("carewell_outbox")) {
      sWriteJson("carewell_outbox", [
        {
          id: "out-101",
          phone: "9811111111",
          patient: "Riya Sharma",
          kind: "1 Din Pehle Reminder",
          text: "Your appointment with Dr. Ananya Rao is tomorrow at 11:30 AM. Token No. 12. Reply 1 to confirm or 2 to cancel.",
          status: "Delivered",
          createdAt: new Date(Date.now() - 3600000).toISOString()
        },
        {
          id: "out-102",
          phone: "9811111111",
          patient: "Suresh Sharma",
          kind: "Follow-up",
          text: "Hello Suresh, it has been six months since your blood pressure checkup. Reply to book an appointment with Dr. Vikram Shah.",
          status: "Read",
          createdAt: new Date(Date.now() - 86400000).toISOString()
        }
      ]);
    }
  }

  // -------------------------------------------------------------
  // 1. LIVE QUEUE & TOKEN SYSTEM (#queue-panel)
  // -------------------------------------------------------------
  function renderQueuePanel() {
    const container = $s("#queue-panel");
    if (!container) return;

    const qState = sReadJson("carewell_queue_state", {
      doctorId: "ananya-rao",
      current: 8,
      yourToken: 12,
      avgMinsPerPatient: 7.5
    });

    const doctor = CareWellData.doctors.find((d) => d.id === qState.doctorId) || CareWellData.doctors[0];
    const diff = Math.max(0, qState.yourToken - qState.current);
    const estMinutes = Math.round(diff * qState.avgMinsPerPatient);
    const leaveTime = new Date(Date.now() + Math.max(0, estMinutes - 10) * 60000).toLocaleTimeString("en-IN", {
      hour: "numeric",
      minute: "2-digit"
    });

    let waitMessage = "";
    let waitBadgeColor = "bg-mint text-tealbrand border-sky-200";
    if (diff === 0) {
      waitMessage = "It is your turn. Please proceed to the doctor's room.";
      waitBadgeColor = "bg-amber-100 text-amber-900 border-amber-300 animate-pulse";
    } else if (diff === 1) {
      waitMessage = "You are next. Please wait outside the doctor's room (approximately 5–7 minutes).";
      waitBadgeColor = "bg-orange-100 text-orange-800 border-orange-300";
    } else {
      waitMessage = `Approximately ${estMinutes} minutes · You may leave home at ${leaveTime}.`;
    }

    container.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <!-- Main Token Status Card -->
        <div class="lg:col-span-2 bg-white rounded-3xl border border-sky-100 p-6 sm:p-8 shadow-sm">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sky-100 pb-5">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-mint text-tealbrand border border-sky-200">
                  <span class="w-2 h-2 rounded-full bg-tealbrand animate-ping"></span> Live Queue Active
                </span>
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                  <span class="icon icon-clock icon-xs text-tealbrand"></span> Updates in <span id="queue-countdown-sec">${window.__carewellQueueCountdown || 90}</span>s
                </span>
              </div>
              <h3 class="text-xl font-display text-slate-900 mt-2">${sEscapeHtml(doctor.name)} · OPD Room 1</h3>
              <p class="text-xs text-slate-500">${sEscapeHtml(doctor.specialty)} · ${sEscapeHtml(doctor.timing || "Monday to Saturday")}</p>
            </div>
            <div>
              <label for="queue-doctor-select" class="text-xs font-semibold text-slate-600 block mb-1">Select a doctor</label>
              <select id="queue-doctor-select" class="h-10 px-3 text-sm rounded-xl border border-sky-200 bg-white outline-none">
                ${CareWellData.doctors.map((d) => `<option value="${d.id}" ${d.id === qState.doctorId ? "selected" : ""}>${sEscapeHtml(d.name)} (${sEscapeHtml(d.specialty)})</option>`).join("")}
              </select>
            </div>
          </div>

          <!-- Tokens Display Grid -->
          <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div class="bg-gradient-to-br from-[#083D54] to-tealbrand rounded-2xl p-5 text-white flex flex-col justify-between shadow-sm">
              <div>
                <p class="text-xs font-medium text-sky-100 uppercase tracking-wider">Now serving</p>
                <div class="flex items-baseline gap-2 mt-2">
                  <span class="text-5xl font-display font-bold">Token ${qState.current}</span>
                </div>
              </div>
              <p class="text-xs text-sky-100/90 mt-4 flex items-center gap-1">
                <span class="icon icon-user text-tealbrand"></span> Doctor checkup in progress
              </p>
            </div>

            <div class="bg-mint rounded-2xl p-5 border border-sky-200 flex flex-col justify-between">
              <div>
                <div class="flex items-center justify-between">
                  <p class="text-xs font-semibold text-tealbrand uppercase tracking-wider">Your token</p>
                  <span class="text-xs px-2 py-0.5 rounded-full bg-white border border-sky-200 text-slate-600 font-mono">CW-2048</span>
                </div>
                <div class="flex items-baseline gap-2 mt-2">
                  <span class="text-5xl font-display font-bold text-slate-900">Token ${qState.yourToken}</span>
                </div>
              </div>
              <div class="mt-4 flex items-center justify-between text-xs text-slate-600">
                <span><strong>${diff}</strong> patients ahead</span>
                <span class="font-medium text-tealbrand">Alert 15 minutes before</span>
              </div>
            </div>
          </div>

          <!-- Estimated Waiting & Alert Box -->
          <div class="mt-5 p-4 rounded-2xl border ${waitBadgeColor} flex items-start gap-3">
            <span class="p-2 rounded-xl bg-white/80 shrink-0 text-tealbrand">
              <span class="icon icon-clock"></span>
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-xs font-semibold uppercase tracking-wider">Estimated wait time</p>
              <p class="text-sm sm:text-base font-semibold mt-0.5">${waitMessage}</p>
              <p class="text-xs text-slate-600 mt-1">
                <span class="icon icon-radio text-tealbrand"></span>
                We will send a WhatsApp reminder <strong>15 minutes before your turn</strong>.
              </p>
              ${diff > 0 ? `
                <div class="mt-2.5 flex flex-wrap gap-1.5">
                  ${Array.from({ length: Math.min(diff, 4) }, (_, i) => {
                    const tok = qState.current + i + 1;
                    const mins = Math.round((i + 1) * qState.avgMinsPerPatient);
                    return `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/90 border border-sky-200 text-slate-700">Token #${tok} (~${mins} min)</span>`;
                  }).join("")}
                </div>
              ` : ""}
            </div>
          </div>

          <!-- Live Visual Stepper Queue Progression Line -->
          <div class="mt-5 p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div class="flex flex-col gap-1.5 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between text-xs mb-3">
              <span class="font-semibold text-slate-800 flex items-center gap-1.5">
                <span class="icon icon-heart text-tealbrand"></span>
                Live queue progress
              </span>
              <span class="text-tealbrand font-mono font-medium">Now serving: ${qState.current}</span>
            </div>
            <div class="queue-timeline-track flex items-center gap-2 overflow-x-auto pb-1">
              ${[...new Set([qState.current - 1, qState.current, qState.current + 1, qState.yourToken])].map((t, idx, timeline) => {
                const isPast = t < qState.current;
                const isCurrent = t === qState.current;
                const isUser = t === qState.yourToken;
                return `
                  <div class="queue-timeline-step shrink-0 flex items-center gap-2">
                    <div class="queue-token-label px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${
                      isCurrent
                        ? "bg-tealbrand text-white ring-2 ring-sky-200 ring-offset-1 shadow-xs"
                        : isUser
                        ? "bg-amber-100 text-amber-900 border border-amber-300 font-bold"
                        : isPast
                        ? "bg-slate-200/80 text-slate-400 line-through"
                        : "bg-white text-slate-700 border border-slate-200"
                    }">
                      ${isCurrent ? '<span class="w-2 h-2 rounded-full bg-white animate-ping"></span> NOW: ' : ""}
                      Token ${t} ${isUser ? " (You)" : ""}
                    </div>
                    ${idx < timeline.length - 1 ? '<span class="icon icon-arrow-right text-slate-300"></span>' : ""}
                  </div>
                `;
              }).join("")}
            </div>
          </div>

          <!-- Quick Token Status Check -->
          <div class="mt-5 pt-4 border-t border-sky-100">
            <label class="text-xs font-semibold text-slate-700 block mb-1.5">Check another token or phone number</label>
            <div class="flex min-w-0 gap-2">
              <input id="queue-lookup-input" type="text" aria-label="Token number or mobile number" placeholder="Token number or mobile" class="h-11 min-w-0 w-full px-3.5 text-sm flex-1 rounded-xl border border-sky-200 outline-none focus:border-tealbrand">
              <button id="queue-lookup-btn" type="button" class="h-11 shrink-0 px-4 sm:px-5 rounded-xl bg-tealbrand text-sm font-semibold text-white hover:bg-[#083D54]">Check</button>
            </div>
            <p id="queue-lookup-result" class="text-xs mt-2 font-medium text-tealbrand hidden"></p>
          </div>
        </div>

        <!-- Patient Smart Queue Benefits & Portal Gateway -->
        <div class="bg-white rounded-3xl border border-sky-100 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div class="flex items-center gap-2 text-tealbrand font-semibold text-sm">
              <span class="icon icon-shield text-tealbrand"></span>
              <span>Zero Wait-Time Guarantee</span>
            </div>
            <p class="text-xs text-slate-500 mt-1">Benefits of the aroclin smart queue:</p>

            <div class="mt-4 space-y-2.5 text-xs text-slate-600">
              <div class="flex items-start gap-2">
                <span class="icon icon-check text-tealbrand"></span>
                <span>Arrive when your turn is near and avoid long waits in the clinic.</span>
              </div>
              <div class="flex items-start gap-2">
                <span class="icon icon-check text-tealbrand"></span>
                <span>Receive a WhatsApp reminder <strong>15 minutes before your turn</strong>.</span>
              </div>
              <div class="flex items-start gap-2">
                <span class="icon icon-check text-tealbrand"></span>
                <span>Access prescriptions and reports in your digital patient portal.</span>
              </div>
            </div>

            <!-- Patient Portal Callout -->
            <div class="mt-5 p-4 rounded-2xl bg-mint border border-sky-200">
              <p class="text-xs font-bold text-tealbrand">Already Booked / Visited?</p>
              <p class="text-[11px] text-slate-600 mt-0.5">View and download your prescriptions and lab reports:</p>
              <a href="/patient" class="mt-3 inline-flex items-center justify-center gap-1.5 w-full py-2 rounded-xl bg-tealbrand text-white text-xs font-semibold hover:bg-[#083D54] transition shadow-2xs">
                <span class="icon icon-user"></span> Open Patient Portal →
              </a>
            </div>
          </div>

          <div class="mt-5 pt-4 border-t border-slate-100 space-y-2.5">
            <button id="btn-next-token" type="button" class="w-full py-2.5 px-4 rounded-xl bg-tealbrand hover:bg-[#083D54] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition">
              <span class="icon icon-arrow-right text-white"></span> Call Next Patient -> WhatsApp Auto-Alert Goes
            </button>
            <details class="text-[11px] text-slate-400 cursor-pointer">
              <summary class="hover:text-slate-600 font-medium">More Demo Queue Controls</summary>
              <div class="mt-2 space-y-2 pt-2">
                <button id="btn-trigger-wa-alert" type="button" class="w-full py-2 rounded-lg bg-mint text-tealbrand hover:bg-sky-100 text-xs font-medium flex items-center justify-center gap-1.5">
                  <span class="icon icon-message"></span> Simulate 15-Min Alert
                </button>
                <button id="btn-reset-queue" type="button" class="w-full py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium flex items-center justify-center gap-1.5">
                  Reset Queue to Token #8
                </button>
              </div>
            </details>
          </div>
        </div>
      </div>
    `;

    // Event Bindings
    $s("#queue-doctor-select")?.addEventListener("change", (e) => {
      qState.doctorId = e.target.value;
      sWriteJson("carewell_queue_state", qState);
      renderQueuePanel();
      sRefreshIcons();
    });

    $s("#btn-next-token")?.addEventListener("click", () => {
      advanceQueueToken();
    });

    $s("#btn-trigger-wa-alert")?.addEventListener("click", () => {
      sendAutomatedWhatsApp("9811111111", "Riya Sharma", `Reminder: Token No. ${qState.yourToken} - your turn is expected in about 15 minutes.`);
      sShowToast("15-Min WhatsApp alert patient ko bhej diya gaya!");
      renderWhatsAppPanel();
      sRefreshIcons();
    });

    $s("#btn-reset-queue")?.addEventListener("click", () => {
      qState.current = 8;
      qState.yourToken = 12;
      sWriteJson("carewell_queue_state", qState);
      sShowToast("Queue status reset to initial demo state.");
      renderQueuePanel();
      sRefreshIcons();
    });

    $s("#queue-lookup-btn")?.addEventListener("click", () => {
      const val = $s("#queue-lookup-input")?.value.trim();
      const res = $s("#queue-lookup-result");
      if (!val || !res) return;
      const targetToken = parseInt(val.replace(/\D/g, ""), 10) || 12;
      const diffLookup = targetToken - qState.current;
      res.classList.remove("hidden");
      if (diffLookup < 0) {
        res.textContent = `Token ${targetToken} ka checkup ho chuka hai (Done).`;
      } else if (diffLookup === 0) {
        res.textContent = `Token ${targetToken} abhi doctor ke paas andar hai!`;
      } else {
        res.textContent = `Token ${targetToken} aapse ${diffLookup} patients aage hai (~${Math.round(diffLookup * 7.5)} min wait).`;
      }
    });

    sRefreshIcons();
  }

  // Helper to append outbox message
  function sendAutomatedWhatsApp(phone, patient, text, kind = "Queue Alert") {
    const outbox = sReadJson("carewell_outbox", []);
    outbox.unshift({
      id: `out-${Date.now()}`,
      phone: phone || "9811111111",
      patient: patient || "Patient",
      kind,
      text,
      status: "Delivered",
      createdAt: new Date().toISOString()
    });
    sWriteJson("carewell_outbox", outbox.slice(0, 50));
  }

  // -------------------------------------------------------------
  // 2. WHATSAPP AUTOMATION PANEL (#wa-panel)
  // -------------------------------------------------------------
  function renderWhatsAppPanel() {
    const container = $s("#wa-panel");
    if (!container) return;

    const chatMessages = sReadJson("carewell_wa_chat", []);
    const outboxMessages = sReadJson("carewell_outbox", []);

    container.innerHTML = `
      <!-- Column 1: Live Interactive WhatsApp Chat Simulator -->
      <div class="bg-white rounded-3xl border border-sky-100 overflow-hidden shadow-sm flex flex-col h-[580px]">
        <!-- WhatsApp Header -->
        <div class="bg-[#075E54] text-white px-4 py-3.5 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-full bg-white flex items-center justify-center text-tealbrand font-bold text-sm">
              CW
            </div>
            <div>
              <div class="flex items-center gap-1.5">
                <span class="font-semibold text-sm leading-tight">aroclin</span>
                <span class="text-amber-300 text-xs" title="Official WhatsApp Verified"></span>
              </div>
              <p class="text-[11px] text-sky-100">WhatsApp Automated OPD Bot · Online</p>
            </div>
          </div>
          <div class="flex items-center gap-2 text-sky-100">
            <span class="icon icon-phone"></span>
            <span class="icon icon-menu"></span>
          </div>
        </div>

        <!-- Chat History Box -->
        <div id="wa-chat-body" class="flex-1 bg-[#ECE5DD] p-4 overflow-y-auto space-y-3">
          ${chatMessages
            .map((msg) => {
              const isBot = msg.sender === "bot";
              return `
              <div class="flex ${isBot ? "justify-start" : "justify-end"}">
                <div class="max-w-[85%] sm:max-w-[78%] p-3 text-xs sm:text-sm leading-relaxed shadow-xs ${
                  isBot ? "chat-bubble-bot text-slate-800" : "chat-bubble-patient text-slate-900"
                }">
                  ${
                    msg.isTyping
                      ? `
                    <div class="flex items-center gap-1.5 py-1">
                      <span class="typing-dot"></span>
                      <span class="typing-dot"></span>
                      <span class="typing-dot"></span>
                      <span class="text-xs text-slate-400 ml-1.5 font-medium">aroclin is typing...</span>
                    </div>
                  `
                      : `
                    <p class="whitespace-pre-line">${sEscapeHtml(msg.text)}</p>
                    <span class="text-[10px] text-slate-400 block text-right mt-1">${sEscapeHtml(msg.time || "Now")}</span>
                  `
                  }
                </div>
              </div>
            `;
            })
            .join("")}
        </div>

        <!-- Quick Action Suggestion Pills -->
        <div id="wa-quick-bar" class="bg-[#f0f2f5] px-3 py-2 border-t border-slate-200 flex flex-wrap gap-1.5 text-xs">
          <button type="button" data-wa-quick="1" class="shrink-0 px-3 py-1 rounded-full bg-white border border-sky-200 text-tealbrand font-medium hover:bg-sky-50">
            1. Confirm Appointment
          </button>
          <button type="button" data-wa-quick="2" class="shrink-0 px-3 py-1 rounded-full bg-white border border-amber-300 text-amber-800 font-medium hover:bg-amber-50">
            2. Cancel Appointment
          </button>
          <button type="button" data-wa-quick="book" class="shrink-0 px-3 py-1 rounded-full bg-tealbrand text-white font-medium hover:bg-[#083D54]">
             Quick Auto-Book via WhatsApp
          </button>
          <button type="button" data-wa-quick="prescription" class="shrink-0 px-3 py-1 rounded-full bg-white border border-slate-300 text-slate-700 hover:bg-slate-100">
             Send Prescription
          </button>
        </div>

        <!-- Chat Input Bar -->
        <form id="wa-chat-form" class="bg-[#f0f2f5] p-2.5 flex items-center gap-2 border-t border-slate-200">
          <input id="wa-input" type="text" aria-label="WhatsApp simulator message" placeholder="Type '1' to confirm, '2' to cancel, or 'Book Dr. Rao'..." class="flex-1 h-10 px-3.5 text-xs sm:text-sm rounded-full bg-white border border-slate-300 outline-none focus:border-[#075E54]">
          <button type="submit" class="w-10 h-10 rounded-full bg-[#128C7E] text-white flex items-center justify-center hover:bg-[#075E54] shrink-0">
            <span class="icon icon-send"></span>
          </button>
        </form>
      </div>

      <!-- Column 2: WhatsApp Automation Hub & Outbox -->
      <div class="bg-white rounded-3xl border border-sky-100 p-6 shadow-sm flex flex-col h-[580px]">
        <div class="flex items-center justify-between border-b border-sky-100 pb-4">
          <div>
            <h3 class="font-display text-lg text-slate-900">Clinic WhatsApp Broadcast Outbox</h3>
            <p class="text-xs text-slate-500">Automated reminders & confirmation logs sent to patients</p>
          </div>
          <span class="px-2.5 py-1 rounded-full bg-mint text-tealbrand text-xs font-semibold border border-sky-200">
            ${outboxMessages.length} Messages Logged
          </span>
        </div>

        <!-- Outbox Quick Test Buttons -->
        <div class="py-3 flex flex-wrap gap-2 border-b border-sky-100">
          <button id="btn-wa-test-reminder" type="button" class="text-xs px-3 py-1.5 rounded-lg bg-mint text-tealbrand border border-sky-200 font-semibold hover:bg-sky-100">
            + 1-Day Appointment Reminder
          </button>
          <button id="btn-wa-test-followup" type="button" class="text-xs px-3 py-1.5 rounded-lg bg-mint text-tealbrand border border-sky-200 font-semibold hover:bg-sky-100">
            + 6-Month BP Follow-up
          </button>
          <button id="btn-wa-test-rx" type="button" class="text-xs px-3 py-1.5 rounded-lg bg-mint text-tealbrand border border-sky-200 font-semibold hover:bg-sky-100">
            + Prescription Alert
          </button>
        </div>

        <!-- Outbox List -->
        <div class="flex-1 overflow-y-auto space-y-3 pt-3">
          ${outboxMessages.length === 0 ? `<p class="text-xs text-slate-500 text-center py-8">No outbox messages yet.</p>` : ""}
          ${outboxMessages
            .map(
              (msg) => `
            <div class="p-3 rounded-2xl border border-slate-100 bg-slate-50 text-xs">
              <div class="flex items-center justify-between font-semibold text-slate-800">
                <span class="flex items-center gap-1">
                  <span class="icon icon-message"></span>
                  ${sEscapeHtml(msg.patient || "Patient")} (${sEscapeHtml(msg.phone)})
                </span>
                <span class="px-2 py-0.5 rounded text-[10px] bg-mint text-tealbrand">${sEscapeHtml(msg.kind || "Reminder")}</span>
              </div>
              <p class="mt-1.5 text-slate-600 leading-relaxed">${sEscapeHtml(msg.text)}</p>
              <div class="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                <span>${new Date(msg.createdAt || Date.now()).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
                <span class="text-tealbrand font-medium">${sEscapeHtml(msg.status || "Delivered")}</span>
                ${msg.status === "Ready to Send" && window.CareWellAutomation?.getWhatsAppUrl(msg) ? `<a class="font-semibold text-tealbrand underline" href="${sEscapeHtml(window.CareWellAutomation.getWhatsAppUrl(msg))}" target="_blank" rel="noopener noreferrer">Open WhatsApp</a>` : ""}
              </div>
            </div>
          `
            )
            .join("")}
        </div>
      </div>
    `;

    // Scroll chat to bottom
    const chatBody = $s("#wa-chat-body");
    if (chatBody) chatBody.scrollTop = chatBody.scrollHeight;

    // Chat submit handler
    $s("#wa-chat-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $s("#wa-input");
      if (!input || !input.value.trim()) return;
      handleWhatsAppPatientInput(input.value.trim());
      input.value = "";
    });

    // Quick reply pill handler
    $$s("[data-wa-quick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.dataset.waQuick;
        if (val === "1") handleWhatsAppPatientInput("1");
        else if (val === "2") handleWhatsAppPatientInput("2");
        else if (val === "book") handleWhatsAppPatientInput("Book Dr. Rao kal 11:30 AM");
        else if (val === "prescription") handleWhatsAppPatientInput("Prescription download");
      });
    });

    // Outbox test triggers
    $s("#btn-wa-test-reminder")?.addEventListener("click", () => {
      sendAutomatedWhatsApp("9811111111", "Riya Sharma", "Hello! Your appointment with Dr. Ananya Rao is tomorrow at 11:30 AM. Reply 1 to confirm or 2 to cancel.", "1-Day Appointment Reminder");
      renderWhatsAppPanel();
      sShowToast("1 Din Pehle Reminder broadcast bhej diya gaya!");
    });

    $s("#btn-wa-test-followup")?.addEventListener("click", () => {
      sendAutomatedWhatsApp("9811111111", "Suresh Sharma", "Hello Suresh! It has been six months since your blood pressure checkup. Visit aroclin for a doctor follow-up.", "Follow-up Reminder");
      renderWhatsAppPanel();
      sShowToast("6-Mahine Follow-up reminder broadcast bhej diya gaya!");
    });

    $s("#btn-wa-test-rx")?.addEventListener("click", () => {
      sendAutomatedWhatsApp("9811111111", "Riya Sharma", "Dr. Ananya Rao added your prescription to the digital portal. Download the PDF from #portal.", "Post-Visit Prescription");
      renderWhatsAppPanel();
      sShowToast("Prescription ready alert WhatsApp par bhej diya!");
    });

    sRefreshIcons();
  }

  function handleWhatsAppPatientInput(text) {
    const chatMessages = sReadJson("carewell_wa_chat", []);
    const nowTime = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

    // 1. Add patient message + typing indicator
    chatMessages.push({
      sender: "patient",
      time: nowTime,
      text: text
    });
    chatMessages.push({
      sender: "bot",
      time: nowTime,
      text: "",
      isTyping: true
    });
    sWriteJson("carewell_wa_chat", chatMessages);
    renderWhatsAppPanel();

    setTimeout(async () => {
      const msgs = sReadJson("carewell_wa_chat", []);
      // Remove typing message
      const filtered = msgs.filter((m) => !m.isTyping);
      const appointments = typeof getAppointments === "function" ? getAppointments() : sReadJson("carewell_appointments", []);
      const lower = text.toLowerCase();

      // Process automated logic
      if (lower === "1" || lower.includes("confirm")) {
        const userAppt = appointments.find((a) => a.phone === "9811111111" && a.status !== "cancelled");
        if (userAppt) {
          userAppt.status = "confirmed";
          if (typeof setAppointments === "function") setAppointments(appointments);
          else sWriteJson("carewell_appointments", appointments);
        }
        filtered.push({
          sender: "bot",
          time: nowTime,
          text: "Thank you! Your appointment is confirmed.\n• Doctor: Dr. Ananya Rao\n• Token No: 12 (Booking ID: CW-2048)\n• Clinic address: 214 MG Road, Camp, Pune.\n\nTrack the live queue in the 'Queue' tab on our website."
        });
        sShowToast("Appointment Confirmed via WhatsApp!");
      } else if (lower === "2" || lower.includes("cancel")) {
        const userAppt = appointments.find((a) => a.phone === "9811111111" && a.status !== "cancelled");
        if (userAppt) {
          userAppt.status = "cancelled";
          if (typeof setAppointments === "function") setAppointments(appointments);
          else sWriteJson("carewell_appointments", appointments);
        }
        filtered.push({
          sender: "bot",
          time: nowTime,
          text: "Your appointment has been cancelled, and the slot is now available to another patient.\n\nTo book again, reply 'Book' or visit our website."
        });
        sShowToast("Appointment Cancelled via WhatsApp. Slot released.");
      } else if (lower.includes("book") || lower.includes("slot")) {
        const nextBookingId = `CW-${Math.floor(2050 + Math.random() * 800)}`;
        const nextTok = Math.floor(13 + Math.random() * 5);
        const newAppt = {
          id: `cw-${Date.now()}`,
          bookingId: nextBookingId,
          tokenNo: nextTok,
          token: nextBookingId,
          patientName: "Riya Sharma",
          phone: "9811111111",
          age: 28,
          doctorId: "ananya-rao",
          date: new Date(Date.now() + 86400000).toISOString().split("T")[0],
          slot: "11:30",
          reason: "WhatsApp Auto-Booking (Fever checkup)",
          visitType: "New visit",
          status: "confirmed",
          createdAt: new Date().toISOString()
        };
        appointments.push(newAppt);
        if (typeof setAppointments === "function") setAppointments(appointments);
        else sWriteJson("carewell_appointments", appointments);

        filtered.push({
          sender: "bot",
          time: nowTime,
          text: `Appointment booked automatically!\n• Patient: Riya Sharma\n• Doctor: Dr. Ananya Rao (General Physician)\n• Date & time: Tomorrow at 11:30 AM\n• Booking ID: ${nextBookingId}\n• Token No: ${nextTok}\n\nConfirmation details are available on screen and via WhatsApp.`
        });
        sShowToast("Auto-Booking completed via WhatsApp!");
      } else if (lower.includes("prescription") || lower.includes("dawai")) {
        filtered.push({
          sender: "bot",
          time: nowTime,
          text: "Your latest prescription (Dr. Ananya Rao - 12 Nov) is available in the digital portal:\n• Paracetamol 500mg, ORS\n\nOpen the 'Portal' tab on our website to download the PDF."
        });
      } else {
        try {
          const resp = await fetch("/api/ai/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({
              message: text,
              history: filtered.slice(-6).map((m) => ({
                role: m.sender === "patient" ? "user" : "assistant",
                text: m.text || ""
              })),
              queueState: sReadJson("carewell_queue_state", null)
            })
          });
          if (resp.ok) {
            const data = await resp.json();
            const plainReply = String(data?.reply || "")
              .replace(/<br\s*\/?>/gi, "\n")
              .replace(/<[^>]*>/g, "")
              .replace(/\n{3,}/g, "\n\n")
              .trim();
            if (plainReply) {
              filtered.push({ sender: "bot", time: nowTime, text: plainReply });
              sWriteJson("carewell_wa_chat", filtered);
              renderWhatsAppPanel();
              if (typeof updateBookingCountAndLists === "function") updateBookingCountAndLists();
              return;
            }
          }
        } catch (_) {}
        filtered.push({
          sender: "bot",
          time: nowTime,
          text: "aroclin Care Desk: Tell me your health concern or doctor name to check slots, or reply '1' to confirm / '2' to cancel your booking."
        });
      }

      sWriteJson("carewell_wa_chat", filtered);
      renderWhatsAppPanel();
      if (typeof updateBookingCountAndLists === "function") updateBookingCountAndLists();
    }, 450);
  }


  if (typeof window !== "undefined") {
    window.isVoiceAudioEnabled = true;
    window.cachedSpeechVoices = [];
    if ("speechSynthesis" in window) {
      const getV = () => {
        try { window.cachedSpeechVoices = window.speechSynthesis.getVoices(); } catch (e) {}
      };
      getV();
      window.speechSynthesis.onvoiceschanged = getV;
    }
  }

  function speakVoice(text) {
    if (typeof window === "undefined" || !window.isVoiceAudioEnabled || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      if (typeof window.speechSynthesis.resume === "function") {
        window.speechSynthesis.resume();
      }
      const clean = text.replace(/<[^>]*>/g, "").replace(/["'*_`]/g, "").trim();
      if (!clean) return;
      const utter = new SpeechSynthesisUtterance(clean);
      const voices = (window.cachedSpeechVoices && window.cachedSpeechVoices.length) ? window.cachedSpeechVoices : window.speechSynthesis.getVoices();
      const preferred = voices.find((v) => v.lang.startsWith("hi") || v.name.toLowerCase().includes("hindi")) ||
                        voices.find((v) => v.lang.includes("IN") || v.lang.includes("India")) ||
                        voices.find((v) => v.lang.startsWith("en")) ||
                        voices[0];
      if (preferred) {
        utter.voice = preferred;
        utter.lang = preferred.lang;
      } else {
        utter.lang = "hi-IN";
      }
      utter.rate = 1.0;
      utter.pitch = 1.0;

      // Animate wave bars when speech plays
      const waveBars = document.querySelectorAll(".wave-bar");
      waveBars.forEach(b => b.classList.add("scale-y-125", "bg-mint"));
      utter.onend = () => {
        waveBars.forEach(b => b.classList.remove("scale-y-125", "bg-mint"));
      };
      utter.onerror = () => {
        waveBars.forEach(b => b.classList.remove("scale-y-125", "bg-mint"));
      };

      window.speechSynthesis.speak(utter);
    } catch (e) {
      console.warn("Speech error:", e);
    }
  }


  function ensureModalContainer() {
    let container = $s("#carewell-system-modals");
    if (!container) {
      container = document.createElement("div");
      container.id = "carewell-system-modals";
      document.body.appendChild(container);
    }
    return container;
  }

  function showModalHtml(html) {
    const container = ensureModalContainer();
    container.innerHTML = `
      <div id="system-modal-backdrop" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
        <div id="system-modal-dialog" class="bg-white rounded-3xl border border-sky-100 shadow-2xl w-full max-w-xl overflow-hidden animate-in fade-in zoom-in-95">
          ${html}
        </div>
      </div>
    `;
    sRefreshIcons();
    // close button & backdrop binding
    $s("#modal-close-btn")?.addEventListener("click", closeModalHtml);
    $s("#system-modal-backdrop")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "system-modal-backdrop") closeModalHtml();
    });
  }

  function closeModalHtml() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    const container = $s("#carewell-system-modals");
    if (container) container.innerHTML = "";
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const container = $s("#carewell-system-modals");
      if (container && container.innerHTML.trim() !== "") closeModalHtml();
    }
  });

  // -------------------------------------------------------------
  // PUBLIC SYSTEM ACTIONS (window.CareWellSystem)
  // -------------------------------------------------------------
  window.CareWellSystem = {
    closeAllModals() {
      closeModalHtml();
    },

    refresh() {
      renderQueuePanel();
      renderWhatsAppPanel();
      renderOwnerDashboard();
    },

    showModalHtml(html) {
      showModalHtml(html);
    },

    openAICallModal(initialQuestion = "") {
      const modalHtml = `
        <div class="p-4 sm:p-6 bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 text-white rounded-3xl relative overflow-hidden flex flex-col max-h-[84vh]" id="ai-voice-modal-content">
          <!-- Modal Header -->
          <div class="flex items-center justify-between pb-4 border-b border-white/10 shrink-0">
            <div class="flex items-center gap-3">
              <span class="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#083D54] to-tealbrand/30 text-amber-300 flex items-center justify-center font-bold border border-amber-400/40 shadow-lg shadow-tealbrand/10">
                <span class="icon icon-bot icon-lg"></span>
              </span>
              <div>
                <div class="flex items-center gap-2">
                  <h3 class="font-display text-base sm:text-lg font-bold text-white">aroclin 24/7 Care Desk</h3>
                  <span class="text-[10px] px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-sky-200 text-amber-300 font-bold uppercase tracking-wider hidden sm:inline-block">
                    Neha · Online Now
                  </span>
                </div>
                <p class="text-[11px] text-tealbrand flex items-center gap-1.5">
                  <span class="w-2 h-2 rounded-full bg-mint animate-pulse inline-block"></span>
                  <span id="ai-voice-status-badge">Live Voice Active · Speech & Audio Ready</span>
                </p>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <button id="modal-voice-toggle-btn" type="button" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/10 text-amber-300 border border-white/20 hover:bg-white/20 transition flex items-center gap-1.5 cursor-pointer">
                <span class="icon icon-volume icon-xs"></span>
                <span id="modal-audio-text">Audio: ${window.isVoiceAudioEnabled ? "ON" : "OFF"}</span>
              </button>
              <button id="modal-close-btn" type="button" class="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer" aria-label="Close modal">
                <span class="icon icon-close icon-sm"></span>
              </button>
            </div>
          </div>

          <!-- Active Mic & Waveform Visualizer Banner -->
          <div id="ai-active-wave-bar" class="py-2.5 px-4 my-2.5 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between shrink-0">
            <div class="flex items-center gap-3">
              <button id="btn-hero-mic-toggle" type="button" class="w-10 h-10 rounded-full bg-tealbrand hover:bg-tealbrand text-white flex items-center justify-center font-bold shadow-md transition transform active:scale-95 cursor-pointer" title="Click to speak with voice">
                <span class="icon icon-mic icon-md"></span>
              </button>
              <div>
                <p id="ai-mic-instruction" class="text-xs font-medium text-slate-200">Tap mic to speak or record voice note</p>
                <p class="text-[10px] text-slate-400">Hindi / Hinglish / English voice commands supported</p>
              </div>
            </div>
            <div class="flex items-center gap-1 h-5" id="wave-bars-container">
              <div class="wave-bar w-1 h-3 rounded-full bg-mint transition-all duration-150"></div>
              <div class="wave-bar w-1 h-5 rounded-full bg-mint transition-all duration-150"></div>
              <div class="wave-bar w-1 h-2 rounded-full bg-mint transition-all duration-150"></div>
              <div class="wave-bar w-1 h-4 rounded-full bg-mint transition-all duration-150"></div>
              <div class="wave-bar w-1 h-3 rounded-full bg-mint transition-all duration-150"></div>
            </div>
          </div>

          <!-- Scrollable Chat Messages Stream -->
          <div id="ai-chat-messages" class="flex-1 overflow-y-auto space-y-3 pr-1 my-2 text-xs leading-relaxed min-h-[150px] max-h-[250px]">
            <!-- Initial Greeting from AI -->
            <div class="flex gap-2.5 items-start">
              <span class="w-7 h-7 rounded-full bg-tealbrand text-white flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold shadow-xs">
                <span class="icon icon-bot icon-xs text-white"></span>
              </span>
              <div class="p-3.5 rounded-2xl bg-white/10 border border-white/10 text-slate-100 max-w-[85%] space-y-1.5">
                <p class="font-semibold text-amber-300">Hello! I’m Neha, aroclin’s 24/7 front-desk care coordinator.</p>
                <p>Tell me calmly what’s troubling you or a family member—or ask about doctor availability, fees, reports, or your live OPD token.</p>
                <button type="button" class="btn-replay-speech text-[10px] text-amber-300 hover:underline flex items-center gap-1 pt-1 font-medium cursor-pointer" data-speech="Hello! I’m Neha, aroclin’s 24/7 front-desk care coordinator. Tell me how I can help you today.">
                  <span class="icon icon-volume icon-xs"></span> Play audio
                </button>
              </div>
            </div>
          </div>

          <!-- Quick Clinic Questions Carousel / Chips -->
          <div class="pt-2 border-t border-white/10 shrink-0">
            <p class="text-[10px] text-amber-300 font-bold uppercase tracking-wider mb-2 flex items-center gap-1">
              <span>Quick Questions (Tap to Ask & Listen):</span>
            </p>
            <div class="flex flex-wrap gap-1.5 pb-1 text-xs">
              <button type="button" data-ai-q="What are Dr. Ananya Rao’s hours and fees?" class="btn-quick-q shrink-0 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-sky-500/20 border border-white/15 text-slate-200 hover:text-white transition whitespace-nowrap cursor-pointer">
                Dr. Rao timing & fees
              </button>
              <button type="button" data-ai-q="My child has a fever. When is the pediatrician available?" class="btn-quick-q shrink-0 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-sky-500/20 border border-white/15 text-slate-200 hover:text-white transition whitespace-nowrap cursor-pointer">
                Pediatrician availability
              </button>
              <button type="button" data-ai-q="Is a dentist available for a toothache?" class="btn-quick-q shrink-0 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-sky-500/20 border border-white/15 text-slate-200 hover:text-white transition whitespace-nowrap cursor-pointer">
                Dental doctor & fees
              </button>
              <button type="button" data-ai-q="Can I call after the clinic closes at night?" class="btn-quick-q shrink-0 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-sky-500/20 border border-white/15 text-slate-200 hover:text-white transition whitespace-nowrap cursor-pointer">
                After-hours support
              </button>
              <button type="button" data-ai-q="What is the current live token number?" class="btn-quick-q shrink-0 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-sky-500/20 border border-white/15 text-slate-200 hover:text-white transition whitespace-nowrap cursor-pointer">
                Live OPD Token Status
              </button>
              <button type="button" data-ai-q="Which doctor treats skin allergies and acne?" class="btn-quick-q shrink-0 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-sky-500/20 border border-white/15 text-slate-200 hover:text-white transition whitespace-nowrap cursor-pointer">
                Skin / Allergy doctor
              </button>
              <button type="button" data-ai-q="What is the clinic address and Google Maps location?" class="btn-quick-q shrink-0 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-sky-500/20 border border-white/15 text-slate-200 hover:text-white transition whitespace-nowrap cursor-pointer">
                Address & Map
              </button>
            </div>
          </div>

          <!-- Bottom Input Dock with Voice Commands & Recording -->
          <div class="mt-2.5 pt-2.5 border-t border-white/10 shrink-0">
            <div class="flex items-center gap-2">
              <button id="btn-voice-note-record" type="button" class="h-10 px-3 rounded-xl bg-white/10 hover:bg-sky-500/20 border border-white/15 text-amber-300 hover:text-sky-200 text-xs font-semibold flex items-center gap-1.5 transition shrink-0 cursor-pointer" title="Send Voice Note">
                <span class="icon icon-mic icon-xs text-tealbrand"></span>
                <span class="hidden sm:inline">Voice Note</span>
              </button>

              <div class="relative flex-1">
                <input id="ai-custom-q-input" type="text" aria-label="Ask AI Assistant" placeholder="Apna sawal likhein ya mic dabayein..." class="h-10 w-full pl-3.5 pr-10 text-xs rounded-xl bg-white/10 border border-white/20 text-white outline-none focus:border-sky-200 placeholder:text-slate-400 font-medium">
                <button id="btn-input-mic" type="button" class="absolute right-2 top-2 text-slate-400 hover:text-tealbrand transition cursor-pointer" title="Speak via voice">
                  <span class="icon icon-mic icon-xs"></span>
                </button>
              </div>

              <button id="btn-submit-custom-q" type="button" class="h-10 px-4 rounded-xl bg-tealbrand hover:bg-tealbrand text-white font-bold text-xs flex items-center gap-1.5 transition shrink-0 shadow-md cursor-pointer">
                <span>Send</span>
                <span class="icon icon-send icon-xs"></span>
              </button>
            </div>
          </div>
        </div>
      `;

      showModalHtml(modalHtml);
      sRefreshIcons();

      const chatContainer = $s("#ai-chat-messages");
      const textInput = $s("#ai-custom-q-input");
      const sendBtn = $s("#btn-submit-custom-q");
      const toggleAudioBtn = $s("#modal-voice-toggle-btn");
      const statusBadge = $s("#ai-voice-status-badge");
      const micInstruction = $s("#ai-mic-instruction");
      const heroMicBtn = $s("#btn-hero-mic-toggle");
      const inputMicBtn = $s("#btn-input-mic");
      const voiceNoteBtn = $s("#btn-voice-note-record");

      const scrollChatToBottom = () => {
        if (chatContainer) {
          chatContainer.scrollTop = chatContainer.scrollHeight;
        }
      };

      // Toggle Audio Button
      toggleAudioBtn?.addEventListener("click", () => {
        window.isVoiceAudioEnabled = !window.isVoiceAudioEnabled;
        toggleAudioBtn.querySelector("span:last-child").textContent = `Audio: ${window.isVoiceAudioEnabled ? "ON" : "OFF"}`;
        sShowToast(`AI Voice Audio: ${window.isVoiceAudioEnabled ? "ON (Bolkar batayega)" : "OFF (Muted)"}`);
        if (!window.isVoiceAudioEnabled && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
        }
      });

      // Conversational 24/7 Clinic Receptionist Brain + Server NLU/LLM Sync
      const aiSession = {
        stage: "idle", // idle | awaiting_problem | awaiting_slot | awaiting_name | awaiting_phone
        draft: {},
        history: [],
        lastRecommendedDoctorId: null,
        isThinking: false
      };

      const findDoctorFromQuery = (q) => {
        const docs = CareWellData?.doctors || [];
        // 1. Direct name match
        for (const d of docs) {
          const clean = d.name.replace(/^Dr\.\s*/i, "").toLowerCase();
          const parts = clean.split(/\s+/);
          if (parts.some((p) => p.length > 2 && q.includes(p))) return d;
        }
        // 2. Symptom / specialty match
        const rules = [
          { id: "ananya-rao", keys: ["bukhar", "fever", "sardi", "cough", "khansi", "viral", "dengue", "sugar", "diabetes", "kamzori", "cold", "headache", "general", "physician", "body pain", "weakness"] },
          { id: "sameer-khan", keys: ["baccha", "bacche", "child", "baby", "kid", "pedia", "vaccine", "teething", "teeka", "infant"] },
          { id: "kabir-jain", keys: ["daant", "dent", "tooth", "teeth", "keeda", "cavity", "braces", "scaling", "gum", "masooda"] },
          { id: "meera-iyer", keys: ["skin", "allergy", "rash", "acne", "pimple", "khujli", "baal", "hair", "derma", "chamdi"] },
          { id: "leela-nair", keys: ["kaan", "naak", "gala", "throat", "ear", "sinus", "ent", "tonsil", "hearing", "nose"] },
          { id: "arjun-patel", keys: ["haddi", "joint", "knee", "ghutne", "back pain", "kamar", "ortho", "fracture", "sprain", "shoulder", "neck"] },
          { id: "vikram-shah", keys: ["heart", "dil", "chest", "bp", "blood pressure", "cardio", "ecg", "cholesterol", "palpitation"] },
          { id: "neha-kulkarni", keys: ["gynec", "period", "pregnan", "women", "lady", "pcod", "pcos", "maternity", "stree"] }
        ];
        for (const r of rules) {
          if (r.keys.some((k) => q.includes(k))) {
            return docs.find((d) => d.id === r.id) || null;
          }
        }
        return null;
      };

      const finalizeChatBooking = (draft) => {
        const todayIso = new Date().toISOString().split("T")[0];
        const appts = sReadJson("carewell_appointments", []);
        const usedTokens = appts.filter((a) => a.status !== "cancelled").map((a) => Number(a.tokenNo) || 0);
        const tokenNo = Math.max(8, ...usedTokens, 0) + 1;
        const bookingId = `CW-${String(2000 + (Date.now() % 7000)).padStart(4, "0")}`;
        const doc = draft.doctor || (CareWellData?.doctors?.[0]);

        appts.push({
          id: `cw-ai-${Date.now()}`,
          bookingId,
          tokenNo,
          token: bookingId,
          patientName: draft.name,
          phone: draft.phone,
          age: "",
          doctorId: doc ? doc.id : "ananya-rao",
          date: todayIso,
          slot: draft.slot || "9:00 AM (Priority)",
          reason: draft.reason || "AI Receptionist Booking",
          visitType: "New visit",
          paymentMode: "Pay at Clinic",
          status: "confirmed",
          createdAt: new Date().toISOString()
        });
        sWriteJson("carewell_appointments", appts);

        const outbox = sReadJson("carewell_outbox", []);
        outbox.unshift({
          id: `out-${Date.now()}`,
          phone: draft.phone,
          patient: draft.name,
          kind: "AI Receptionist Booking",
          text: `Hello ${draft.name}, your appointment with ${doc ? doc.name : "the doctor"} for ${draft.slot || "9:00 AM"} is confirmed. Token No: ${tokenNo} (${bookingId}).`,
          status: "Delivered",
          createdAt: new Date().toISOString()
        });
        sWriteJson("carewell_outbox", outbox.slice(0, 40));
        renderWhatsAppPanel();
        document.dispatchEvent(new Event("carewell:bookings-updated"));

        // Persist the receptionist callback/slot request on the backend desk as well
        if (/^\d{10}$/.test(String(draft.phone || ""))) {
          fetch("/api/enquiries", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({
              name: String(draft.name || "Patient").slice(0, 60),
              phone: String(draft.phone),
              message: `AI Receptionist Hold (${bookingId}) for ${doc ? doc.name : "Doctor"} · ${draft.slot || "Next open"} · ${draft.reason || "OPD Consultation"}`.slice(0, 400)
            })
          }).catch(() => {});
        }

        aiSession.stage = "idle";
        aiSession.draft = {};

        return {
          text: `All set, ${sEscapeHtml(draft.name)}—I’ve reserved your slot hold and notified the reception desk.<br>• <strong>Doctor:</strong> ${sEscapeHtml(doc ? doc.name : "Dr. Ananya Rao")} (${sEscapeHtml(doc ? doc.specialty : "")})<br>• <strong>Time:</strong> ${sEscapeHtml(draft.slot || "Next available")}<br>• <strong>Reference ID:</strong> ${bookingId} · <strong>Token No. ${tokenNo}</strong><br>You’ll also get a reminder 15 minutes before your turn. Is there anything else you’d like help with?`,
          speech: `Your appointment hold with ${doc ? doc.name : "the doctor"} is saved, ${draft.name}. Reference token number ${tokenNo}.`,
          recommendedDoctorId: doc ? doc.id : null
        };
      };

      const advanceBookingFlow = (rawQuery) => {
        const q = rawQuery.toLowerCase();
        const phoneMatch = rawQuery.match(/\b(\d{10})\b/);
        if (phoneMatch) aiSession.draft.phone = phoneMatch[1];

        const matchedDoc = findDoctorFromQuery(q);
        if (matchedDoc && !aiSession.draft.doctor) {
          aiSession.draft.doctor = matchedDoc;
          aiSession.draft.reason = rawQuery.trim();
        }

        if (aiSession.stage === "awaiting_problem") {
          if (!aiSession.draft.doctor) {
            aiSession.draft.doctor = CareWellData?.doctors?.[0];
            aiSession.draft.reason = rawQuery.trim();
          }
          aiSession.stage = "awaiting_slot";
          return {
            text: `I can help you book with <strong>${sEscapeHtml(aiSession.draft.doctor.name)}</strong> (${sEscapeHtml(aiSession.draft.doctor.specialty)}, Fee ₹${aiSession.draft.doctor.fee}). Their hours are <strong>${sEscapeHtml(aiSession.draft.doctor.timing || "Mon–Sat")}</strong>.<br>What time would you prefer? For example: <em>Today at 5 PM</em> or <em>tomorrow at 10 AM</em>.`,
            speech: `I can help you book with ${aiSession.draft.doctor.name}. What time would you prefer?`
          };
        }

        if (aiSession.stage === "awaiting_slot") {
          aiSession.draft.slot = rawQuery.trim();
          if (!aiSession.draft.name) {
            aiSession.stage = "awaiting_name";
            return {
              text: `Got it—<strong>${sEscapeHtml(aiSession.draft.slot)}</strong>. Could you tell me the patient’s <strong>full name</strong>?`,
              speech: `Got it. Could you tell me the patient’s full name?`
            };
          }
        }

        if (aiSession.stage === "awaiting_name") {
          const cleanedName = rawQuery
            .replace(/\b\d{10}\b/g, "")
            .replace(/^(mera naam|my name is|naam|name is|i am|main)\s+/i, "")
            .replace(/\s+hai$/i, "")
            .trim()
            .replace(/[,;\-–\s]+$/g, "")
            .trim();
          if (cleanedName.length < 2) {
            return {
              text: "Could you share the patient’s full name so I can write it on the token slip?",
              speech: "Could you tell me the patient’s full name?"
            };
          }
          aiSession.draft.name = cleanedName;
          if (!aiSession.draft.phone) {
            aiSession.stage = "awaiting_phone";
            return {
              text: `Thanks, <strong>${sEscapeHtml(cleanedName)}</strong>! Last step—what <strong>10-digit mobile number</strong> should I send your WhatsApp confirmation to?`,
              speech: `Thanks, ${cleanedName}. What 10-digit mobile number should I send your confirmation to?`
            };
          }
        }

        if (aiSession.stage === "awaiting_phone") {
          const digits = rawQuery.replace(/\D/g, "");
          if (digits.length !== 10) {
            return {
              text: "The mobile number must contain 10 digits (for example, 9876543210). Please try again.",
              speech: "Please enter a valid 10-digit mobile number."
            };
          }
          aiSession.draft.phone = digits;
        }

        if (aiSession.draft.name && aiSession.draft.phone) {
          return finalizeChatBooking(aiSession.draft);
        }
        return null;
      };

      const getClinicalAnswer = (rawQuery) => {
        const text = String(rawQuery || "").trim();
        const q = text.toLowerCase();

        // Allow cancelling multi-turn flow anytime
        if (aiSession.stage !== "idle" && (q === "cancel" || q === "chhodo" || q === "stop" || q === "nahi" || q === "band karo")) {
          aiSession.stage = "idle";
          aiSession.draft = {};
          return {
            text: "Koi baat nahi! Maine booking process rok diya hai. Aap jab chahein dubara pooch sakte hain.",
            speech: "Koi baat nahi, aap jab chahein dubara pooch sakte hain."
          };
        }

        // Continue active multi-turn booking flow
        if (aiSession.stage !== "idle") {
          const flowReply = advanceBookingFlow(text);
          if (flowReply) return flowReply;
        }

        // Direct phone / booking ID lookup in query
        const cwMatch = text.match(/\b(CW-\d{3,5})\b/i);
        if (cwMatch) {
          const id = cwMatch[1].toUpperCase();
          const found = sReadJson("carewell_appointments", []).find((a) => (a.bookingId || "").toUpperCase() === id);
          if (found) {
            const doc = (CareWellData?.doctors || []).find((d) => d.id === found.doctorId);
            return {
              text: `Booking <strong>${id}</strong> mil gayi! Patient: <strong>${sEscapeHtml(found.patientName)}</strong> · Doctor: <strong>${sEscapeHtml(doc ? doc.name : found.doctorId)}</strong> · Slot: <strong>${sEscapeHtml(found.slot)}</strong> · Token: <strong>#${sEscapeHtml(found.tokenNo || "12")}</strong> · Status: <strong>${sEscapeHtml(found.status)}</strong>.`,
              speech: `Booking ${id} confirm hai. Token number ${found.tokenNo || 12}.`
            };
          }
          return {
            text: `Booking ID <strong>${id}</strong> abhi active list mein nahi mili. Kya aap naya appointment book karna chahenge?`,
            speech: `Booking ID ${id} nahi mili. Kya aap naya appointment book karna chahenge?`
          };
        }

        // 1. Midnight / Night Call / 24x7 Receptionist explanation
        if (q.includes("raat") || q.includes("night") || q.includes("midnight") || q.includes("12 baje") || q.includes("2 baje") || q.includes("call uthayega") || q.includes("kaise karega") || q.includes("24/7") || q.includes("band hone ke baad")) {
          const hr = new Date().getHours();
          const isNight = hr >= 20 || hr < 8;
          return {
            text: `${isNight ? "The clinic is currently closed, but aroclin’s 24/7 AI receptionist is available." : "Yes, our 24/7 AI receptionist is available."} It can answer calls and messages at any time:<br>1. It records your concern and doctor preference.<br>2. For emergencies, it connects you to the on-call doctor at <strong>+91 98765 43210</strong>.<br>3. For routine OPD, it can request the first priority token at <strong>9:00 AM</strong>.<br><br>Would you like help requesting a morning appointment?`,
            speech: `aroclin’s 24/7 AI receptionist can answer calls and messages, connect emergencies to the on-call doctor, and help request a morning appointment.`
          };
        }

        // 2. Pediatric / Night Fever Triage (102°F Bukhar)
        if (q.includes("102") || q.includes("103") || q.includes("104") || (q.includes("bukhar") && (q.includes("bachch") || q.includes("bacch") || q.includes("raat")))) {
          aiSession.draft = { doctor: findDoctorFromQuery("baccha"), reason: text, slot: "Tomorrow 9:00 AM (Priority)" };
          aiSession.stage = "awaiting_name";
          return {
            text: "<strong>High fever in a child:</strong><br>• If the child has trouble breathing, a seizure, or is unresponsive or unusually drowsy, treat it as an emergency. Call <strong>+91 98765 43210</strong> or go to the clinic now.<br>• For other concerns, contact a clinician for guidance. Do not delay urgent care to book an appointment.<br>Would you like help requesting an appointment with <strong>Dr. Sameer Khan</strong>?",
            speech: "High fever mein agar susti ya saans ki takleef ho to turant emergency aayein. Warna sponge bath dein. Kya main kal subah 9 baje Doctor Sameer Khan ka slot book kar doon? Naam bataiye."
          };
        }

        // 2b. Emergency
        if (q.includes("emergency") || q.includes("accident") || q.includes("serious") || q.includes("casualty") || q.includes("ambulance") || q.includes("urgent") || q.includes("behosh") || q.includes("saans")) {
          return {
            text: "<strong>Emergency:</strong> For chest pain, difficulty breathing, heavy bleeding, or another serious condition, do not wait for an appointment. Call <strong>+91 98765 43210</strong> or use the <em>Emergency Call</em> button below.",
            speech: "For an emergency, call 98765 43210 or use the Emergency Call button below."
          };
        }

        // 3. Explicit Booking Intent -> Start Multi-Turn Receptionist Booking!
        if (q.includes("book") || q.includes("appointment") || q.includes("slot lena") || q.includes("milna hai") || q.includes("dikhana hai") || q.includes("checkup") || q.includes("slot chahiye")) {
          const doc = findDoctorFromQuery(q);
          aiSession.draft = {};
          const phoneMatch = text.match(/\b(\d{10})\b/);
          if (phoneMatch) aiSession.draft.phone = phoneMatch[1];

          if (doc) {
            aiSession.draft.doctor = doc;
            aiSession.draft.reason = text;
            const timeMatch = text.match(/\b(kal|today|aaj|tomorrow|subah|shaam|morning|evening|\d{1,2}(?::\d{2})?\s*(?:am|pm|baje))\b/i);
            if (timeMatch) {
              aiSession.draft.slot = text;
              aiSession.stage = "awaiting_name";
              return {
                text: `I’ve noted your request for <strong>${sEscapeHtml(doc.name)}</strong> (${sEscapeHtml(doc.specialty)}). Please enter the patient’s <strong>full name</strong> to continue.`,
                speech: `I’ve noted your request for ${doc.name}. Please tell me the patient’s full name.`
              };
            }
            aiSession.stage = "awaiting_slot";
            return {
              text: `I can help you book with <strong>${sEscapeHtml(doc.name)}</strong> (${sEscapeHtml(doc.specialty)}, Fee ₹${doc.fee}). Clinic hours: <strong>${sEscapeHtml(doc.timing || "Mon–Sat")}</strong>.<br>What time would you prefer? For example: <em>Today at 5:00 PM</em> or <em>tomorrow at 10:00 AM</em>.`,
              speech: `I can help you book with ${doc.name}. What time would you prefer?`
            };
          }
          aiSession.stage = "awaiting_problem";
          return {
            text: "I can help you book an appointment. First, tell me <strong>which doctor you need</strong> or <strong>what the patient needs help with</strong> (for example: fever, a child’s checkup, skin, dental, blood pressure, or orthopaedics).",
            speech: "Please tell me which doctor you need or what the patient needs help with."
          };
        }

        // 4. Specific Doctor or Symptom Match (reads live CareWellData.doctors!)
        const matchedDoc = findDoctorFromQuery(q);
        if (matchedDoc) {
          return {
            text: `<strong>${sEscapeHtml(matchedDoc.name)}</strong> (${sEscapeHtml(matchedDoc.qualifications)} · ${sEscapeHtml(matchedDoc.specialty)}) <strong>${sEscapeHtml(matchedDoc.location || "Pune")}</strong> branch mein baithte hain.<br>• <strong>Timing:</strong> ${sEscapeHtml(matchedDoc.timing || "Mon–Sat")}<br>• <strong>Consultation Fee:</strong> ₹${matchedDoc.fee}<br>• <strong>Details:</strong> ${sEscapeHtml(matchedDoc.bio)}<br><br>Kya main inka appointment book kar doon? Bas <em>"Book karo"</em> likhein!`,
            speech: `${matchedDoc.name}, ${matchedDoc.specialty}, ${matchedDoc.timing} par available hain. Inki fee ${matchedDoc.fee} rupaye hai. Kya main appointment book kar doon?`
          };
        }

        // 5. Live Queue / Token Status (reads live carewell_queue_state)
        if (q.includes("token") || q.includes("queue") || q.includes("line") || q.includes("number") || q.includes("wait") || q.includes("kitni der")) {
          const qs = sReadJson("carewell_queue_state", { doctorId: "ananya-rao", current: 8, yourToken: 12, avgMinsPerPatient: 7.5 });
          const doc = (CareWellData?.doctors || []).find((d) => d.id === qs.doctorId) || CareWellData?.doctors?.[0];
          const diff = Math.max(0, qs.yourToken - qs.current);
          const mins = Math.round(diff * (qs.avgMinsPerPatient || 7.5));
          return {
            text: `<strong>Live OPD queue (${sEscapeHtml(doc ? doc.name : "OPD Room 1")}):</strong><br>• The current token is <strong>${qs.current}</strong>.<br>• The next token is expected in about <strong>${mins} minutes</strong>.<br>• A WhatsApp alert is sent <strong>15 minutes before your turn</strong>.<br>Enter your token number or booking ID (for example, <code>CW-2048</code>) to check its status.`,
            speech: `The current live queue token is ${qs.current}. You will receive a WhatsApp alert 15 minutes before your turn.`
          };
        }

        // 6. Fees / Charges / UPI / Payment
        if (q.includes("fee") || q.includes("fees") || q.includes("charge") || q.includes("price") || q.includes("kharcha") || q.includes("kitna") || q.includes("rate") || q.includes("sasta") || q.includes("upi") || q.includes("pay")) {
          const list = (CareWellData?.doctors || []).map((d) => `• ${sEscapeHtml(d.name)} (${sEscapeHtml(d.specialty)}): <strong>₹${d.fee}</strong>`).join("<br>");
          return {
            text: `<strong>Clinic Consultation Fees:</strong><br>${list}<br><br>Aap <strong>Pay at Clinic (Free Hold)</strong> kar sakte hain ya <strong>₹100 UPI Advance</strong> se priority check-in le sakte hain.`,
            speech: "Hamari OPD fees 350 rupaye se 900 rupaye ke beech hai. Aap Pay at Clinic ya 100 rupaye UPI Advance select kar sakte hain."
          };
        }

        // 7. Clinic Timing & Sunday
        if (q.includes("timing") || q.includes("time") || q.includes("open") || q.includes("khulta") || q.includes("khuli") || q.includes("sunday") || q.includes("hours") || q.includes("band")) {
          return {
            text: "<strong>aroclin hours:</strong><br>• <strong>Monday–Saturday:</strong> 9:00 AM–1:00 PM and 4:00 PM–7:00 PM<br>• <strong>Sunday:</strong> Routine OPD is closed. The emergency on-call doctor and AI receptionist are available 24/7.",
            speech: "The clinic is open Monday to Saturday, 9 AM to 1 PM and 4 PM to 7 PM. Routine OPD is closed on Sunday."
          };
        }

        // 8. Address / Branches / Map
        if (q.includes("address") || q.includes("location") || q.includes("kahan") || q.includes("pune") || q.includes("camp") || q.includes("bhiwadi") || q.includes("jaipur") || q.includes("branch") || q.includes("map")) {
          const branches = (CareWellData?.clinic?.branches || []).map((b) => `• <strong>${sEscapeHtml(b.label)}:</strong> ${sEscapeHtml(b.address)}`).join("<br>");
          return {
            text: `<strong>aroclin locations:</strong><br>${branches || "214, MG Road, Camp, Pune 411001"}<br>Open the <em>Timings &amp; Map</em> section on the home page for Google Maps directions.`,
            speech: "aroclin has locations in Camp, Pune, Bhiwadi, and Jaipur. The main branch is at 214 MG Road, Camp, Pune."
          };
        }

        // 9. Reports / Prescriptions / Portal
        if (q.includes("report") || q.includes("prescription") || q.includes("rx") || q.includes("dawai") || q.includes("pdf") || q.includes("portal") || q.includes("family")) {
          return {
            text: "Download your <strong>digital prescriptions</strong> and <strong>lab reports</strong> from the <a href='/patient' class='underline text-amber-300 font-semibold'>Patient Portal</a> using your email &amp; password or Google sign-in.",
            speech: "You can download digital prescriptions and lab reports from the Patient Portal."
          };
        }

        // 10. Cancel / Reschedule
        if (q.includes("cancel") || q.includes("reschedule") || q.includes("change")) {
          return {
            text: "To cancel or reschedule an appointment:<br>• Reply <strong>\"2\"</strong> to the WhatsApp confirmation, or<br>• Choose <strong>Reschedule / Cancel</strong> in the <em>Your Appointments</em> section, or enter your booking ID here (for example, <code>CW-2048</code>).",
            speech: "To cancel or reschedule, reply 2 to the WhatsApp confirmation or use the Your Appointments section."
          };
        }

        // 11. Conversational Greetings & Thanks
        if (/^(hi|hello|hey|namaste|namaskar|hii|hola|good morning|good afternoon|good evening|good night)\b/i.test(q)) {
          return {
            text: "Hello! I’m aroclin’s 24/7 receptionist. How can I help today? Ask about doctor hours or fees, check the live token, or book an appointment here.",
            speech: "Hello! I’m aroclin’s receptionist. How can I help you today?"
          };
        }
        if (q.includes("thank") || q.includes("shukriya") || q.includes("dhanyavaad") || q === "ok" || q === "okay" || q === "bye") {
          return {
            text: "You’re welcome! Contact aroclin by message or phone whenever you need us. Our AI receptionist is available 24/7.",
            speech: "You’re welcome. Contact us whenever you need help."
          };
        }

        // 12. Warm Conversational Receptionist Offline Fallback
        return {
          text: "I’m listening carefully—could you share a little more about what’s bothering you (for instance, symptoms, who needs care, or whether you’re looking for fees, clinic hours, or a booking)? That way I can guide you straight to the right doctor.",
          speech: "Could you share a little more about what is troubling you or which doctor you need so I can help properly?"
        };
      };

      // Function to post message in chat
      const appendChatMessage = (sender, content, audioText = "", meta = {}) => {
        if (!chatContainer) return;

        const isUser = sender === "user";
        const isVoiceNote = content.toLowerCase().includes("voice note");

        let actionChipHtml = "";
        if (!isUser && meta && (meta.action === "offer_booking" || meta.action === "start_booking") && meta.recommendedDoctorId) {
          const doc = (CareWellData?.doctors || []).find((d) => d.id === meta.recommendedDoctorId);
          if (doc && aiSession.stage === "idle") {
            actionChipHtml = `
              <div class="flex flex-wrap gap-1.5 pt-1.5">
                <button type="button" class="btn-ai-start-book px-2.5 py-1 rounded-lg bg-tealbrand hover:bg-[#083D54] text-white text-[11px] font-semibold transition cursor-pointer" data-doc-id="${sEscapeHtml(doc.id)}">
                  Book with ${sEscapeHtml(doc.name)}
                </button>
              </div>`;
          }
        } else if (!isUser && meta && meta.action === "emergency_call") {
          actionChipHtml = `
            <div class="flex flex-wrap gap-1.5 pt-1.5">
              <a href="tel:+919876543210" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-bold hover:bg-amber-400 transition">
                Call Emergency +91 98765 43210
              </a>
            </div>`;
        }

        const msgHtml = isUser
          ? `
            <div class="flex gap-2.5 justify-end items-start animate-in fade-in">
              <div class="p-3.5 rounded-2xl bg-tealbrand text-white max-w-[85%] shadow-xs">
                ${isVoiceNote
                  ? `<div class="flex items-center gap-2 font-medium">
                      <span class="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center text-xs">
                        <span class="icon icon-mic icon-xs text-white"></span>
                      </span>
                      <span>${sEscapeHtml(content)}</span>
                    </div>`
                  : `<p class="font-medium">${sEscapeHtml(content)}</p>`}
                <span class="text-[9px] text-teal-200 block text-right mt-1">Patient · Just now</span>
              </div>
              <span class="w-7 h-7 rounded-full bg-tealbrand text-white flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold">
                <span class="icon icon-user icon-xs text-white"></span>
              </span>
            </div>
          `
          : `
            <div class="flex gap-2.5 items-start animate-in fade-in">
              <span class="w-7 h-7 rounded-full bg-tealbrand text-white flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold shadow-xs">
                <span class="icon icon-bot icon-xs text-white"></span>
              </span>
              <div class="p-3.5 rounded-2xl bg-white/10 border border-white/10 text-slate-100 max-w-[85%] space-y-1.5">
                <p class="leading-relaxed">${content}</p>
                ${actionChipHtml}
                ${audioText
                  ? `<button type="button" class="btn-replay-speech text-[10px] text-amber-300 hover:underline flex items-center gap-1 pt-1 font-medium cursor-pointer" data-speech="${sEscapeHtml(audioText)}">
                      <span class="icon icon-volume icon-xs"></span> Play audio
                    </button>`
                  : ""}
                <span class="text-[9px] text-slate-400 block mt-1">${sEscapeHtml(meta?.providerLabel || "Neha · Front Desk")}</span>
              </div>
            </div>
          `;

        chatContainer.insertAdjacentHTML("beforeend", msgHtml);
        sRefreshIcons();
        scrollChatToBottom();

        // Wire speech replay
        const newReplayBtns = chatContainer.querySelectorAll(".btn-replay-speech");
        const lastBtn = newReplayBtns[newReplayBtns.length - 1];
        lastBtn?.addEventListener("click", () => {
          speakVoice(lastBtn.dataset.speech || "");
        });

        // Wire assisted booking chip
        const newBookBtns = chatContainer.querySelectorAll(".btn-ai-start-book");
        const lastBookBtn = newBookBtns[newBookBtns.length - 1];
        lastBookBtn?.addEventListener("click", () => {
          const docId = lastBookBtn.dataset.docId;
          const doc = (CareWellData?.doctors || []).find((d) => d.id === docId) || CareWellData?.doctors?.[0];
          if (!doc) return;
          const userTurns = aiSession.history.filter((h) => h.role === "user").map((h) => String(h.text || "").trim());
          const concernTurn = userTurns.find((t) => !/\b(fee|fees|timing|hours|book|slot|yes|haan)\b/i.test(t) && t.length >= 6) || userTurns[0] || "AI Consultation";
          aiSession.draft = { doctor: doc, reason: concernTurn };
          aiSession.stage = "awaiting_slot";
          const promptText = `Let’s reserve your slot with <strong>${sEscapeHtml(doc.name)}</strong> (${sEscapeHtml(doc.specialty)}, ₹${doc.fee}).<br>What day and time works best for you (for example, <em>Tomorrow 10:00 AM</em> or <em>Today 5:00 PM</em>)?`;
          appendChatMessage("ai", promptText, `Let us book with ${doc.name}. What time works best?`);
          speakVoice(`Let us book with ${doc.name}. What time works best?`);
        });
      };

      const resolveSmartReply = async (queryText) => {
        const cleanText = String(queryText || "").trim();
        // Keep active multi-turn slot -> name -> phone flow deterministic and instant
        if (aiSession.stage !== "idle") {
          const localRes = getClinicalAnswer(cleanText);
          return { text: localRes.text, speech: localRes.speech, recommendedDoctorId: localRes.recommendedDoctorId || aiSession.lastRecommendedDoctorId };
        }

        const queueState = sReadJson("carewell_queue_state", null);
        try {
          const resp = await fetch("/api/ai/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({
              message: cleanText,
              history: aiSession.history.slice(-8),
              bookingState: { doctorId: aiSession.lastRecommendedDoctorId },
              queueState
            })
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data && data.reply) {
              return {
                text: data.reply,
                speech: data.speech || data.reply,
                recommendedDoctorId: data.recommendedDoctorId || null,
                action: data.action || null,
                providerLabel: "Neha · Front Desk"
              };
            }
          }
        } catch (_) {
          // Offline / network fallback handled cleanly below
        }
        const fallback = getClinicalAnswer(cleanText);
        return { text: fallback.text, speech: fallback.speech, providerLabel: "Neha · Front Desk" };
      };

      // Handler for user query
      const handleUserQuery = async (queryText) => {
        if (!queryText || !queryText.trim() || aiSession.isThinking) return;
        const q = queryText.trim();
        aiSession.isThinking = true;

        appendChatMessage("user", q);
        if (statusBadge) statusBadge.textContent = "Neha is typing...";

        const res = await resolveSmartReply(q);
        aiSession.history.push({ role: "user", text: q });
        aiSession.history.push({ role: "assistant", text: res.speech || res.text, recommendedDoctorId: res.recommendedDoctorId || null });
        if (res.recommendedDoctorId) aiSession.lastRecommendedDoctorId = res.recommendedDoctorId;
        aiSession.isThinking = false;

        appendChatMessage("ai", res.text, res.speech, {
          action: res.action,
          recommendedDoctorId: res.recommendedDoctorId,
          providerLabel: res.providerLabel
        });
        speakVoice(res.speech);
        if (statusBadge) statusBadge.textContent = "Live Voice Active · Speech & Audio Ready";
      };

      // Voice Queries rotation for fallback Voice Note
      const patientVoiceQueries = [
        "What are Dr. Ananya Rao’s hours and fees?",
        "My child has a fever. When is the pediatrician available?",
        "Is a dentist available for a toothache?",
        "Can I call after the clinic closes at night?",
        "What is the current live token number?",
        "Which doctor treats skin allergies and rashes?"
      ];
      let vqIndex = 0;

      // Smart Dual-Mode Voice Input (Web Speech API + Resilient Voice Note Engine)
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      let recognition = null;
      let isListening = false;

      if (SpeechRecognition) {
        try {
          recognition = new SpeechRecognition();
          recognition.continuous = false;
          recognition.interimResults = false;
          recognition.lang = localStorage.getItem("carewell_lang_v2") === "hi" ? "hi-IN" : "en-IN";

          recognition.onstart = () => {
            isListening = true;
            if (statusBadge) statusBadge.textContent = "Listening...";
            if (micInstruction) micInstruction.textContent = "Listening (voice active)";
            heroMicBtn?.classList.add("ring-4", "ring-sky-200", "animate-pulse");
            $s("#wave-bars-container")?.classList.add("scale-110");
          };

          recognition.onresult = (event) => {
            const spoken = event.results[0][0].transcript;
            if (textInput) textInput.value = spoken;
            handleUserQuery(spoken);
          };

          recognition.onerror = (event) => {
            console.warn("Speech recognition fallback triggered:", event.error);
            isListening = false;
            triggerVoiceNoteFallback();
          };

          recognition.onend = () => {
            isListening = false;
            if (statusBadge) statusBadge.textContent = "Live Voice Active · Speech & Audio Ready";
            if (micInstruction) micInstruction.textContent = "Tap mic to speak or record voice note";
            heroMicBtn?.classList.remove("ring-4", "ring-sky-200", "animate-pulse");
          };
        } catch (e) {
          recognition = null;
        }
      }

      function triggerVoiceNoteFallback() {
        const customTyped = textInput && textInput.value.trim();
        const queryToUse = customTyped || patientVoiceQueries[vqIndex++ % patientVoiceQueries.length];
        if (textInput) textInput.value = "";

        if (statusBadge) statusBadge.textContent = "Voice Note Recording (0:04)...";
        if (micInstruction) micInstruction.textContent = "Processing voice note audio...";
        heroMicBtn?.classList.add("ring-4", "ring-sky-200", "animate-pulse");

        setTimeout(async () => {
          heroMicBtn?.classList.remove("ring-4", "ring-sky-200", "animate-pulse");
          if (statusBadge) statusBadge.textContent = "Neha is listening...";
          if (micInstruction) micInstruction.textContent = "Tap mic to speak or record voice note";
          appendChatMessage("user", `Voice Note (0:04) · "${queryToUse}"`);

          const res = await resolveSmartReply(queryToUse);
          aiSession.history.push({ role: "user", text: queryToUse });
          aiSession.history.push({ role: "assistant", text: res.speech || res.text, recommendedDoctorId: res.recommendedDoctorId || null });
          if (res.recommendedDoctorId) aiSession.lastRecommendedDoctorId = res.recommendedDoctorId;
          appendChatMessage("ai", res.text, res.speech, {
            action: res.action,
            recommendedDoctorId: res.recommendedDoctorId,
            providerLabel: res.providerLabel
          });
          speakVoice(res.speech);
          if (statusBadge) statusBadge.textContent = "Live Voice Active · Speech & Audio Ready";
        }, 500);
      }

      const toggleListening = () => {
        const customTyped = textInput && textInput.value.trim();
        if (customTyped) {
          submitText();
          return;
        }

        if (recognition) {
          if (isListening) {
            recognition.stop();
          } else {
            try {
              recognition.start();
            } catch (e) {
              triggerVoiceNoteFallback();
            }
          }
        } else {
          triggerVoiceNoteFallback();
        }
      };

      heroMicBtn?.addEventListener("click", toggleListening);
      inputMicBtn?.addEventListener("click", toggleListening);
      voiceNoteBtn?.addEventListener("click", triggerVoiceNoteFallback);

      // Initial greeting replay button
      chatContainer?.querySelectorAll(".btn-replay-speech").forEach((btn) => {
        btn.addEventListener("click", () => {
          speakVoice(btn.dataset.speech || "");
        });
      });

      // Quick Questions
      $$s(".btn-quick-q").forEach((btn) => {
        btn.addEventListener("click", () => {
          handleUserQuery(btn.dataset.aiQ);
        });
      });

      // Submit custom text
      const submitText = () => {
        const val = textInput ? textInput.value : "";
        if (val && val.trim()) {
          handleUserQuery(val);
          textInput.value = "";
        }
      };

      sendBtn?.addEventListener("click", submitText);
      textInput?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          submitText();
        }
      });

      // Initial question or initial speech
      if (initialQuestion) {
        handleUserQuery(initialQuestion);
      } else {
        speakVoice("Hello! I’m Neha, aroclin’s 24/7 front-desk care coordinator. Tell me how I can help you today.");
      }
    },

    testWhatsAppAutoBooking(name = "Ritu Sharma", phone = "9811111111", service = "General Physician OPD Consultation", slot = "Today 11:30 AM") {
      sShowToast(`WhatsApp Slot Hold initiated for ${name}!`);

      // Save booking & outbox entry immediately so Bookings + Outbox update
      const todayIso = new Date().toISOString().split("T")[0];
      const bookingId = `CW-${String(2000 + (Date.now() % 7000)).padStart(4, "0")}`;
      const existingAppts = sReadJson("carewell_appointments", []);
      const usedTokens = existingAppts
        .filter((a) => a.status !== "cancelled")
        .map((a) => Number(a.tokenNo) || 0);
      const tokenNo = Math.max(8, ...usedTokens, 0) + 1;
      const newApptId = `cw-wa-${Date.now()}`;
      const matchedDoc = (CareWellData?.doctors || []).find((d) =>
        service.toLowerCase().includes(d.name.replace(/^Dr\.\s*/i, "").toLowerCase()) ||
        service.toLowerCase().includes((d.specialty || "").toLowerCase())
      ) || CareWellData?.doctors?.[0];

      existingAppts.push({
        id: newApptId,
        bookingId,
        tokenNo,
        token: bookingId,
        patientName: name,
        phone,
        age: "",
        doctorId: matchedDoc ? matchedDoc.id : "ananya-rao",
        date: todayIso,
        slot,
        reason: service,
        visitType: "Priority OPD",
        paymentMode: "Pay at Clinic",
        status: "confirmed",
        createdAt: new Date().toISOString()
      });
      sWriteJson("carewell_appointments", existingAppts);

      const outbox = sReadJson("carewell_outbox", []);
      outbox.unshift({
        id: `out-${Date.now()}`,
        phone,
        patient: name,
        kind: "WhatsApp Slot Hold",
        text: `Hello ${name}, your ${service} appointment for ${slot} is on hold. Token No: ${tokenNo} (${bookingId}). Reply 1 to confirm or 2 to cancel.`,
        status: "Delivered",
        createdAt: new Date().toISOString()
      });
      sWriteJson("carewell_outbox", outbox.slice(0, 40));
      renderWhatsAppPanel();
      document.dispatchEvent(new Event("carewell:bookings-updated"));

      const waModalHtml = `
        <div class="p-5 sm:p-7 bg-[#ECE5DD] rounded-3xl relative overflow-hidden" id="wa-reel-modal">
          <!-- WhatsApp Header -->
          <div class="bg-[#075E54] -m-5 sm:-m-7 p-4 sm:p-5 text-white flex items-center justify-between shadow-md mb-5">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-full bg-white text-[#075E54] flex items-center justify-center font-bold">
                <span class="icon icon-message"></span>
              </div>
              <div>
                <div class="flex items-center gap-1.5">
                  <h4 class="font-bold text-sm text-white">aroclin Bot</h4>
                  <span class="icon icon-check text-amber-300"></span>
                </div>
                <p class="text-[11px] text-sky-200">Official WhatsApp Business Account · Online</p>
              </div>
            </div>
            <button id="modal-close-btn" type="button" class="text-sky-100 hover:text-white p-1">
              <span class="icon icon-close"></span>
            </button>
          </div>

          <!-- Chat Messages Container -->
          <div id="wa-reel-chat-box" class="space-y-3 py-2 min-h-[260px] text-xs">
            <!-- Message 1 from Bot -->
            <div class="flex justify-start animate-in fade-in">
              <div class="chat-bubble-bot p-3.5 shadow-xs max-w-[85%] text-slate-800">
                <p class="font-semibold text-[#075E54] mb-1">aroclin Automated System</p>
                <p>Hello <strong>${sEscapeHtml(name)}</strong>!</p>
                <p class="mt-1">Your <strong>${sEscapeHtml(service)}</strong> appointment for <strong>${sEscapeHtml(slot)}</strong> is on hold.</p>
                <p class="mt-2 text-slate-600 bg-mint p-2 rounded-lg border border-sky-100 font-medium">
                  Reply <strong>"1"</strong> to confirm<br>
                  Reply <strong>"2"</strong> to cancel
                </p>
                <span class="text-[10px] text-slate-400 block text-right mt-1">Just now · Delivered</span>
              </div>
            </div>
          </div>

          <!-- Actions -->
          <div class="mt-4 pt-3 border-t border-slate-300/60 flex flex-col gap-2">
            <div id="wa-auto-reply-action" class="flex gap-2">
              <button id="btn-wa-reply-confirm" type="button" class="flex-1 py-2.5 rounded-xl bg-tealbrand text-white font-bold text-xs hover:bg-[#083D54] shadow-xs flex items-center justify-center gap-1.5 transition">
                <span>Reply "1" (Confirm Slot)</span>
                <span class="icon icon-send"></span>
              </button>
              <button id="btn-wa-reply-cancel" type="button" class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 font-medium text-xs hover:bg-slate-50 transition">
                Reply "2" (Cancel)
              </button>
            </div>
          </div>
        </div>
      `;

      showModalHtml(waModalHtml);
      sRefreshIcons();

      const chatBox = $s("#wa-reel-chat-box");
      const actionBox = $s("#wa-auto-reply-action");

      const simulateConfirm = () => {
        if (!chatBox) return;

        chatBox.innerHTML += `
          <div class="flex justify-end animate-in fade-in">
            <div class="chat-bubble-patient p-3 shadow-xs text-slate-900 max-w-[70%]">
              <p class="font-bold">1</p>
              <span class="text-[10px] text-slate-500 block text-right mt-0.5">Just now · Sent</span>
            </div>
          </div>
          <div id="typing-indicator" class="flex justify-start">
            <div class="chat-bubble-bot px-4 py-2.5 shadow-xs flex items-center gap-1">
              <span class="typing-dot"></span>
              <span class="typing-dot"></span>
              <span class="typing-dot"></span>
            </div>
          </div>
        `;

        if (actionBox) actionBox.innerHTML = `<span class="text-xs text-slate-500 text-center w-full">Bot typing confirmation...</span>`;

        setTimeout(async () => {
          $s("#typing-indicator")?.remove();
          chatBox.innerHTML += `
            <div class="flex justify-start animate-in fade-in">
              <div class="chat-bubble-bot p-3.5 shadow-xs max-w-[85%] text-slate-800 border-l-4 border-[#25D366]">
                <p class="font-bold text-tealbrand text-sm"> Thank You! Slot Confirmed.</p>
                <p class="mt-1">Your appointment with Dr. Ananya Rao is confirmed: <strong>Token No. 12 (CW-2048)</strong>.</p>
                <div class="mt-2 p-2 rounded-lg bg-mint text-slate-700 text-[11px] leading-relaxed">
                   Clinic Address: 214, MG Road, Camp, Pune.<br>
                   Number aane se <strong>15 minute pehle WhatsApp alert</strong> aayega taaki clinic me wait na karna pade!
                </div>
                <span class="text-[10px] text-slate-400 block text-right mt-1.5">Auto-Reply · Just now</span>
              </div>
            </div>
          `;

          if (actionBox) {
            const waText = encodeURIComponent(`Hello aroclin! Please confirm my ${service} appointment for ${slot}. Name: ${name}, Phone: ${phone}.`);
            const waNum = (CareWellData?.clinic?.whatsapp || "9876543210").replace(/\D/g, "");
            actionBox.innerHTML = `
              <div class="flex flex-wrap gap-2 w-full">
                <a href="https://wa.me/91${waNum}?text=${waText}" target="_blank" rel="noopener" class="flex-1 py-2 px-3 rounded-xl bg-tealbrand text-white font-semibold text-xs text-center flex items-center justify-center gap-1 shadow-xs hover:bg-[#083D54]">
                  <span>Open Real WhatsApp</span>
                </a>
                <a href="/patient" class="flex-1 py-2 px-3 rounded-xl bg-tealbrand text-white font-semibold text-xs text-center flex items-center justify-center gap-1 shadow-xs">
                  <span>Patient Portal</span>
                </a>
                <button type="button" onclick="window.CareWellSystem.closeAllModals()" class="px-4 py-2 rounded-xl bg-slate-200 text-slate-700 font-semibold text-xs">
                  Done
                </button>
              </div>
            `;
            sRefreshIcons();
          }
        }, 1100);
      };

      const simulateCancel = () => {
        if (!chatBox) return;

        const appts = sReadJson("carewell_appointments", []).map((a) =>
          a.id === newApptId ? { ...a, status: "cancelled" } : a
        );
        sWriteJson("carewell_appointments", appts);
        document.dispatchEvent(new Event("carewell:bookings-updated"));

        chatBox.innerHTML += `
          <div class="flex justify-end animate-in fade-in">
            <div class="chat-bubble-patient p-3 shadow-xs text-slate-900 max-w-[70%] bg-amber-100 text-amber-900">
              <p class="font-bold">2</p>
              <span class="text-[10px] text-slate-500 block text-right mt-0.5">Just now · Sent</span>
            </div>
          </div>
          <div class="flex justify-start animate-in fade-in mt-2">
            <div class="chat-bubble-bot p-3 shadow-xs max-w-[85%] text-slate-800">
              <p>Your appointment has been cancelled. Visit our website or message us whenever you need to book again.</p>
            </div>
          </div>
        `;

        if (actionBox) {
          actionBox.innerHTML = `
            <button type="button" onclick="window.CareWellSystem.closeAllModals()" class="w-full py-2 rounded-xl bg-slate-200 text-slate-700 font-semibold text-xs">
              Close
            </button>
          `;
        }
      };

      $s("#btn-wa-reply-confirm")?.addEventListener("click", simulateConfirm);
      $s("#btn-wa-reply-cancel")?.addEventListener("click", simulateCancel);
    },

  };

  function advanceQueueToken(isAuto = false) {
    const qState = sReadJson("carewell_queue_state", {
      doctorId: "ananya-rao",
      current: 8,
      yourToken: 12,
      avgMinsPerPatient: 7.5
    });
    if (isAuto && qState.current >= qState.yourToken) return;
    qState.current += 1;
    sWriteJson("carewell_queue_state", qState);

    const desk = sReadJson("carewell_owner_desk", {
      totalBookings: 14,
      confirmed: 11,
      cancelled: 2,
      noShow: 1,
      collection: 7200,
      reviewsToday: 3,
      missedCalls: 12,
      recoveredCalls: 10
    });
    desk.collection += 500;
    sWriteJson("carewell_owner_desk", desk);

    const strip = $s("#hero-urgency-strip");
    if (strip) {
      strip.textContent = `Open till 8 PM · Token #${qState.current} running · 4.9 Google (620+ Reviews)`;
    }

    sendAutomatedWhatsApp(
      "9811111111",
      "Next Patient",
      `OPD alert: Token #${qState.current} is now being called. Please proceed to the doctor’s room.`
    );
    if (!isAuto) {
      sShowToast(`Token #${qState.current} ab OPD room mein bulaya gaya — Patient ko WhatsApp message bhej diya`);
    }
    if (qState.yourToken - qState.current === 2) {
      sendAutomatedWhatsApp(
        "9811111111",
        "Riya Sharma",
        `Token alert: Your turn for token ${qState.yourToken} is expected in about 15 minutes. Please proceed to the clinic.`
      );
    }
    window.__carewellQueueCountdown = 90;
    renderQueuePanel();
    renderOwnerDashboard();
    renderWhatsAppPanel();
    sRefreshIcons();
  }

  function renderOwnerDashboard() {
    const container = $s("#owner-desk-panel");
    if (!container) return;

    const qState = sReadJson("carewell_queue_state", {
      doctorId: "ananya-rao",
      current: 8,
      yourToken: 12,
      avgMinsPerPatient: 7.5
    });
    const desk = sReadJson("carewell_owner_desk", {
      totalBookings: 14,
      confirmed: 11,
      cancelled: 2,
      noShow: 1,
      collection: 7200,
      reviewsToday: 3,
      missedCalls: 12,
      recoveredCalls: 10
    });
    const nextTokenNum = qState.current + 1;

    container.innerHTML = `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="rounded-2xl border border-sky-100 bg-mint/50 p-5">
          <div class="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Today's bookings</span>
            <span class="icon icon-calendar icon-sm text-tealbrand"></span>
          </div>
          <p class="mt-2 font-display text-3xl font-bold text-slate-950">${desk.totalBookings}</p>
          <p class="mt-1 text-xs text-tealbrand font-medium">Live OPD Schedule</p>
        </div>
        <div class="rounded-2xl border border-sky-200 bg-mint/80 p-5">
          <div class="flex items-center justify-between text-xs font-semibold text-tealbrand">
            <span>Confirmed</span>
            <span class="icon icon-check icon-sm text-tealbrand"></span>
          </div>
          <p class="mt-2 font-display text-3xl font-bold text-tealbrand">${desk.confirmed}</p>
          <p class="mt-1 text-xs text-slate-600">WhatsApp verified</p>
        </div>
        <div class="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
          <div class="flex items-center justify-between text-xs font-semibold text-amber-800">
            <span>Cancelled</span>
            <span class="icon icon-close icon-sm text-amber-700"></span>
          </div>
          <p class="mt-2 font-display text-3xl font-bold text-amber-800">${desk.cancelled}</p>
          <p class="mt-1 text-xs text-slate-500">Slots auto-reopened</p>
        </div>
        <div class="rounded-2xl border border-amber-200 bg-amber-50/60 p-5">
          <div class="flex items-center justify-between text-xs font-semibold text-amber-800">
            <span>No-Show</span>
            <span class="icon icon-clock icon-sm text-amber-700"></span>
          </div>
          <p class="mt-2 font-display text-3xl font-bold text-amber-900">${desk.noShow}</p>
          <p class="mt-1 text-xs text-slate-500">Auto-follow-up sent</p>
        </div>
      </div>

      <div class="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div class="rounded-2xl border border-sky-100 bg-white p-5 shadow-xs flex items-center justify-between gap-4">
          <div>
            <p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Today's collection</p>
            <p class="mt-1 font-display text-3xl font-bold text-slate-950">₹${desk.collection.toLocaleString("en-IN")}</p>
            <p class="mt-1 text-xs text-tealbrand font-semibold">${qState.current} patients seen today</p>
          </div>
          <span class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-mint text-tealbrand">
            <span class="icon icon-currency-rupee icon-md"></span>
          </span>
        </div>

        <div class="rounded-2xl border border-sky-100 bg-white p-5 shadow-xs flex items-center justify-between gap-4">
          <div>
            <p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Google Reviews Today</p>
            <p class="mt-1 font-display text-3xl font-bold text-slate-950">+${desk.reviewsToday} <span class="text-base font-semibold text-amber-600">(4.9 avg)</span></p>
            <p class="mt-1 text-xs text-slate-600">Auto-review link after checkup</p>
          </div>
          <span class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <span class="icon icon-star icon-md"></span>
          </span>
        </div>

        <div class="rounded-2xl border border-sky-100 bg-white p-5 shadow-xs flex items-center justify-between gap-4">
          <div>
            <p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Missed Calls AI</p>
            <p class="mt-1 font-display text-2xl font-bold text-slate-950">${desk.missedCalls} missed · <span class="text-tealbrand">${desk.recoveredCalls} recovered</span></p>
            <p class="mt-1 text-xs text-tealbrand font-semibold">83% patients saved from leaving</p>
          </div>
          <span class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-mint text-tealbrand">
            <span class="icon icon-phone icon-md"></span>
          </span>
        </div>
      </div>

      <div class="mt-5 rounded-3xl bg-mint border border-sky-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p class="text-xs font-bold uppercase tracking-wider text-tealbrand">Receptionist 1-Click Control</p>
          <p class="mt-1 text-base sm:text-lg font-display font-semibold text-slate-950">Token #${qState.current} is being served · Token #${nextTokenNum} is next</p>
          <p class="text-xs text-slate-600 mt-0.5">Selecting this button sends the patient a WhatsApp update.</p>
        </div>
        <button id="owner-next-token-btn" type="button" class="inline-flex h-13 shrink-0 items-center justify-center gap-2 rounded-2xl bg-tealbrand px-6 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#083D54] active:scale-[0.99] transition">
          <span>Call next · #${nextTokenNum}</span>
          <span class="icon icon-message icon-sm text-white"></span>
        </button>
      </div>
    
      <div class="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="rounded-2xl border border-sky-200 bg-mint/60 p-5">
          <p class="text-xs font-bold uppercase tracking-wider text-tealbrand mb-3">Issue a walk-in token</p>
          <div class="flex min-w-0 flex-col gap-2 min-[480px]:flex-row">
            <select id="walkin-doctor-select" class="h-10 min-w-0 w-full flex-1 rounded-xl border border-sky-200 bg-white px-3 text-sm outline-none min-[480px]:w-auto">
              <option value="ananya-rao">Dr. Ananya Rao (General Physician)</option>
              <option value="vikram-shah">Dr. Vikram Shah (Cardiologist)</option>
              <option value="meera-iyer">Dr. Meera Iyer (Dermatologist)</option>
              <option value="arjun-patel">Dr. Arjun Patel (Orthopedics)</option>
              <option value="neha-kulkarni">Dr. Neha Kulkarni (Gynecologist)</option>
              <option value="sameer-khan">Dr. Sameer Khan (Pediatrician)</option>
              <option value="kabir-jain">Dr. Kabir Jain (Dentist)</option>
              <option value="leela-nair">Dr. Leela Nair (ENT)</option>
            </select>
            <button id="walkin-token-btn" type="button" class="h-10 w-full shrink-0 rounded-xl bg-tealbrand px-4 text-xs font-bold text-white hover:bg-[#083D54] transition min-[480px]:w-auto">Issue token</button>
          </div>
          <p id="walkin-result" class="hidden mt-2 text-xs font-semibold text-tealbrand"></p>
        </div>
        <div class="rounded-2xl border border-sky-100 bg-white p-5 shadow-xs">
          <p class="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Today's collection breakdown</p>
          <div class="grid grid-cols-2 gap-3 text-center">
            <div class="rounded-xl bg-mint/60 border border-sky-100 p-3">
              <p class="text-[10px] font-semibold text-slate-500 uppercase">Cash</p>
              <p id="desk-cash" class="mt-1 font-display text-xl font-bold text-slate-900">&#8377;3,200</p>
            </div>
            <div class="rounded-xl bg-tealbrand/5 border border-tealbrand/20 p-3">
              <p class="text-[10px] font-semibold text-slate-500 uppercase">UPI</p>
              <p id="desk-upi" class="mt-1 font-display text-xl font-bold text-tealbrand">&#8377;4,000</p>
            </div>
          </div>
          <p class="mt-2 text-center text-xs font-bold text-slate-700">Total: <span id="desk-total-split">&#8377;7,200</span></p>
        </div>
      </div>
    `;

    $s("#owner-next-token-btn")?.addEventListener("click", () => {
      advanceQueueToken(false);
    });

    $s("#walkin-token-btn")?.addEventListener("click", () => {
      const doctorId = $s("#walkin-doctor-select")?.value;
      const doctor = CareWellData.doctors.find(d => d.id === doctorId) || CareWellData.doctors[0];
      const qState = sReadJson("carewell_queue_state", { current: 8, yourToken: 12 });
      const newToken = qState.yourToken + 1;
      qState.yourToken = newToken;
      sWriteJson("carewell_queue_state", qState);
      const desk = sReadJson("carewell_owner_desk", { totalBookings: 14, collection: 7200 });
      desk.totalBookings += 1;
      desk.confirmed = (desk.confirmed || 11) + 1;
      sWriteJson("carewell_owner_desk", desk);
      const resultEl = $s("#walkin-result");
      if (resultEl) {
        resultEl.textContent = `Walk-in Token #${newToken} issued for ${sEscapeHtml(doctor.name)} — Chaliye andar!`;
        resultEl.classList.remove("hidden");
      }
      sShowToast(`Walk-in Token #${newToken} (${sEscapeHtml(doctor.name)}) ready!`);
      renderOwnerDashboard();
      renderQueuePanel();
      sRefreshIcons();
    });
  }

  // Initialize System on load
  window.addEventListener("carewell:outbox-updated", () => renderWhatsAppPanel());

  function initSystem() {
    initSystemStorage();
    window.__carewellQueueCountdown = 90;
    renderOwnerDashboard();
    renderQueuePanel();
    renderWhatsAppPanel();
    sRefreshIcons();

    if (!window.__carewellQueueTicker) {
      window.__carewellQueueTicker = setInterval(() => {
        window.__carewellQueueCountdown = (window.__carewellQueueCountdown || 90) - 1;
        if (window.__carewellQueueCountdown <= 0) {
          window.__carewellQueueCountdown = 90;
          advanceQueueToken(true);
        } else {
          const el = $s("#queue-countdown-sec");
          if (el) el.textContent = String(window.__carewellQueueCountdown);
        }
      }, 1000);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSystem);
  } else {
    initSystem();
  }
})();
