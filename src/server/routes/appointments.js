"use strict";

const crypto = require("crypto");
const { generateUniqueId, saveDb } = require("../db");
const { parseJsonBody, requireAuth, sendJson } = require("../http");

async function handleAppointmentRoutes(ctx) {
  const { req, res, pathname, db } = ctx;

  if (pathname === "/api/appointments/book" && req.method === "POST") {
    try {
      const payload = await parseJsonBody(req);
      const claims = requireAuth(req, res, ["patient"]);
      if (!claims) return true;
      const { doctorId, date, slot, patientName, patientEmail, patientPhone, age, gender, problem, paymentMode, visitType, whatsappConsent, abhaId } = payload;
      const normalizedEmail = String(patientEmail || "").trim().toLowerCase();

      if (!doctorId || !date || !slot || !patientName || !patientPhone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        sendJson(res, 400, { error: "Doctor, date, slot, name, email, and contact phone are required." });
        return true;
      }
      if (String(claims.email || "").toLowerCase() !== normalizedEmail) {
        sendJson(res, 403, { error: "Verify the same email address used for this appointment." });
        return true;
      }
      if (whatsappConsent !== true) {
        sendJson(res, 400, { error: "Please consent to receive booking and clinic updates on WhatsApp." });
        return true;
      }
      const normalizedAbha = String(abhaId || "").replace(/\s/g, "");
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
        sendJson(res, 409, { error: `Dr. ${doctor.name} is on leave today. Please choose a different date or doctor.` });
        return true;
      }

      const existing = db.appointments.find(
        (a) => a.doctorId === doctorId && a.date === date && a.slot === slot && a.status !== "cancelled"
      );
      if (existing) {
        sendJson(res, 409, { error: "This time slot has just been booked by another patient. Please choose a different slot." });
        return true;
      }

      const patient = db.patients.find((p) => String(p.email || "").toLowerCase() === normalizedEmail);
      if (!patient) {
        sendJson(res, 401, { error: "Sign in again with your verified email before booking." });
        return true;
      }
      if (!patient.phone) patient.phone = String(patientPhone).replace(/\D/g, "");
      const patientId = patient.id;

      const daysAppointments = db.appointments.filter((a) => a.doctorId === doctorId && a.date === date);
      const tokenNo = daysAppointments.length + 1;
      const bookingId = generateUniqueId(db);
      const videoRoomUrl = visitType === "Video Consult"
        ? `https://${process.env.JITSI_DOMAIN || "meet.jit.si"}/${encodeURIComponent(`aroclin-${bookingId}-${crypto.randomBytes(12).toString("hex")}`)}`
        : "";

      const newAppointment = {
        id: bookingId,
        tokenNo,
        patientName,
        patientEmail: normalizedEmail,
        patientPhone,
        patientId,
        doctorId,
        doctorName: doctor.name,
        specialty: doctor.specialty,
        date,
        slot,
        age: age || 30,
        gender: gender || "Not specified",
        problem: problem || "Routine Consultation",
        visitType: visitType || "In-clinic",
        videoRoomUrl,
        abhaId: normalizedAbha,
        whatsappConsentAt: new Date().toISOString(),
        status: "confirmed",
        paymentMode: String(paymentMode || "Pay at Clinic").slice(0, 40),
        paymentStatus: "unpaid",
        paymentAmount: doctor.fees,
        createdAt: new Date().toISOString()
      };

      db.appointments.unshift(newAppointment);
      saveDb();

      db.scheduledMessages = db.scheduledMessages || [];
      const bookingMessage = videoRoomUrl
        ? `aroclin: your video consultation is confirmed for ${date} at ${slot}. Join securely using this link: ${videoRoomUrl}`
        : `aroclin: your appointment with ${doctor.name} is confirmed for ${date} at ${slot}. Your token number is ${tokenNo}.`;
      db.scheduledMessages.unshift({
        id: `msg-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        phone: String(patientPhone).replace(/\D/g, ""),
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
        whatsappQueued: Boolean(whatsappConsent)
      });
    } catch (e) {
      sendJson(res, 400, { error: e.message });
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
      const { newDate, newSlot } = await parseJsonBody(req);
      const apt = db.appointments.find((a) => a.id === aptId);
      if (!apt) {
        sendJson(res, 404, { error: "Appointment not found." });
        return true;
      }
      if (claims.role === "patient" && String(apt.patientEmail || "").toLowerCase() !== String(claims.email || "").toLowerCase()) {
        sendJson(res, 403, { error: "You can only reschedule your own appointment." });
        return true;
      }

      const clash = db.appointments.find(
        (a) => a.id !== aptId && a.doctorId === apt.doctorId && a.date === newDate && a.slot === newSlot && a.status !== "cancelled"
      );
      if (clash) {
        sendJson(res, 409, { error: "The requested slot is no longer available. Please choose a different time." });
        return true;
      }

      apt.date = newDate;
      apt.slot = newSlot;
      saveDb();
      sendJson(res, 200, {
        success: true,
        appointment: apt,
        message: `Appointment successfully rescheduled to ${newDate} at ${newSlot}.`
      });
    } catch (e) {
      sendJson(res, 400, { error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = { handleAppointmentRoutes };
