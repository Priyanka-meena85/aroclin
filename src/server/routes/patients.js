"use strict";

const crypto = require("crypto");
const { generateUniqueId, getOwnedPatientIds, sanitizePatient, saveDb } = require("../db");
const { parseJsonBody, requireAuth, sendJson } = require("../http");
const { safeSecretEqual } = require("../security");

async function handlePatientRoutes(ctx) {
  const { req, res, pathname, db } = ctx;

  if (pathname.startsWith("/api/patient/") && pathname.endsWith("/portal") && req.method === "GET") {
    const claims = requireAuth(req, res, ["patient", "doctor", "admin"]);
    if (!claims) return true;
    const identifier = decodeURIComponent(pathname.split("/")[3] || "");
    const isPatient = claims.role === "patient";
    if (isPatient && identifier.toLowerCase() !== String(claims.email || "").toLowerCase()) {
      sendJson(res, 403, { error: "Forbidden: You can only view your own patient record." });
      return true;
    }
    const patient = isPatient
      ? db.patients.find((item) => item.id === claims.patientId && String(item.email || "").toLowerCase() === String(claims.email || "").toLowerCase())
      : db.patients.find((item) => item.phone === identifier);
    if (!patient) {
      sendJson(res, 404, { error: "Patient record not found." });
      return true;
    }
    if (claims.role === "doctor" && !db.appointments.some((appointment) => appointment.doctorId === claims.doctorId && appointment.patientPhone === identifier)) {
      sendJson(res, 403, { error: "This patient is not assigned to your care." });
      return true;
    }

    const patientApts = isPatient
      ? db.appointments.filter((appointment) => appointment.patientEmail === claims.email)
      : db.appointments.filter((appointment) => appointment.patientPhone === identifier);
    const ownedPatientIds = new Set([
      patient.id,
      ...(patient.familyMembers || []).flatMap((member) => [member.id, member.patientId])
    ]);
    const patientRx = db.prescriptions.filter((r) => ownedPatientIds.has(r.patientId));
    const patientReports = db.reports
      .filter((rep) => ownedPatientIds.has(rep.patientId))
      .map(({ filePath, fileDataBase64, ...safe }) => safe);

    sendJson(res, 200, {
      patient: sanitizePatient(patient),
      appointments: patientApts,
      prescriptions: patientRx,
      reports: patientReports,
      familyMembers: patient.familyMembers || []
    });
    return true;
  }

  if (pathname.startsWith("/api/patient/") && pathname.endsWith("/family") && req.method === "POST") {
    try {
      const claims = requireAuth(req, res, ["patient"]);
      if (!claims) return true;
      const patientId = claims.patientId;
      const { name, relation, age } = await parseJsonBody(req);
      const patient = db.patients.find((p) => p.id === patientId && String(p.email || "").toLowerCase() === String(claims.email || "").toLowerCase());
      if (!patient) {
        sendJson(res, 404, { error: "Patient not found." });
        return true;
      }
      if ((patient.familyMembers || []).length >= 4) {
        sendJson(res, 400, { error: "A maximum of 4 family members are allowed per account." });
        return true;
      }

      const memberName = String(name || "").trim().slice(0, 60);
      if (memberName.length < 2) {
        sendJson(res, 400, { error: "Family member name is required." });
        return true;
      }
      const newMember = {
        id: `fam-${crypto.randomBytes(6).toString("hex")}`,
        patientId: generateUniqueId(db),
        name: memberName,
        relation: String(relation || "").trim().slice(0, 30),
        age: Number(age) || 30,
        phone: patient.phone || ""
      };

      patient.familyMembers = patient.familyMembers || [];
      patient.familyMembers.push(newMember);
      saveDb();

      sendJson(res, 201, {
        success: true,
        familyMember: newMember,
        allMembers: patient.familyMembers
      });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/pharmacy/order" && req.method === "POST") {
    try {
      const claims = requireAuth(req, res, ["patient"]);
      if (!claims) return true;
      const { patientId, rxId } = await parseJsonBody(req);
      if (!patientId || !rxId) {
        sendJson(res, 400, { error: "patientId and rxId required." });
        return true;
      }
      const ownedIds = getOwnedPatientIds(db, claims);
      const account = db.patients.find((p) => p.id === claims.patientId && String(p.email || "").toLowerCase() === String(claims.email || "").toLowerCase());
      if (!account) {
        sendJson(res, 404, { error: "Patient not found." });
        return true;
      }
      if (!ownedIds.has(patientId)) {
        sendJson(res, 403, { error: "You can only order medicines for yourself or your family members." });
        return true;
      }
      const owner = account.id === patientId
        ? account
        : (account.familyMembers || []).find((member) => member.patientId === patientId || member.id === patientId);
      const rx = (db.prescriptions || []).find((item) => item.id === rxId && item.patientId === patientId);
      if (!rx) {
        sendJson(res, 404, { error: "Prescription not found for this patient." });
        return true;
      }
      const doctor = (db.doctors || []).find((d) => d.id === rx.doctorId);
      db.pharmacyOrders = db.pharmacyOrders || [];
      const order = {
        id: `PH-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
        patientId,
        patientName: owner?.name || "Patient",
        rxId,
        doctor: doctor?.name || "aroclin Physician",
        status: "Preparing at In-House Pharmacy",
        createdAt: new Date().toISOString()
      };
      db.pharmacyOrders.unshift(order);
      saveDb();
      sendJson(res, 201, { success: true, order });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/payments/verify-upi" && req.method === "POST") {
    try {
      const claims = requireAuth(req, res, ["patient"]);
      if (!claims) return true;
      const { bookingId, razorpay_order_id, razorpay_payment_id, razorpay_signature } = await parseJsonBody(req);
      if (!process.env.RAZORPAY_KEY_SECRET) {
        sendJson(res, 503, { error: "Online payment is not configured. Please pay at the clinic." });
        return true;
      }
      if (![bookingId, razorpay_order_id, razorpay_payment_id, razorpay_signature].every((v) => typeof v === "string" && v)) {
        sendJson(res, 400, { error: "bookingId, razorpay_order_id, razorpay_payment_id and razorpay_signature are required." });
        return true;
      }
      const apt = db.appointments.find((a) => a.id === bookingId);
      if (!apt || String(apt.patientEmail || "").toLowerCase() !== String(claims.email || "").toLowerCase()) {
        sendJson(res, 404, { error: "Appointment not found." });
        return true;
      }
      const expectedSig = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest("hex");
      if (!safeSecretEqual(expectedSig, razorpay_signature)) {
        sendJson(res, 400, { error: "Invalid Razorpay payment signature." });
        return true;
      }
      apt.paymentStatus = "paid";
      apt.paymentRef = razorpay_payment_id;
      apt.paymentOrderId = razorpay_order_id;
      apt.paidAt = new Date().toISOString();
      saveDb();
      sendJson(res, 200, { success: true, bookingId, amount: apt.paymentAmount, upiRef: razorpay_payment_id, status: "paid", verified: true });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = { handlePatientRoutes };
