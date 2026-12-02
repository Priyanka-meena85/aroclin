"use strict";

const crypto = require("crypto");
const { generateUniqueId, getOwnedPatientIds, saveDb } = require("../db");
const { parseJsonBody, requireAuth, sendJson } = require("../http");
const {
  allocateNextToken,
  findSlotConflict,
  formatDoctorDisplayName,
  getDoctorSlotsForDate,
  isValidBookingDate,
  normalizePhone,
  todayInIst
} = require("../slots");

const ALLOWED_VISIT_TYPES = new Set(["New visit", "Follow-up", "Video Consult", "In-clinic", "Walk-in"]);
const ALLOWED_GENDERS = new Set(["Female", "Male", "Other", "Not specified"]);
const ALLOWED_STATUS_UPDATES = new Set(["confirmed", "checked-in", "done", "noshow", "cancelled"]);

async function handleAppointmentRoutes(ctx) {
  const { req, res, pathname, db } = ctx;

  if (pathname === "/api/appointments" && req.method === "GET") {
    const claims = requireAuth(req, res, ["admin", "receptionist", "doctor", "patient"]);
    if (!claims) return true;
    let list = [];
    if (claims.role === "admin" || claims.role === "receptionist") {
      list = (db.appointments || []).slice(0, 500);
    } else if (claims.role === "doctor") {
      list = (db.appointments || []).filter((a) => a.doctorId === claims.doctorId).slice(0, 500);
    } else {
      const ownedIds = getOwnedPatientIds(db, claims);
      const email = String(claims.email || "").toLowerCase();
      list = (db.appointments || []).filter(
        (a) => String(a.patientEmail || "").toLowerCase() === email || ownedIds.has(a.patientId)
      );
    }
    sendJson(res, 200, { appointments: list });
    return true;
  }

  if (pathname === "/api/appointments/walkin" && req.method === "POST") {
    const claims = requireAuth(req, res, ["admin", "receptionist"]);
    if (!claims) return true;
    try {
      const payload = await parseJsonBody(req);
      const patientName = String(payload.patientName || "").trim();
      const rawPhone = normalizePhone(payload.patientPhone);
      const isPriority = Boolean(payload.isPriority);
      const priorityLabel = String(payload.priorityLabel || (isPriority ? "Emergency" : "")).trim().slice(0, 40);
      const doctorId = String(payload.doctorId || db.doctors?.[0]?.id || "ananya-rao").trim();
      const date = String(payload.date || todayInIst()).trim();
      const slot = String(payload.slot || (isPriority ? "IMMEDIATE" : "Walk-in")).trim().slice(0, 24);
      const problem = String(payload.problem || (isPriority ? `${priorityLabel} Walk-in` : "Walk-in OPD Consultation")).trim().slice(0, 300);

      if (patientName.length < 2 || patientName.length > 100) {
        sendJson(res, 400, { error: "Enter walk-in patient name (2-100 characters)." });
        return true;
      }
      if (!isPriority && !/^\d{10}$/.test(rawPhone)) {
        sendJson(res, 400, { error: "Enter a valid 10-digit mobile number." });
        return true;
      }
      if (rawPhone && !/^\d{10}$/.test(rawPhone)) {
        sendJson(res, 400, { error: "Enter a valid 10-digit mobile number." });
        return true;
      }
      if (!isValidBookingDate(date)) {
        sendJson(res, 400, { error: "Choose today or a valid upcoming date (YYYY-MM-DD)." });
        return true;
      }
      const doctor = db.doctors.find((d) => d.id === doctorId);
      if (!doctor) {
        sendJson(res, 404, { error: "Doctor not found." });
        return true;
      }

      const tokenNo = allocateNextToken(db, doctorId, date);
      const bookingId = generateUniqueId(db, isPriority ? "CW-EMG" : "CW-WLK");
      const newAppointment = {
        id: bookingId,
        bookingId,
        tokenNo,
        patientName,
        patientEmail: "",
        patientPhone: rawPhone || "0000000000",
        patientId: bookingId,
        doctorId,
        doctorName: formatDoctorDisplayName(doctor.name),
        specialty: doctor.specialty,
        date,
        slot,
        age: Number.isInteger(Number(payload.age)) && Number(payload.age) >= 1 && Number(payload.age) <= 120 ? Number(payload.age) : null,
        gender: ALLOWED_GENDERS.has(String(payload.gender || "")) ? String(payload.gender) : "Not specified",
        problem,
        visitType: isPriority ? (priorityLabel || "Emergency") : "Walk-in",
        isPriority,
        priorityLabel: isPriority ? priorityLabel.toUpperCase() : "",
        status: "checked-in",
        checkedInAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
        paymentMode: String(payload.paymentMode || "Pay at Clinic").slice(0, 40),
        paymentStatus: "unpaid",
        paymentAmount: doctor.fees,
        createdAt: new Date().toISOString()
      };
      if (isPriority) db.appointments.unshift(newAppointment);
      else db.appointments.unshift(newAppointment);
      saveDb();
      sendJson(res, 201, { success: true, appointment: newAppointment });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname.startsWith("/api/appointments/") && pathname.endsWith("/status") && req.method === "POST") {
    const claims = requireAuth(req, res, ["admin", "receptionist", "doctor"]);
    if (!claims) return true;
    try {
      const aptId = pathname.split("/")[3];
      const payload = await parseJsonBody(req);
      const apt = db.appointments.find((a) => a.id === aptId);
      if (!apt) {
        sendJson(res, 404, { error: "Appointment not found." });
        return true;
      }
      if (claims.role === "doctor" && apt.doctorId !== claims.doctorId) {
        sendJson(res, 403, { error: "Doctors can update only their own appointments." });
        return true;
      }
      if (payload.status !== undefined) {
        const nextStatus = String(payload.status || "").trim().toLowerCase();
        if (!ALLOWED_STATUS_UPDATES.has(nextStatus)) {
          sendJson(res, 400, { error: "Unsupported appointment status." });
          return true;
        }
        apt.status = nextStatus;
        if (nextStatus === "checked-in" && !apt.checkedInAt) {
          apt.checkedInAt = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
        }
        if (nextStatus === "done") {
          apt.completedAt = new Date().toISOString();
        }
      }
      if (payload.vitals && typeof payload.vitals === "object") {
        apt.vitals = {
          bp: String(payload.vitals.bp ?? apt.vitals?.bp ?? "").trim().slice(0, 24),
          pulse: String(payload.vitals.pulse ?? apt.vitals?.pulse ?? "").trim().slice(0, 24),
          temp: String(payload.vitals.temp ?? apt.vitals?.temp ?? "").trim().slice(0, 24),
          spo2: String(payload.vitals.spo2 ?? apt.vitals?.spo2 ?? "").trim().slice(0, 24)
        };
      }
      saveDb();
      sendJson(res, 200, { success: true, appointment: apt });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/appointments/book" && req.method === "POST") {
    try {
      const payload = await parseJsonBody(req);
      const claims = requireAuth(req, res, ["patient"]);
      if (!claims) return true;

      const doctorId = String(payload.doctorId || "").trim();
      const date = String(payload.date || "").trim();
      const slot = String(payload.slot || "").trim();
      const patientName = String(payload.patientName || "").trim();
      const normalizedEmail = String(payload.patientEmail || "").trim().toLowerCase();
      const cleanPhone = normalizePhone(payload.patientPhone);
      const parsedAge = Number(payload.age);
      const problem = String(payload.problem || "").trim();
      const gender = ALLOWED_GENDERS.has(String(payload.gender || "")) ? String(payload.gender) : "Not specified";
      const visitType = ALLOWED_VISIT_TYPES.has(String(payload.visitType || "")) ? String(payload.visitType) : "In-clinic";

      if (!doctorId || !date || !slot || patientName.length < 2 || patientName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        sendJson(res, 400, { error: "Valid doctor, date, slot, patient name (2-100 chars), and email are required." });
        return true;
      }
      if (!/^\d{10}$/.test(cleanPhone)) {
        sendJson(res, 400, { error: "Enter a valid 10-digit mobile number." });
        return true;
      }
      if (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
        sendJson(res, 400, { error: "Enter a valid age between 1 and 120." });
        return true;
      }
      if (problem.length < 3 || problem.length > 300) {
        sendJson(res, 400, { error: "Enter a brief reason for your visit (3-300 characters)." });
        return true;
      }
      if (!isValidBookingDate(date)) {
        sendJson(res, 400, { error: "Choose today or an upcoming date within 90 days (YYYY-MM-DD)." });
        return true;
      }
      if (String(claims.email || "").toLowerCase() !== normalizedEmail) {
        sendJson(res, 403, { error: "Verify the same email address used for this appointment." });
        return true;
      }
      if (payload.whatsappConsent !== true) {
        sendJson(res, 400, { error: "Please consent to receive booking and clinic updates on WhatsApp." });
        return true;
      }
      const normalizedAbha = String(payload.abhaId || "").replace(/\s/g, "");
      if (normalizedAbha && !/^\d{14}$/.test(normalizedAbha)) {
        sendJson(res, 400, { error: "ABHA ID must contain 14 digits." });
        return true;
      }

      const doctor = db.doctors.find((d) => d.id === doctorId);
      if (!doctor) {
        sendJson(res, 404, { error: "Doctor not found." });
        return true;
      }
      if (doctor.isOnLeave) {
        sendJson(res, 409, { error: `${formatDoctorDisplayName(doctor.name)} is on leave. Please choose a different date or doctor.` });
        return true;
      }

      const doctorSlots = getDoctorSlotsForDate(doctor, date);
      if (!doctorSlots.length) {
        sendJson(res, 409, { error: `${formatDoctorDisplayName(doctor.name)} does not hold OPD on that day.` });
        return true;
      }
      if (!doctorSlots.includes(slot)) {
        sendJson(res, 400, { error: "Selected time slot is outside the doctor's OPD schedule." });
        return true;
      }

      if (findSlotConflict(db, doctorId, date, slot)) {
        sendJson(res, 409, { error: "This time slot has just been booked by another patient. Please choose a different slot." });
        return true;
      }

      const patient = db.patients.find((p) => String(p.email || "").toLowerCase() === normalizedEmail);
      if (!patient) {
        sendJson(res, 401, { error: "Sign in again with your account before booking." });
        return true;
      }
      if (!patient.phone) patient.phone = cleanPhone;
      const patientId = patient.id;

      const tokenNo = allocateNextToken(db, doctorId, date);
      const bookingId = generateUniqueId(db);
      const videoRoomUrl = visitType === "Video Consult"
        ? `https://${process.env.JITSI_DOMAIN || "meet.jit.si"}/${encodeURIComponent(`aroclin-${bookingId}-${crypto.randomBytes(12).toString("hex")}`)}`
        : "";

      const newAppointment = {
        id: bookingId,
        tokenNo,
        patientName,
        patientEmail: normalizedEmail,
        patientPhone: cleanPhone,
        patientId,
        doctorId,
        doctorName: formatDoctorDisplayName(doctor.name),
        specialty: doctor.specialty,
        date,
        slot,
        age: parsedAge,
        gender,
        problem,
        visitType,
        videoRoomUrl,
        abhaId: normalizedAbha,
        whatsappConsentAt: new Date().toISOString(),
        status: "confirmed",
        paymentMode: String(payload.paymentMode || "Pay at Clinic").slice(0, 40),
        paymentStatus: "unpaid",
        paymentAmount: doctor.fees,
        createdAt: new Date().toISOString()
      };

      db.appointments.unshift(newAppointment);
      saveDb();

      db.scheduledMessages = db.scheduledMessages || [];
      const bookingMessage = videoRoomUrl
        ? `aroclin: your video consultation is confirmed for ${date} at ${slot}. Join securely using this link: ${videoRoomUrl}`
        : `aroclin: your appointment with ${formatDoctorDisplayName(doctor.name)} is confirmed for ${date} at ${slot}. Your token number is ${tokenNo}.`;
      db.scheduledMessages.unshift({
        id: `msg-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        phone: cleanPhone,
        patient: patientName,
        kind: videoRoomUrl ? "Video Consultation Link" : "Appointment Confirmation",
        appointmentId: bookingId,
        text: bookingMessage,
        dueAt: new Date().toISOString(),
        status: "Scheduled",
        attempts: 0,
        createdAt: new Date().toISOString()
      });
      saveDb();

      sendJson(res, 201, {
        success: true,
        appointment: newAppointment,
        whatsappQueued: Boolean(payload.whatsappConsent)
      });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname.startsWith("/api/appointments/") && pathname.endsWith("/cancel") && req.method === "POST") {
    const claims = requireAuth(req, res, ["patient", "admin", "receptionist"]);
    if (!claims) return true;
    const aptId = pathname.split("/")[3];
    const apt = db.appointments.find((a) => a.id === aptId);
    if (!apt) {
      sendJson(res, 404, { error: "Appointment not found." });
      return true;
    }
    if (claims.role === "patient" && String(apt.patientEmail || "").toLowerCase() !== String(claims.email || "").toLowerCase()) {
      sendJson(res, 403, { error: "You can only cancel your own appointment." });
      return true;
    }

    apt.status = "cancelled";
    saveDb();
    sendJson(res, 200, {
      success: true,
      id: aptId,
      status: "cancelled",
      message: `Appointment ${aptId} cancel kar diya gaya hai. Slot turant free ho chuka hai.`
    });
    return true;
  }

  if (pathname.startsWith("/api/appointments/") && pathname.endsWith("/reschedule") && req.method === "POST") {
    const claims = requireAuth(req, res, ["patient", "admin", "receptionist"]);
    if (!claims) return true;
    try {
      const aptId = pathname.split("/")[3];
      const body = await parseJsonBody(req);
      const newDate = String(body.newDate || "").trim();
      const newSlot = String(body.newSlot || "").trim();
      if (!newDate || !newSlot) {
        sendJson(res, 400, { error: "Both newDate and newSlot are required to reschedule." });
        return true;
      }
      const apt = db.appointments.find((a) => a.id === aptId);
      if (!apt) {
        sendJson(res, 404, { error: "Appointment not found." });
        return true;
      }
      if (claims.role === "patient" && String(apt.patientEmail || "").toLowerCase() !== String(claims.email || "").toLowerCase()) {
        sendJson(res, 403, { error: "You can only reschedule your own appointment." });
        return true;
      }
      if (!isValidBookingDate(newDate)) {
        sendJson(res, 400, { error: "Choose today or an upcoming date within 90 days (YYYY-MM-DD)." });
        return true;
      }

      const doctor = db.doctors.find((d) => d.id === apt.doctorId);
      if (!doctor) {
        sendJson(res, 404, { error: "Doctor not found." });
        return true;
      }
      if (doctor.isOnLeave) {
        sendJson(res, 409, { error: `${formatDoctorDisplayName(doctor.name)} is currently on leave.` });
        return true;
      }
      const allowedSlots = getDoctorSlotsForDate(doctor, newDate);
      if (!allowedSlots.includes(newSlot)) {
        sendJson(res, 400, { error: "Requested slot is outside the doctor's OPD schedule." });
        return true;
      }

      if (findSlotConflict(db, apt.doctorId, newDate, newSlot, aptId)) {
        sendJson(res, 409, { error: "The requested slot is no longer available. Please choose a different time." });
        return true;
      }

      if (apt.date !== newDate || apt.status === "cancelled") {
        apt.tokenNo = allocateNextToken(db, apt.doctorId, newDate, aptId);
      }
      apt.date = newDate;
      apt.slot = newSlot;
      apt.status = "confirmed";
      saveDb();
      sendJson(res, 200, {
        success: true,
        appointment: apt,
        message: `Appointment successfully rescheduled to ${newDate} at ${newSlot}.`
      });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = { handleAppointmentRoutes };
