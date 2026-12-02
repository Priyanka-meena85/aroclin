"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { REPORT_UPLOAD_DIR } = require("../config");
const { generateUniqueId, getOwnedPatientIds, isPatientAssignedToDoctor, saveDb } = require("../db");
const { parseJsonBody, requireAuth, sendJson } = require("../http");
const { createPrescriptionPdf } = require("../pdf");

async function handleClinicalRoutes(ctx) {
  const { req, res, pathname, db } = ctx;

  if (pathname === "/api/prescriptions/create" && req.method === "POST") {
    const claims = requireAuth(req, res, ["doctor", "admin"]);
    if (!claims) return true;
    try {
      const payload = await parseJsonBody(req);
      const patientId = String(payload.patientId || "").trim();
      const doctorId = String(payload.doctorId || "").trim();
      const diagnosis = String(payload.diagnosis || "").trim().slice(0, 200);
      const notes = String(payload.notes || "").trim().slice(0, 1000);

      const doctor = db.doctors.find((d) => d.id === doctorId);
      if (!doctor) {
        sendJson(res, 404, { error: "Doctor record not found." });
        return true;
      }
      if (claims.role === "doctor" && claims.doctorId !== doctorId) {
        sendJson(res, 403, { error: "Doctors can only create prescriptions under their own account." });
        return true;
      }

      let resolvedName = "";
      for (const p of db.patients) {
        if (p.id === patientId) { resolvedName = p.name; break; }
        const mem = (p.familyMembers || []).find((m) => m.id === patientId || m.patientId === patientId);
        if (mem) { resolvedName = mem.name; break; }
      }
      if (!resolvedName) {
        sendJson(res, 404, { error: "Patient record not found." });
        return true;
      }
      if (claims.role === "doctor" && !isPatientAssignedToDoctor(db, doctorId, patientId)) {
        sendJson(res, 403, { error: "You can only prescribe for patients assigned to your care." });
        return true;
      }

      if (payload.medicines !== undefined && !Array.isArray(payload.medicines)) {
        sendJson(res, 400, { error: "medicines must be an array." });
        return true;
      }
      if (payload.labTests !== undefined && !Array.isArray(payload.labTests)) {
        sendJson(res, 400, { error: "labTests must be an array." });
        return true;
      }
      const cleanMedicines = (payload.medicines || []).slice(0, 30).map((item) => {
        if (typeof item === "string") return item.trim().slice(0, 180);
        if (item && typeof item === "object") {
          return {
            name: String(item.name || "").trim().slice(0, 120),
            dosage: String(item.dosage || "").trim().slice(0, 80),
            duration: String(item.duration || "").trim().slice(0, 60)
          };
        }
        return "";
      }).filter((item) => (typeof item === "string" ? Boolean(item) : Boolean(item.name)));
      const cleanLabTests = (payload.labTests || []).slice(0, 20).map((t) => String(t || "").trim().slice(0, 120)).filter(Boolean);

      const rawVitals = payload.vitals && typeof payload.vitals === "object" ? payload.vitals : {};
      const cleanVitals = {
        bp: String(rawVitals.bp || "").trim().slice(0, 30),
        pulse: String(rawVitals.pulse || "").trim().slice(0, 30),
        temp: String(rawVitals.temp || "").trim().slice(0, 30),
        spo2: String(rawVitals.spo2 || "").trim().slice(0, 30)
      };

      const rxId = generateUniqueId(db, "RX");
      const newRx = {
        id: rxId,
        patientId,
        patientName: resolvedName,
        doctorId,
        doctorName: doctor.name || "aroclin Physician",
        date: new Date().toISOString().split("T")[0],
        diagnosis: diagnosis || "General Consultation",
        vitals: cleanVitals,
        medicines: cleanMedicines,
        labTests: cleanLabTests,
        notes: notes || "",
        followupDate: String(payload.followupDate || "").trim().slice(0, 20),
        pdfUrl: `/api/prescriptions/${rxId}/pdf`
      };

      db.prescriptions.unshift(newRx);
      saveDb();
      sendJson(res, 201, { success: true, prescription: newRx });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname === "/api/reports/upload" && req.method === "POST") {
    const claims = requireAuth(req, res, ["doctor", "admin", "receptionist"]);
    if (!claims) return true;
    try {
      const maxPdfBytes = process.env.VERCEL ? 3 * 1024 * 1024 : 15 * 1024 * 1024;
      const payload = await parseJsonBody(req, process.env.VERCEL ? 4.5 * 1024 * 1024 : 22 * 1024 * 1024);
      const patientId = String(payload.patientId || "");
      const name = String(payload.name || "").trim().slice(0, 120);
      const fileName = path.basename(String(payload.fileName || "report.pdf")).replace(/[^\w.() -]/g, "_").slice(0, 120);
      const fileBase64 = String(payload.fileBase64 || "");
      const bytes = Buffer.from(fileBase64, "base64");
      if (!patientId || !name || !fileBase64 || bytes.length < 5 || bytes.length > maxPdfBytes) {
        sendJson(res, 400, { error: `Provide a patient, report name, and PDF smaller than ${Math.round(maxPdfBytes / (1024 * 1024))} MB.` });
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
      let filePath = "";
      if (!process.env.VERCEL && bytes.length > 3 * 1024 * 1024) {
        fs.mkdirSync(REPORT_UPLOAD_DIR, { recursive: true });
        filePath = path.join(REPORT_UPLOAD_DIR, `${reportId}.pdf`);
        fs.writeFileSync(filePath, bytes, { flag: "wx" });
      }
      const report = {
        id: reportId,
        patientId,
        patientName: reportPatient?.name || patient.name,
        date: new Date().toISOString().split("T")[0],
        type: String(payload.type || "Other").slice(0, 40),
        name,
        notes: String(payload.note || "A new report is available in your Patient Portal.").trim().slice(0, 240),
        fileName,
        ...(filePath ? { filePath } : { fileDataBase64: bytes.toString("base64") }),
        pdfUrl: `/api/reports/${reportId}/file`
      };
      db.reports.unshift(report);
      saveDb();
      sendJson(res, 201, { success: true, report: { ...report, filePath: undefined, fileDataBase64: undefined } });
    } catch (e) {
      sendJson(res, e.statusCode || 400, { error: e.message });
    }
    return true;
  }

  if (pathname.startsWith("/api/reports/") && pathname.endsWith("/file") && req.method === "GET") {
    const claims = requireAuth(req, res, ["patient", "doctor", "admin"]);
    if (!claims) return true;
    const reportId = pathname.split("/")[3];
    const report = db.reports.find((item) => item.id === reportId);
    const hasInline = Boolean(report && report.fileDataBase64);
    const hasDisk = Boolean(report && report.filePath && fs.existsSync(report.filePath));
    if (!report || (!hasInline && !hasDisk)) {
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
    if (hasInline) {
      res.end(Buffer.from(report.fileDataBase64, "base64"));
    } else {
      fs.createReadStream(report.filePath).pipe(res);
    }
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
