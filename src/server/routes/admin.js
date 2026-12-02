"use strict";

const crypto = require("crypto");
const { saveDb } = require("../db");
const { parseJsonBody, requireAuth, sendJson } = require("../http");
const { processScheduledWhatsApp } = require("../notifications");
const { hashPassword, safeSecretEqual } = require("../security");
const {
  allocateNextToken,
  findSlotConflict,
  formatDoctorDisplayName,
  getDoctorSlotsForDate,
  todayInIst
} = require("../slots");

async function handleAdminAndAutomationRoutes(ctx) {
  const { req, res, pathname, db } = ctx;

  if (pathname === "/api/cron/process-messages" && req.method === "GET") {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || !safeSecretEqual(req.headers.authorization, `Bearer ${cronSecret}`)) {
      sendJson(res, 401, { error: "Unauthorized." });
      return true;
    }
    const processed = await processScheduledWhatsApp();
    if (!processed) {
      sendJson(res, 503, { error: "WhatsApp Business API is not configured." });
      return true;
    }
    sendJson(res, 200, { success: true });
    return true;
  }

  if (pathname === "/api/admin/feedback" && req.method === "GET") {
    const claims = requireAuth(req, res, ["admin"]);
    if (claims) sendJson(res, 200, { feedback: db.privateFeedback || [] });
    return true;
  }

  if (pathname === "/api/admin/staff" && req.method === "GET") {
    const claims = requireAuth(req, res, ["admin"]);
    if (!claims) return true;
    sendJson(res, 200, {
      staff: (db.staffAccounts || []).map(({ id, name, username, role, doctorId, active }) => ({
        id, name, username, role, doctorId, active
      }))
    });
    return true;
  }

  if (pathname === "/api/admin/staff" && req.method === "POST") {
    const claims = requireAuth(req, res, ["admin"]);
    if (!claims) return true;
    try {
      const payload = await parseJsonBody(req);
      const role = String(payload.role || "").toLowerCase();
      const username = String(payload.username || "").trim().toLowerCase();
      const name = String(payload.name || "").trim().slice(0, 100);
      const password = String(payload.password || "");
      const doctorId = String(payload.doctorId || "");
      if (!["doctor", "receptionist"].includes(role) || !/^[a-z0-9._@-]{3,80}$/.test(username) || name.length < 2 || password.length < 12) {
        sendJson(res, 400, { error: "Provide a name, valid staff login, and a password of at least 12 characters." });
        return true;
      }
      if (role === "doctor" && !db.doctors.some((doctor) => doctor.id === doctorId)) {
        sendJson(res, 400, { error: "Choose an existing doctor profile for this account." });
        return true;
      }
      db.staffAccounts = db.staffAccounts || [];
      if (db.staffAccounts.some((account) => account.username.toLowerCase() === username)) {
        sendJson(res, 409, { error: "That staff login already exists." });
        return true;
      }
      const passwordRecord = hashPassword(password);
      const account = {
        id: `staff-${crypto.randomBytes(8).toString("hex")}`,
        name,
        username,
        role,
        doctorId: role === "doctor" ? doctorId : "",
        active: true,
        ...passwordRecord,
        createdAt: new Date().toISOString()
      };
      db.staffAccounts.unshift(account);
      saveDb();
      sendJson(res, 201, {
        success: true,
        staff: { id: account.id, name, username, role, doctorId: account.doctorId, active: true }
      });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return true;
  }

  if (pathname === "/api/admin/dashboard" && req.method === "GET") {
    const claims = requireAuth(req, res, ["admin"]);
    if (!claims) return true;
    const today = todayInIst();
    const monthPrefix = today.slice(0, 7);
    const totalAppointments = db.appointments.length;
    const confirmed = db.appointments.filter((a) => a.status === "confirmed");
    const cancelled = db.appointments.filter((a) => a.status === "cancelled");
    const paidAmount = (a) => (a.paymentStatus === "paid" ? (Number(a.paymentAmount) || 0) : 0);
    const todayRevenue = db.appointments
      .filter((a) => a.date === today && a.status !== "cancelled")
      .reduce((sum, a) => sum + paidAmount(a), 0);
    const monthlyRevenue = db.appointments
      .filter((a) => String(a.date || "").startsWith(monthPrefix) && a.status !== "cancelled")
      .reduce((sum, a) => sum + paidAmount(a), 0);

    const doctorStats = db.doctors.map((d) => {
      const docApts = confirmed.filter((a) => a.doctorId === d.id);
      const docRevenue = docApts.reduce((sum, a) => sum + paidAmount(a), 0);
      return {
        id: d.id,
        name: d.name,
        specialty: d.specialty,
        patientCount: docApts.length,
        revenue: docRevenue,
        rating: d.rating,
        isOnLeave: d.isOnLeave
      };
    });

    sendJson(res, 200, {
      totalBookings: totalAppointments,
      confirmedCount: confirmed.length,
      cancelledCount: cancelled.length,
      todayRevenue,
      monthlyRevenue,
      doctorStats,
      appointments: (db.appointments || []).slice(0, 500),
      followups: db.followups || [],
      ops: {
        inventory: db.inventory || [],
        shiftRoster: db.shiftRoster || {},
        healthCamps: db.healthCamps || [],
        followups: db.followups || []
      }
    });
    return true;
  }

  if (pathname === "/api/admin/ops" && (req.method === "GET" || req.method === "POST")) {
    const claims = requireAuth(req, res, ["admin", "receptionist"]);
    if (!claims) return true;
    if (req.method === "GET") {
      sendJson(res, 200, {
        inventory: db.inventory || [],
        shiftRoster: db.shiftRoster || {},
        healthCamps: db.healthCamps || [],
        followups: db.followups || []
      });
      return true;
    }
    try {
      const payload = await parseJsonBody(req);
      if (Array.isArray(payload.inventory)) {
        db.inventory = payload.inventory.slice(0, 200).map((entry) => {
          const itemLabel = String(entry?.item || entry?.name || "").trim().slice(0, 100);
          const qtyVal = Math.max(0, Math.min(100000, Number(entry?.qty ?? entry?.stock) || 0));
          const minVal = Math.max(0, Math.min(100000, Number(entry?.min ?? entry?.minLevel) || 0));
          return {
            id: String(entry?.id || `inv-${Date.now()}`).slice(0, 40),
            item: itemLabel,
            category: String(entry?.category || "OPD").trim().slice(0, 40),
            qty: qtyVal,
            min: minVal,
            unit: String(entry?.unit || "units").trim().slice(0, 24)
          };
        }).filter((x) => x.item);
      }
      if (payload.shiftRoster && typeof payload.shiftRoster === "object" && !Array.isArray(payload.shiftRoster)) {
        const cleanRoster = {};
        for (const [k, v] of Object.entries(payload.shiftRoster).slice(0, 120)) {
          cleanRoster[String(k).slice(0, 60)] = String(v).slice(0, 40);
        }
        db.shiftRoster = cleanRoster;
      }
      if (Array.isArray(payload.followups)) {
        db.followups = payload.followups.slice(0, 500);
      }
      if (Array.isArray(payload.healthCamps)) {
        db.healthCamps = payload.healthCamps.slice(0, 100);
      }
      saveDb();
      sendJson(res, 200, {
        success: true,
        inventory: db.inventory || [],
        shiftRoster: db.shiftRoster || {},
        healthCamps: db.healthCamps || [],
        followups: db.followups || []
      });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/admin/queue/shift" && req.method === "POST") {
    const claims = requireAuth(req, res, ["admin", "receptionist"]);
    if (!claims) return true;
    try {
      const { appointmentId, targetDoctorId } = await parseJsonBody(req);
      const apt = db.appointments.find((a) => a.id === appointmentId);
      const targetDoc = db.doctors.find((d) => d.id === targetDoctorId);
      if (!apt || !targetDoc) {
        sendJson(res, 404, { error: "Appointment or target doctor not found." });
        return true;
      }
      if (targetDoc.isOnLeave) {
        sendJson(res, 409, { error: `${formatDoctorDisplayName(targetDoc.name)} is currently on leave.` });
        return true;
      }
      const allowedSlots = getDoctorSlotsForDate(targetDoc, apt.date);
      if (!allowedSlots.includes(apt.slot)) {
        sendJson(res, 400, { error: `${formatDoctorDisplayName(targetDoc.name)} is not scheduled at ${apt.slot} on ${apt.date}.` });
        return true;
      }
      if (findSlotConflict(db, targetDoc.id, apt.date, apt.slot, apt.id)) {
        sendJson(res, 409, { error: `${formatDoctorDisplayName(targetDoc.name)} already has an appointment booked at ${apt.slot} on ${apt.date}.` });
        return true;
      }
      apt.doctorId = targetDoc.id;
      apt.doctorName = formatDoctorDisplayName(targetDoc.name);
      apt.specialty = targetDoc.specialty;
      apt.tokenNo = allocateNextToken(db, targetDoc.id, apt.date, apt.id);
      saveDb();
      sendJson(res, 200, {
        success: true,
        appointment: apt,
        message: `Patient ${apt.patientName} shifted to ${formatDoctorDisplayName(targetDoc.name)} (Token #${apt.tokenNo}).`
      });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/automation/schedule" && req.method === "POST") {
    const claims = requireAuth(req, res, ["doctor", "admin", "receptionist"]);
    if (!claims) return true;
    try {
      const payload = await parseJsonBody(req);
      const phone = String(payload.phone || "").replace(/\D/g, "");
      const dueAt = new Date(payload.dueAt || Date.now());
      const text = String(payload.text || "").trim().slice(0, 900);
      const kind = String(payload.kind || "Reminder").slice(0, 60);
      const appointmentId = String(payload.appointmentId || "").slice(0, 100);
      const followupId = String(payload.followupId || "").slice(0, 120);
      if (phone.length < 10 || phone.length > 15 || !text || Number.isNaN(dueAt.getTime())) {
        sendJson(res, 400, { error: "Provide a valid patient phone number, message, and send time." });
        return true;
      }
      db.scheduledMessages = db.scheduledMessages || [];
      const existing = db.scheduledMessages.find(
        (item) => (appointmentId && item.appointmentId === appointmentId && item.kind === kind) || (followupId && item.followupId === followupId)
      );
      if (existing) {
        sendJson(res, 200, { success: true, message: { id: existing.id, status: existing.status, dueAt: existing.dueAt } });
        return true;
      }
      const record = {
        id: `msg-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        phone,
        patient: String(payload.patient || "Patient").slice(0, 100),
        kind,
        appointmentId,
        followupId,
        text,
        dueAt: dueAt.toISOString(),
        status: "Scheduled",
        attempts: 0,
        createdAt: new Date().toISOString()
      };
      db.scheduledMessages.unshift(record);
      db.scheduledMessages = db.scheduledMessages.slice(0, 2000);
      saveDb();
      sendJson(res, 201, { success: true, message: { id: record.id, status: record.status, dueAt: record.dueAt } });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/whatsapp/simulate-reply" && req.method === "POST") {
    try {
      const claims = requireAuth(req, res, ["admin", "receptionist"]);
      if (!claims) return true;
      const { phone, replyText, appointmentId } = await parseJsonBody(req);
      const apt = appointmentId
        ? db.appointments.find((a) => a.id === appointmentId)
        : db.appointments.find((a) => a.patientPhone === phone && a.status !== "cancelled");
      if (!apt) {
        sendJson(res, 404, { error: "No active appointment found for this reference" });
        return true;
      }
      if (typeof replyText !== "string") {
        sendJson(res, 400, { error: "replyText is required." });
        return true;
      }
      if (replyText.trim() === "1") {
        const doctor = db.doctors.find((d) => d.id === apt.doctorId);
        if (doctor && doctor.isOnLeave) {
          sendJson(res, 409, { error: `${formatDoctorDisplayName(doctor.name)} is on leave. Slot cannot be confirmed.` });
          return true;
        }
        if (findSlotConflict(db, apt.doctorId, apt.date, apt.slot, apt.id)) {
          sendJson(res, 409, { error: "This slot has already been booked by another patient." });
          return true;
        }
        if (apt.status === "cancelled") {
          apt.tokenNo = allocateNextToken(db, apt.doctorId, apt.date, apt.id);
        }
        apt.status = "confirmed";
        saveDb();
        sendJson(res, 200, {
          success: true,
          status: "confirmed",
          reply: `Your appointment ${apt.id} is confirmed. Token No. ${apt.tokenNo}. Please arrive 15 minutes before your scheduled time.`
        });
      } else if (replyText.trim() === "2") {
        apt.status = "cancelled";
        saveDb();
        sendJson(res, 200, {
          success: true,
          status: "cancelled",
          reply: "Your appointment has been cancelled. The slot is available again."
        });
      } else {
        sendJson(res, 200, {
          success: true,
          status: apt.status,
          reply: 'aroclin Bot: Reply "1" to confirm or "2" to cancel.'
        });
      }
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/monitoring/daily-report" && req.method === "GET") {
    const claims = requireAuth(req, res, ["admin"]);
    if (!claims) return true;
    sendJson(res, 200, {
      date: new Date().toISOString().split("T")[0],
      bookings: (db.appointments || []).length,
      crashes: (db.crashLogs || []).length,
      summary: `Kal ${(db.appointments || []).length} booking, 0 payment fail, ${(db.crashLogs || []).length} crash.`
    });
    return true;
  }

  return false;
}

module.exports = { handleAdminAndAutomationRoutes };
