"use strict";

const { saveDb } = require("../db");
const { parseJsonBody, requireAuth, sendJson } = require("../http");
const { formatDoctorDisplayName, getDoctorSlotsForDate, isValidBookingDate, todayInIst } = require("../slots");

async function handleDoctorAndQueueRoutes(ctx) {
  const { req, res, pathname, searchParams, db } = ctx;

  if (pathname === "/api/doctors" && req.method === "GET") {
    sendJson(res, 200, db.doctors);
    return true;
  }

  if (pathname.startsWith("/api/doctors/") && pathname.endsWith("/leave") && req.method === "POST") {
    const claims = requireAuth(req, res, ["doctor", "admin"]);
    if (!claims) return true;
    const docId = pathname.split("/")[3];
    if (claims.role === "doctor" && claims.doctorId !== docId) {
      sendJson(res, 403, { error: "Forbidden: Cannot modify another doctor's leave status." });
      return true;
    }
    const doctor = db.doctors.find((d) => d.id === docId);
    if (!doctor) {
      sendJson(res, 404, { error: "Doctor not found." });
      return true;
    }
    let body = {};
    try {
      if (Number(req.headers["content-length"] || 0) > 0) {
        body = await parseJsonBody(req, 16 * 1024);
      }
    } catch (_) {}
    doctor.isOnLeave = typeof body.isOnLeave === "boolean" ? body.isOnLeave : !doctor.isOnLeave;
    saveDb();
    sendJson(res, 200, {
      success: true,
      doctorId: docId,
      isOnLeave: doctor.isOnLeave,
      message: doctor.isOnLeave
        ? `${formatDoctorDisplayName(doctor.name)} is marked on leave (slots closed).`
        : `${formatDoctorDisplayName(doctor.name)} is now available for OPD.`
    });
    return true;
  }

  if (pathname.startsWith("/api/doctors/") && pathname.endsWith("/slots") && req.method === "GET") {
    const docId = pathname.split("/")[3];
    const date = searchParams.get("date") || todayInIst();
    const doctor = db.doctors.find((d) => d.id === docId);
    if (!doctor) {
      sendJson(res, 404, { error: "Doctor not found." });
      return true;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      sendJson(res, 400, { error: "Date must use YYYY-MM-DD format." });
      return true;
    }

    const scheduleSlots = getDoctorSlotsForDate(doctor, date);
    const isClosedDay = !isValidBookingDate(date) || scheduleSlots.length === 0;
    const booked = new Set(
      db.appointments
        .filter((a) => a.doctorId === docId && a.date === date && a.status !== "cancelled")
        .map((a) => a.slot)
    );

    const slots = scheduleSlots.map((slot) => {
      const isTaken = booked.has(slot);
      const isBlocked = doctor.isOnLeave || isClosedDay;
      return {
        slot,
        isAvailable: !isTaken && !isBlocked,
        status: doctor.isOnLeave ? "doctor_leave" : (isClosedDay ? "closed" : (isTaken ? "full" : "available"))
      };
    });

    sendJson(res, 200, { doctorId: docId, date, isOnLeave: doctor.isOnLeave, isClosedDay, slots });
    return true;
  }

  if (pathname.startsWith("/api/doctor/") && pathname.endsWith("/workspace") && req.method === "GET") {
    const claims = requireAuth(req, res, ["doctor", "admin"]);
    if (!claims) return true;
    const docId = decodeURIComponent(pathname.split("/")[3] || "");
    if (claims.role === "doctor" && claims.doctorId !== docId) {
      sendJson(res, 403, { error: "You can only access your own doctor workspace." });
      return true;
    }
    const doctor = db.doctors.find((d) => d.id === docId);
    if (!doctor) {
      sendJson(res, 404, { error: "Doctor record not found." });
      return true;
    }

    const appointments = db.appointments.filter((a) => a.doctorId === docId);
    const queue = db.queues[docId] || { currentToken: 1, estimatedWaitMins: 15 };
    const confirmedCount = appointments.filter((a) => a.status === "confirmed").length;
    const personalEarnings = confirmedCount * doctor.fees;

    sendJson(res, 200, { doctor, queue, appointments, personalEarnings, confirmedCount });
    return true;
  }

  if (pathname.startsWith("/api/queue/") && pathname.endsWith("/next") && req.method === "POST") {
    const docId = pathname.split("/")[3];
    const claims = requireAuth(req, res, ["doctor", "admin", "receptionist"]);
    if (!claims) return true;
    if (claims.role === "doctor" && claims.doctorId !== docId) {
      sendJson(res, 403, { error: "You can only advance your own queue." });
      return true;
    }
    if (!db.queues[docId]) {
      db.queues[docId] = { currentToken: 1, estimatedWaitMins: 15, isDelayed: false, delayMinutes: 0 };
    }
    db.queues[docId].currentToken += 1;
    saveDb();
    sendJson(res, 200, {
      success: true,
      doctorId: docId,
      currentToken: db.queues[docId].currentToken,
      message: `Token ${db.queues[docId].currentToken} called into Doctor room.`
    });
    return true;
  }

  if (pathname.startsWith("/api/queue/") && pathname.endsWith("/delay") && req.method === "POST") {
    const docId = pathname.split("/")[3];
    const claims = requireAuth(req, res, ["doctor", "admin", "receptionist"]);
    if (!claims) return true;
    if (claims.role === "doctor" && claims.doctorId !== docId) {
      sendJson(res, 403, { error: "You can only update your own queue." });
      return true;
    }
    try {
      const { delayMins } = await parseJsonBody(req);
      if (!db.queues[docId]) {
        db.queues[docId] = { currentToken: 1, estimatedWaitMins: 15, isDelayed: false, delayMinutes: 0 };
      }
      db.queues[docId].isDelayed = true;
      db.queues[docId].delayMinutes = Number(delayMins) || 10;
      saveDb();
      sendJson(res, 200, {
        success: true,
        doctorId: docId,
        alert: `Doctor is running ${db.queues[docId].delayMinutes} minute(s) late. Waiting patients have been notified automatically.`
      });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname.startsWith("/api/queue/") && req.method === "GET") {
    const docId = pathname.split("/")[3];
    const q = db.queues[docId] || { currentToken: 1, estimatedWaitMins: 10, isDelayed: false, delayMinutes: 0 };
    sendJson(res, 200, { doctorId: docId, ...q });
    return true;
  }

  if (pathname === "/api/queue-sync") {
    if (req.method === "GET") {
      sendJson(res, 200, {
        queueState: db.queueSync || { doctorId: "ananya-rao", currentToken: 1, updatedAt: new Date().toISOString() }
      });
      return true;
    }
    if (req.method === "POST") {
      try {
        const claims = requireAuth(req, res, ["admin", "doctor", "receptionist"]);
        if (!claims) return true;
        const payload = await parseJsonBody(req);
        if (claims.role === "doctor" && payload.doctorId !== claims.doctorId) {
          sendJson(res, 403, { error: "Doctors can update only their own queue." });
          return true;
        }
        db.queueSync = {
          doctorId: payload.doctorId || "ananya-rao",
          currentToken: Math.max(1, Number(payload.currentToken) || 1),
          updatedAt: new Date().toISOString()
        };
        saveDb();
        sendJson(res, 200, { success: true, queueState: db.queueSync });
      } catch (e) {
        sendJson(res, e.statusCode || 400, { error: e.message });
      }
      return true;
    }
  }

  return false;
}

module.exports = { handleDoctorAndQueueRoutes };
