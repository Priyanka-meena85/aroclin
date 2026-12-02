"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { REPORT_UPLOAD_DIR } = require("../config");
const { getOwnedPatientIds, isPatientAssignedToDoctor, saveDb } = require("../db");
const { parseJsonBody, requireAuth, sendJson } = require("../http");
const { createPrescriptionPdf } = require("../pdf");

async function handleClinicalRoutes(ctx) {
  const { req, res, pathname, db } = ctx;

  if (pathname === "/api/prescriptions/create" && req.method === "POST") {
    const claims = requireAuth(req, res, ["doctor", "admin"]);
    if (!claims) return true;
    try {
      const payload = await parseJsonBody(req);
      const { patientId, patientName, doctorId, diagnosis, vitals, medicines, labTests, notes } = payload;

      const doctor = db.doctors.find((d) => d.id === doctorId);
      if (!doctor) {
        sendJson(res, 404, { error: "Doctor record not found." });
        return true;
      }
      if (claims.role === "doctor" && claims.doctorId !== doctorId) {
        sendJson(res, 403, { error: "Doctors can only create prescriptions under their own account." });
        return true;
      }
      const patientExists = db.patients.some(
        (patient) => patient.id === patientId || (patient.familyMembers || []).some((member) => member.id === patientId || member.patientId === patientId)
      );
      if (!patientExists) {
        sendJson(res, 404, { error: "Patient record not found." });
        return true;
      }
      if (claims.role === "doctor" && !isPatientAssignedToDoctor(db, doctorId, patientId)) {
        sendJson(res, 403, { error: "You can only prescribe for patients assigned to your care." });
        return true;
      }

      const rxId = `rx-${Date.now()}`;
      const newRx = {
        id: rxId,
        patientId,
        patientName,
        doctorId,
        doctorName: doctor.name || "aroclin Physician",
        date: new Date().toISOString().split("T")[0],
        diagnosis: diagnosis || "General Consultation",
        vitals: vitals || { bp: "120/80 mmHg", pulse: "72 bpm" },
        medicines: medicines || [],
        labTests: labTests || [],
        notes: notes || "Review in 3 days if symptoms persist",
        followupDate: String(payload.followupDate || ""),
        pdfUrl: `/api/prescriptions/${rxId}/pdf`
      };

      db.prescriptions.unshift(newRx);
      saveDb();
      sendJson(res, 201, { success: true, prescription: newRx });
    } catch (e) {
      sendJson(res, 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/reports/upload" && req.method === "POST") {
    const claims = requireAuth(req, res, ["doctor", "admin", "receptionist"]);
    if (!claims) return true;
    try {
      const payload = await parseJsonBody(req, 22 * 1024 * 1024);
      const patientId = String(payload.patientId || "");
      const name = String(payload.name || "").trim().slice(0, 120);
      const fileName = path.basename(String(payload.fileName || "report.pdf")).replace(/[^\w.() -]/g, "_").slice(0, 120);
      const fileBase64 = String(payload.fileBase64 || "");
      const bytes = Buffer.from(fileBase64, "base64");
      if (!patientId || !name || !fileBase64 || bytes.length < 5 || bytes.length > 15 * 1024 * 1024) {
        sendJson(res, 400, { error: "Provide a patient, report name, and PDF smaller than 15 MB." });
        return true;
      }
      if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
        sendJson(res, 400, { error: "The uploaded file is not a valid PDF." });
        return true;
      }
      const patient = db.patients.find(
        (item) => item.id === patientId || (item.familyMembers || []).some((member) => member.id === patientId || member.patientId === patientId)
      );
      if (!patient) {
        sendJson(res, 404, { error: "Patient record not found." });
        return true;
      }
      const reportPatient = patient.id === patientId
        ? patient
        : (patient.familyMembers || []).find((member) => member.id === patientId || member.patientId === patientId);
      const reportId = `rep-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
      fs.mkdirSync(REPORT_UPLOAD_DIR, { recursive: true });
      const filePath = path.join(REPORT_UPLOAD_DIR, `${reportId}.pdf`);
      fs.writeFileSync(filePath, bytes, { flag: "wx" });
      const report = {
        id: reportId,
        patientId,
        patientName: reportPatient?.name || patient.name,
        date: new Date().toISOString().split("T")[0],
        type: String(payload.type || "Other").slice(0, 40),
        name,
        notes: String(payload.note || "A new report is available in your Patient Portal.").trim().slice(0, 240),
        fileName,
        filePath,
        pdfUrl: `/api/reports/${reportId}/file`
      };
      db.reports.unshift(report);
      saveDb();
      sendJson(res, 201, { success: true, report: { ...report, filePath: undefined } });
    } catch (e) {
      sendJson(res, 400, { error: e.message });
    }
    return true;
  }

  if (pathname.startsWith("/api/reports/") && pathname.endsWith("/file") && req.method === "GET") {
    const claims = requireAuth(req, res, ["patient", "doctor", "admin"]);
    if (!claims) return true;
    const reportId = pathname.split("/")[3];
    const report = db.reports.find((item) => item.id === reportId);
    if (!report || !report.filePath || !fs.existsSync(report.filePath)) {
      sendJson(res, 404, { error: "Report file not found." });
      return true;
    }
    if (claims.role === "patient" && !getOwnedPatientIds(db, claims).has(report.patientId)) {
      sendJson(res, 403, { error: "You cannot view another patient’s report." });
      return true;
    }
    if (claims.role === "doctor" && !isPatientAssignedToDoctor(db, claims.doctorId, report.patientId)) {
      sendJson(res, 403, { error: "This report is not assigned to your care." });
      return true;
    }
    const safeName = path.basename(report.fileName || "lab-report.pdf").replace(/[\r\n"\\]/g, "_");
    res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${safeName}"`, "X-Content-Type-Options": "nosniff" });
    fs.createReadStream(report.filePath).pipe(res);
    return true;
  }

  if (pathname.startsWith("/api/prescriptions/") && pathname.endsWith("/pdf") && req.method === "GET") {
    const claims = requireAuth(req, res, ["patient", "doctor", "admin"]);
    if (!claims) return true;
    const rxId = pathname.split("/")[3];
    const rx = db.prescriptions.find((item) => item.id === rxId);
    if (!rx) {
      sendJson(res, 404, { error: "Prescription not found." });
      return true;
    }
    if (claims.role === "patient" && !getOwnedPatientIds(db, claims).has(rx.patientId)) {
      sendJson(res, 403, { error: "You cannot view another patient's prescription." });
      return true;
    }
    if (claims.role === "doctor" && rx.doctorId !== claims.doctorId) {
      sendJson(res, 403, { error: "You can only access prescriptions you issued." });
      return true;
    }
    const pdf = createPrescriptionPdf(rx, db);
    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="aroclin-${rx.id}.pdf"`,
      "Content-Length": pdf.length,
      "X-Content-Type-Options": "nosniff"
    });
    res.end(pdf);
    return true;
  }

  if (pathname.startsWith("/api/prescriptions/") && req.method === "GET") {
    const claims = requireAuth(req, res, ["patient", "doctor", "admin"]);
    if (!claims) return true;
    const rxId = pathname.split("/")[3];
    const rx = db.prescriptions.find((r) => r.id === rxId);
    if (!rx) {
      sendJson(res, 404, { error: "Prescription not found." });
      return true;
    }
    if (claims.role === "patient" && !getOwnedPatientIds(db, claims).has(rx.patientId)) {
      sendJson(res, 403, { error: "Forbidden: Cannot view another patient's prescription." });
      return true;
    }
    if (claims.role === "doctor" && rx.doctorId !== claims.doctorId) {
      sendJson(res, 403, { error: "You can only access prescriptions you issued." });
      return true;
    }
    sendJson(res, 200, rx);
    return true;
  }

  return false;
}

module.exports = { handleClinicalRoutes };
