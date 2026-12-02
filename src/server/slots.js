"use strict";

const ALL_STANDARD_SLOTS = [
  "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00", "13:30",
  "16:00", "16:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30"
];

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function todayInIst() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function nowMinutesInIst() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return h * 60 + m;
}

function isValidBookingDate(dateStr, { maxDaysAhead = 90 } = {}) {
  const value = String(dateStr || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) return false;
  const today = todayInIst();
  if (value < today) return false;
  const maxDt = new Date(`${today}T00:00:00Z`);
  maxDt.setUTCDate(maxDt.getUTCDate() + maxDaysAhead);
  return value <= maxDt.toISOString().slice(0, 10);
}

function slotToMinutes(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return -1;
  return h * 60 + m;
}

function parseClockToMinutes(label) {
  const m = String(label || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return -1;
  let hour = Number(m[1]);
  const min = Number(m[2]);
  const mer = m[3].toUpperCase();
  if (mer === "PM" && hour < 12) hour += 12;
  if (mer === "AM" && hour === 12) hour = 0;
  return hour * 60 + min;
}

function parseDoctorDays(timingText) {
  const lower = String(timingText || "").toLowerCase();
  const rangeMatch = lower.match(/(mon|tue|wed|thu|fri|sat|sun)\s*-\s*(mon|tue|wed|thu|fri|sat|sun)/);
  if (rangeMatch) {
    const startIdx = DAY_NAMES.indexOf(rangeMatch[1]);
    const endIdx = DAY_NAMES.indexOf(rangeMatch[2]);
    if (startIdx >= 0 && endIdx >= startIdx) {
      const allowed = new Set();
      for (let i = startIdx; i <= endIdx; i += 1) allowed.add(i);
      return allowed;
    }
  }
  return new Set([1, 2, 3, 4, 5, 6]);
}

function getDoctorSlotsForDate(doctor, dateStr) {
  if (!doctor || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ""))) return [];
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = dt.getUTCDay();
  const allowedDays = parseDoctorDays(doctor.timing);
  if (!allowedDays.has(dayOfWeek)) return [];

  const timeMatch = String(doctor.timing || "").match(/(\d{1,2}:\d{2}\s*[AP]M)\s*-\s*(\d{1,2}:\d{2}\s*[AP]M)/i);
  if (!timeMatch) {
    return ALL_STANDARD_SLOTS.filter((s) => slotToMinutes(s) <= 18 * 60 + 30);
  }
  const startMins = parseClockToMinutes(timeMatch[1]);
  const endMins = parseClockToMinutes(timeMatch[2]);
  if (startMins < 0 || endMins <= startMins) {
    return ALL_STANDARD_SLOTS.filter((s) => slotToMinutes(s) <= 18 * 60 + 30);
  }
  return ALL_STANDARD_SLOTS.filter((slot) => {
    const mins = slotToMinutes(slot);
    return mins >= startMins && mins < endMins;
  });
}

function findSlotConflict(db, doctorId, date, slot, excludeAppointmentId = "") {
  return (db.appointments || []).find(
    (a) => a.id !== excludeAppointmentId && a.doctorId === doctorId && a.date === date && a.slot === slot && a.status !== "cancelled"
  ) || null;
}

function allocateNextToken(db, doctorId, date, excludeAppointmentId = "") {
  const maxToken = (db.appointments || [])
    .filter((a) => a.id !== excludeAppointmentId && a.doctorId === doctorId && a.date === date)
    .reduce((max, a) => Math.max(max, Number(a.tokenNo) || 0), 0);
  return maxToken + 1;
}

function formatDoctorDisplayName(name) {
  const clean = String(name || "").trim();
  if (!clean) return "Doctor";
  return /^dr\.?\s/i.test(clean) ? clean : `Dr. ${clean}`;
}

function normalizePhone(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

module.exports = {
  ALL_STANDARD_SLOTS,
  todayInIst,
  nowMinutesInIst,
  isValidBookingDate,
  slotToMinutes,
  getDoctorSlotsForDate,
  findSlotConflict,
  allocateNextToken,
  formatDoctorDisplayName,
  normalizePhone
};
