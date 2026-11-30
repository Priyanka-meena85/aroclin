(function () {
  "use strict";

  const OUTBOX_KEY = "carewell_outbox";
  const FOLLOWUP_KEY = "carewell_followups";
  const read = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch (e) { return fallback; }
  };
  const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

  function enqueueWhatsApp({ phone, patient, kind, text, dueAt = Date.now(), appointmentId = "", followupId = "" }) {
    const outbox = read(OUTBOX_KEY, []);
    const message = {
      id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      phone: String(phone || "").replace(/\D/g, ""),
      patient: patient || "Patient",
      kind: kind || "Reminder",
      appointmentId,
      followupId,
      text: String(text || ""),
      status: Number(dueAt) > Date.now() ? "Scheduled" : "Ready to Send",
      dueAt: new Date(dueAt).toISOString(),
      createdAt: new Date().toISOString()
    };
    outbox.unshift(message);
    write(OUTBOX_KEY, outbox.slice(0, 100));
    if (window.CareWellApi?.getToken() && message.phone.length >= 10) {
      window.CareWellApi.scheduleWhatsApp({
        phone: message.phone,
        patient: message.patient,
        kind: message.kind,
        text: message.text,
        dueAt: message.dueAt,
        appointmentId: message.appointmentId,
        followupId: message.followupId
      }).catch((error) => {
        message.serverSyncError = String(error.message || error).slice(0, 160);
        const saved = read(OUTBOX_KEY, []);
        const row = saved.find((item) => item.id === message.id);
        if (row) { row.serverSyncError = message.serverSyncError; write(OUTBOX_KEY, saved); }
      });
    }
    window.dispatchEvent(new CustomEvent("carewell:outbox-updated", { detail: message }));
    return message;
  }

  function scheduleReviewRequest(appointment, delayMs = 30 * 60 * 1000) {
    if (!appointment) return null;
    const outbox = read(OUTBOX_KEY, []);
    const existing = outbox.find((item) => item.kind === "Visit Feedback" && item.appointmentId === appointment.id);
    if (existing) return existing;
    return enqueueWhatsApp({
      phone: appointment.phone || appointment.patientPhone,
      patient: appointment.patientName || appointment.name,
      kind: "Visit Feedback",
      appointmentId: appointment.id,
      text: `Thank you for visiting CareWell Clinic. We welcome your honest feedback. Leave a Google review or send private feedback here: ${new URL("/review", location.origin).href}`,
      dueAt: Date.now() + delayMs
    });
  }

  function scheduleFollowup({ patientId, patient, phone, reason, dueDate, doctor }) {
    if (!dueDate) return null;
    const followups = read(FOLLOWUP_KEY, []);
    const id = `fu-${patientId || "patient"}-${dueDate}-${String(reason).slice(0, 16).replace(/\W/g, "")}`;
    let record = followups.find((item) => item.id === id);
    if (!record) {
      record = { id, patientId, patient, phone, reason, dueDate, doctor, status: "scheduled" };
      followups.unshift(record);
      write(FOLLOWUP_KEY, followups);
    }
    const remindAt = new Date(`${dueDate}T09:00:00`).getTime() - 24 * 60 * 60 * 1000;
    const outbox = read(OUTBOX_KEY, []);
    const existing = outbox.find((item) => item.followupId === id);
    if (!existing) {
      const message = enqueueWhatsApp({
        phone,
        patient,
        kind: "Follow-up Reminder",
        followupId: id,
        text: `CareWell Clinic reminder: your follow-up for ${reason} is due on ${dueDate}. Reply to book an appointment.`,
        dueAt: Math.max(Date.now(), remindAt)
      });
      const saved = read(OUTBOX_KEY, []);
      const row = saved.find((item) => item.id === message.id);
      if (row) { row.followupId = id; write(OUTBOX_KEY, saved); }
    }
    return record;
  }

  function processDueMessages() {
    const outbox = read(OUTBOX_KEY, []);
    let changed = false;
    const now = Date.now();
    outbox.forEach((message) => {
      if (message.status === "Scheduled" && new Date(message.dueAt || message.createdAt).getTime() <= now) {
        message.status = "Ready to Send";
        message.readyAt = new Date(now).toISOString();
        changed = true;
      }
    });
    if (changed) {
      write(OUTBOX_KEY, outbox);
      window.dispatchEvent(new CustomEvent("carewell:outbox-updated"));
    }
  }

  window.CareWellAutomation = {
    enqueueWhatsApp,
    scheduleReviewRequest,
    scheduleFollowup,
    processDueMessages,
    getWhatsAppUrl(message) {
      const phone = String(message?.phone || "").replace(/\D/g, "");
      return phone ? `https://wa.me/${phone}?text=${encodeURIComponent(message.text || "")}` : "";
    }
  };

  processDueMessages();
  window.setInterval(processDueMessages, 30000);
  window.addEventListener("focus", processDueMessages);
  window.addEventListener("storage", (event) => {
    if (event.key === OUTBOX_KEY) processDueMessages();
  });
})();
