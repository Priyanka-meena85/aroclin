"use strict";

function escapePdfText(value) {
  return String(value ?? "")
    .replace(/[₹]/g, "Rs ")
    .replace(/[^\x20-\x7E]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function createPrescriptionPdf(rx, clinic) {
  const doctor = (clinic.doctors || []).find((item) => item.id === rx.doctorId);
  const medicines = Array.isArray(rx.medicines)
    ? rx.medicines.map((item) => [item.name, item.dosage, item.freq, item.duration].filter(Boolean).join(" — ")).join("\n")
    : String(rx.medicines || "");
  const labs = Array.isArray(rx.labTests) ? rx.labTests.join(", ") : String(rx.labTests || "None");
  const rawLines = [
    "AROCLIN MULTI-SPECIALITY CLINIC",
    "214 MG Road, Camp, Pune 411001 | Phone: +91 20 2634 8800",
    "",
    `PRESCRIPTION | ${rx.date || new Date().toISOString().slice(0, 10)}`,
    `Patient: ${rx.patientName || "Patient"} (${rx.patientId || ""})`,
    `Doctor: ${rx.doctorName || (doctor && doctor.name) || "aroclin Physician"}`,
    `Qualification: ${(doctor && doctor.qualifications) || "MBBS, MD"}`,
    "",
    `Diagnosis: ${rx.diagnosis || "General Consultation"}`,
    `Vitals: ${Object.entries(rx.vitals || {}).map(([key, value]) => `${key.toUpperCase()}: ${value}`).join(" | ") || "Not recorded"}`,
    "",
    "MEDICINES AND INSTRUCTIONS:",
    medicines || "No medicines recorded.",
    "",
    `Lab tests: ${labs}`,
    `Advice: ${rx.notes || "None"}`,
    `Follow-up: ${rx.followupDate || "As advised by your doctor"}`,
    "",
    `Digital prescription issued by ${rx.doctorName || (doctor && doctor.name) || "aroclin Physician"}.`,
    `Registration number: ${(doctor && doctor.regNo) || "See clinic records"}`
  ];
  const lines = [];
  rawLines.forEach((raw) => {
    const text = String(raw);
    if (!text) {
      lines.push("");
      return;
    }
    for (let i = 0; i < text.length; i += 88) lines.push(text.slice(i, i + 88));
  });
  const pageLines = [];
  for (let index = 0; index < lines.length; index += 48) pageLines.push(lines.slice(index, index + 48));

  const objects = [];
  const pageIds = pageLines.map((_, index) => 4 + index * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pageLines.forEach((page, index) => {
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    let stream = "BT\n/F1 10 Tf\n50 790 Td\n14 TL\n";
    page.forEach((line, lineIndex) => {
      if (lineIndex) stream += "T*\n";
      stream += `(${escapePdfText(line)}) Tj\n`;
    });
    stream += "ET\n";
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}endstream`;
  });

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(pdf, "ascii");
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "ascii");
}

module.exports = {
  escapePdfText,
  createPrescriptionPdf
};
