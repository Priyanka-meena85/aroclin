"use strict";

const { formatDoctorDisplayName, getDoctorSlotsForDate, slotToMinutes, todayInIst } = require("./slots");

const CLINIC_PACKAGES = [
  { id: "pkg-fever", title: "Fever & Infection Panel", price: 699, mrp: 1200, tests: "CBC, Malaria, Dengue NS1, Urine Routine", turnaround: "Same-day report on WhatsApp" },
  { id: "pkg-diabetes", title: "Diabetes & BP Care Package", price: 999, mrp: 1800, tests: "Fasting & PP Sugar, HbA1c, Lipid Profile, Creatinine + Physician Review", turnaround: "Report in 6 hours + Free Doctor Review" },
  { id: "pkg-fullbody", title: "Full Body Health Checkup", price: 1499, mrp: 2999, tests: "65+ Parameters (CBC, Liver, Kidney, Thyroid, Sugar, Vitamin D & B12)", turnaround: "Morning sample + Digital PDF in Patient Portal" }
];

const BRANCHES = [
  { city: "pune", label: "Camp, Pune (Main)", address: "214, MG Road, Camp, Pune 411001" },
  { city: "bhiwadi", label: "Bhiwadi Branch", address: "Sector 3, Alwar Bypass Road, Bhiwadi 301019" },
  { city: "jaipur", label: "Jaipur Branch", address: "C-Scheme, Ashok Marg, Jaipur 302001" }
];

const EMERGENCY_PHONE = "+91 98765 43210";

const CLINICAL_RULES = [
  {
    id: "emergency",
    priority: 100,
    isEmergency: true,
    keywords: [
      "chest pain", "chest tightness", "chest pressure", "heart attack", "seene mein dard", "chhati mein dard",
      "cant breathe", "can't breathe", "difficulty breathing", "shortness of breath", "saans nahi", "saans phool",
      "dum ghut", "unconscious", "behosh", "fainted", "fainting", "seizure", "fits", "mirgi", "heavy bleeding",
      "zyada khoon", "khoon beh", "accident", "head injury", "stroke", "slurred speech", "one side weak",
      "lakwa", "poison", "overdose", "suicide", "kill myself", "swollen throat", "throat tight", "throat feels tight",
      "lips swollen", "swollen lips", "face swelling", "swelling up", "anaphylaxis",
      "सीने में दर्द", "सांस नहीं", "बेहोश", "दुर्घटना"
    ]
  },
  {
    id: "bite_wound",
    doctorId: "ananya-rao",
    priority: 95,
    keywords: [
      "dog bite", "bitten by", "animal bite", "cat bite", "monkey bite", "snake bite", "rabies", "tetanus",
      "kutte ne kata", "kat liya", "deep cut", "rusty", "stitches", "bleeding cut", "kuute", "कुत्ते ने काटा"
    ]
  },
  {
    id: "burn_care",
    doctorId: "ananya-rao",
    priority: 94,
    keywords: [
      "burn", "burned", "burnt", "scald", "hot water", "boiling water", "oil splash", "jal gaya", "jal gayi",
      "faphole", "blister", "जल गया", "जल गई"
    ]
  },
  {
    id: "pediatrics",
    doctorId: "sameer-khan",
    priority: 90,
    keywords: [
      "child", "baby", "infant", "newborn", "toddler", "kid", "son", "daughter", "pediatric", "paediatric",
      "baccha", "bacche", "bachcha", "bachche", "bachi", "beta", "beti", "munna", "shishu",
      "vaccination", "vaccine", "teeka", "teething", "बच्चा", "बच्चे", "बुखार बच्चे"
    ]
  },
  {
    id: "gynecology",
    doctorId: "neha-kulkarni",
    priority: 85,
    keywords: [
      "period", "periods", "menstrual", "pcod", "pcos", "pregnant", "pregnancy", "antenatal", "gynec", "gynaec",
      "women", "female doctor", "lady doctor", "missed period", "mahavari", "garbh", "spotting", "cramp",
      "uterus", "ovary", "white discharge", "uti", "urine burn", "peshab mein jalan", "पिरियड", "गर्भ"
    ]
  },
  {
    id: "cardiology",
    doctorId: "vikram-shah",
    priority: 80,
    keywords: [
      "blood pressure", "high bp", "low bp", "bp check", "bp medicine", "hypertension", "cardio", "heart",
      "palpitation", "dil ki dhadkan", "dhadkan", "ecg", "echo", "cholesterol", "triglyceride", "lipid",
      "बीपी", "हार्ट", "दिल"
    ]
  },
  {
    id: "dental",
    doctorId: "kabir-jain",
    priority: 75,
    keywords: [
      "tooth", "teeth", "toothache", "dental", "dentist", "cavity", "root canal", "rct", "scaling", "braces",
      "gum", "gums", "wisdom tooth", "daant", "dant", "keeda", "masooda", "masuda", "akal daadh", "दांत", "मसूड़े"
    ]
  },
  {
    id: "dermatology",
    doctorId: "meera-iyer",
    priority: 75,
    keywords: [
      "skin", "allergy", "rash", "rashes", "acne", "pimple", "pimples", "eczema", "fungal", "ringworm",
      "itching", "itchy", "hair fall", "hairfall", "dandruff", "derma", "dermatolog", "hives", "urticaria",
      "khujli", "daane", "daag", "muhase", "chamdi", "twacha", "baal jhad", "दाद", "खुजली", "मुंहासे"
    ]
  },
  {
    id: "ent",
    doctorId: "leela-nair",
    priority: 72,
    keywords: [
      "ear", "earache", "hearing", "sinus", "sinusitis", "tonsil", "tonsils", "sore throat", "throat pain",
      "voice hoarse", "nosebleed", "blocked nose", "ent", "kaan", "naak", "gala", "kharaash", "awaaz",
      "कान", "नाक", "गला"
    ]
  },
  {
    id: "orthopedics",
    doctorId: "arjun-patel",
    priority: 72,
    keywords: [
      "bone", "joint", "knee", "back pain", "lower back", "spine", "neck pain", "shoulder", "ankle", "wrist",
      "fracture", "sprain", "twist", "arthritis", "orthoped", "ortho", "physio", "slipped disc", "sciatica",
      "haddi", "ghutne", "kamar", "gardan", "kandha", "moch", "sujan", "हड्डी", "घुटने", "कमर"
    ]
  },
  {
    id: "stomach",
    doctorId: "ananya-rao",
    priority: 68,
    keywords: [
      "stomach", "abdomen", "belly", "gastric", "acidity", "gas", "bloating", "heartburn", "vomit", "vomiting",
      "nausea", "diarrhea", "diarrhoea", "loose motion", "constipation", "food poisoning", "indigestion",
      "pet dard", "pet kharab", "ulti", "dast", "kabz", "khatti dakar", "पेट दर्द", "एसिडिटी", "उल्टी", "दस्त"
    ]
  },
  {
    id: "neuro_stress",
    doctorId: "ananya-rao",
    priority: 65,
    keywords: [
      "headache", "migraine", "dizzy", "dizziness", "vertigo", "weakness", "fatigue", "tired", "exhausted",
      "stress", "anxiety", "panic", "insomnia", "cant sleep", "can't sleep", "sleepless",
      "sir dard", "sar dard", "chakkar", "kamzori", "thakaan", "neend nahi", "tension", "ghabrahat",
      "सिर दर्द", "चक्कर", "कमजोरी", "तनाव"
    ]
  },
  {
    id: "general_viral",
    doctorId: "ananya-rao",
    priority: 60,
    keywords: [
      "fever", "viral", "dengue", "malaria", "typhoid", "cough", "cold", "flu", "runny nose", "chills",
      "body pain", "body ache", "sugar", "diabetes", "thyroid", "infection", "urine infection",
      "bukhar", "bukhaar", "khansi", "sardi", "zukam", "jukham", "badan dard", "kaanp", "बुखार", "खांसी", "सर्दी"
    ]
  }
];

function stripHtmlForSpeech(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, ". ")
    .replace(/<\/(p|li|div|h\d)>/gi, ". ")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/\s+/g, " ")
    .replace(/(\.\s*){2,}/g, ". ")
    .trim();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function addDaysIso(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function formatHumanDate(dateStr, isHi = false) {
  if (!dateStr) return isHi ? "aaj" : "today";
  const today = todayInIst();
  if (dateStr === today) return isHi ? "aaj" : "today";
  if (dateStr === addDaysIso(today, 1)) return isHi ? "kal" : "tomorrow";
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(dt);
}

function formatSlotHuman(hhmm) {
  const [hStr, mStr] = String(hhmm || "").split(":");
  const h = Number(hStr);
  if (!Number.isInteger(h)) return hhmm;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${mStr || "00"} ${period}`;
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

function detectLanguageStyle(text) {
  const raw = String(text || "");
  if (/[\u0900-\u097F]/.test(raw)) return "hi-script";
  const lower = raw.toLowerCase();
  const hinglishSignals = [
    "mujhe", "mujhko", "mera", "meri", "mere", "humara", "hamara", "aap", "aapka", "kya", "kitna", "kitni",
    "kab", "kahan", "kaise", "kyu", "kyun", "baje", "kal", "aaj", "raat", "subah", "shaam", "dopahar",
    "bukhar", "bukhaar", "dard", "khansi", "sardi", "zukam", "jukham", "pet", "sir", "daant", "bacch", "bachch",
    "beta", "beti", "dawai", "karna", "karwa", "karo", "chahiye", "batao", "bataiye", "dikha", "dikhana",
    "milna", "nahi", "haan", "theek", "thoda", "bahut", "jyada", "zyada", "ghabrahat", "chakkar", "kamzori",
    "khujli", "ulti", "dast", "paisa", "paise", "kharcha", "mahine", "saal", "kripya", "dhanyavaad", "shukriya"
  ];
  const words = lower.split(/[^a-z0-9]+/).filter(Boolean);
  let hits = 0;
  for (const sig of hinglishSignals) {
    if (words.includes(sig) || (sig.length >= 4 && lower.includes(sig))) hits += 1;
  }
  return hits >= 1 ? "hinglish" : "en";
}

function detectTone(text) {
  const q = String(text || "").toLowerCase();
  const isDistressed = /(worried|scared|anxious|afraid|nervous|panic|crying|severe|unbearable|terrible|badly|suffering|help me|ghabra|tension|bahut tez|bahut zyada|sahan nahi|ro rah|dar lag)/.test(q);
  const isFrustrated = /(waiting|so long|late|delay|confused|annoyed|useless|didn't work|kitni der|kab aayega|abhi tak)/.test(q);
  const asksCostSensitivity = /(cheap|budget|affordable|low cost|sasta|free|discount|money|expensive)/.test(q);
  return { isDistressed, isFrustrated, asksCostSensitivity };
}

function detectRelation(text) {
  const q = String(text || "").toLowerCase();
  if (/(my child|child|baby|infant|toddler|newborn|kid|my son|my daughter|baccha|bacche|bacchi|bachcha|bachche|bachi|beta|beti|month old|months old|yr old|year old)/.test(q)) {
    const ageMatch = q.match(/\b(\d{1,2})\s*(?:yr|yrs|year|years|saal|month|months|mahine)\b/);
    if (ageMatch && /month|mahine/.test(ageMatch[0])) return "child";
    if (!ageMatch || Number(ageMatch[1]) <= 15) return "child";
  }
  if (/(mother|mom|mummy|mama|father|dad|papa|parents|grandmother|grandfather|dadi|dada|nani|nana|elderly|senior)/.test(q)) {
    return "elderly_parent";
  }
  if (/(wife|husband|spouse|patni|pati)/.test(q)) return "spouse";
  return "self";
}

function extractPreferredDateAndPeriod(text) {
  const q = String(text || "").toLowerCase();
  const today = todayInIst();
  let date = null;
  let dayLabel = "";
  if (/\b(tomorrow|kal|tmrw)\b/.test(q)) {
    date = addDaysIso(today, 1);
    dayLabel = "tomorrow";
  } else if (/\b(today|aaj|tonight|abhi|right now)\b/.test(q)) {
    date = today;
    dayLabel = "today";
  }
  let period = null;
  if (/\b(morning|subah|am)\b/.test(q)) period = "morning";
  else if (/\b(evening|shaam|afternoon|pm)\b/.test(q)) period = "evening";

  const clockMatch = q.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)\b/i);
  let requestedSlot = null;
  if (clockMatch) {
    let hr = Number(clockMatch[1]);
    const min = clockMatch[2] ? Number(clockMatch[2]) : 0;
    const mer = clockMatch[3].toLowerCase();
    if (mer === "pm" && hr < 12) hr += 12;
    else if (mer === "baje" && hr >= 4 && hr <= 8 && period !== "morning") hr += 12;
    else if (mer === "am" && hr === 12) hr = 0;
    const roundedMin = min >= 30 ? "30" : "00";
    requestedSlot = `${String(hr).padStart(2, "0")}:${roundedMin}`;
  }
  return { date, dayLabel, period, requestedSlot };
}

function findDoctorMention(text, db) {
  const q = String(text || "").toLowerCase();
  const docs = db.doctors || [];
  for (const d of docs) {
    const clean = String(d.name || "").replace(/^Dr\.\s*/i, "").toLowerCase();
    const parts = clean.split(/\s+/).filter((p) => p.length > 2);
    if (parts.some((p) => q.includes(p))) return d;
  }
  return null;
}

function getOpenSlotsForDoctor(db, doctor, preferredDate = null, period = null) {
  if (!doctor || doctor.isOnLeave) return { date: preferredDate || todayInIst(), slots: [], shiftedFromToday: false };
  const today = todayInIst();
  const nowMins = nowMinutesInIst();
  const baseCandidates = preferredDate ? [preferredDate, addDaysIso(preferredDate, 1)] : [today, addDaysIso(today, 1), addDaysIso(today, 2)];

  for (let i = 0; i < baseCandidates.length; i += 1) {
    const dateStr = baseCandidates[i];
    const allSlots = getDoctorSlotsForDate(doctor, dateStr);
    if (!allSlots.length) continue;
    const booked = new Set(
      (db.appointments || [])
        .filter((a) => a.doctorId === doctor.id && a.date === dateStr && a.status !== "cancelled")
        .map((a) => a.slot)
    );
    const available = allSlots.filter((slot) => {
      if (booked.has(slot)) return false;
      if (dateStr === today && slotToMinutes(slot) <= nowMins + 15) return false;
      if (period === "morning" && slotToMinutes(slot) >= 13 * 60) return false;
      if (period === "evening" && slotToMinutes(slot) < 15 * 60) return false;
      return true;
    });
    if (available.length > 0) {
      return { date: dateStr, slots: available, shiftedFromToday: Boolean(preferredDate === today && i > 0) };
    }
  }
  return { date: preferredDate || today, slots: [], shiftedFromToday: false };
}

function matchClinicalRule(text) {
  const q = String(text || "").toLowerCase();
  let best = null;
  let bestScore = 0;

  for (const rule of CLINICAL_RULES) {
    let matches = 0;
    for (const kw of rule.keywords) {
      if (kw.includes(" ") || /[\u0900-\u097F]/.test(kw)) {
        if (q.includes(kw)) matches += 2;
      } else {
        const re = new RegExp(`(?:^|[^a-z0-9])${kw}(?:$|[^a-z0-9])`, "i");
        if (re.test(q) || (kw.length >= 5 && q.includes(kw))) matches += 1;
      }
    }
    if (matches > 0) {
      const total = rule.priority + matches * 3;
      if (total > bestScore) {
        bestScore = total;
        best = rule;
      }
    }
  }
  return best;
}

function findDoctorFromSpecialtyWords(text, db) {
  const q = String(text || "").toLowerCase();
  const docs = db.doctors || [];
  const map = [
    ["general physician", "ananya-rao"],
    ["physician", "ananya-rao"],
    ["pediatric", "sameer-khan"],
    ["paediatric", "sameer-khan"],
    ["dermatolog", "meera-iyer"],
    ["dentist", "kabir-jain"],
    ["orthoped", "arjun-patel"],
    ["cardiolog", "vikram-shah"],
    ["gynecol", "neha-kulkarni"],
    ["gynaecol", "neha-kulkarni"]
  ];
  for (const [term, id] of map) {
    if (q.includes(term)) return docs.find((d) => d.id === id) || null;
  }
  return null;
}

function formatDoctorStatusLine(doc, db, datePref = null, periodPref = null, lang = "en") {
  const displayName = formatDoctorDisplayName(doc.name);
  const isHi = lang === "hinglish" || lang === "hi-script";
  if (doc.isOnLeave) {
    return isHi
      ? `<strong>${escapeHtml(displayName)}</strong> (${escapeHtml(doc.specialty)}) abhi leave par hain, isliye filhaal unke slots band hain.`
      : `<strong>${escapeHtml(displayName)}</strong> (${escapeHtml(doc.specialty)}) is currently on leave, so their slots are temporarily paused.`;
  }
  const open = getOpenSlotsForDoctor(db, doc, datePref, periodPref);
  const slotList = open.slots.slice(0, 3).map(formatSlotHuman);
  const slotPreview = slotList.length > 1
    ? `${slotList.slice(0, -1).join(", ")} ${isHi ? "ya" : "or"} ${slotList[slotList.length - 1]}`
    : (slotList[0] || "");
  const dateWord = formatHumanDate(open.date, isHi);
  const branchNote = doc.location && doc.location.toLowerCase() !== "pune"
    ? ` (${doc.location} branch)`
    : "";
  if (slotPreview) {
    return isHi
      ? `<strong>${escapeHtml(displayName)}</strong> (${escapeHtml(doc.specialty)}, ₹${doc.fees}${escapeHtml(branchNote)}) ke paas ${escapeHtml(dateWord)} <strong>${escapeHtml(slotPreview)}</strong> khali hain.`
      : `<strong>${escapeHtml(displayName)}</strong> (${escapeHtml(doc.specialty)}, ₹${doc.fees}${escapeHtml(branchNote)}) has openings ${escapeHtml(dateWord)} at <strong>${escapeHtml(slotPreview)}</strong>.`;
  }
  return isHi
    ? `<strong>${escapeHtml(displayName)}</strong> (${escapeHtml(doc.specialty)}, ₹${doc.fees}${escapeHtml(branchNote)}) ${escapeHtml(doc.timing)} par available rehte hain.`
    : `<strong>${escapeHtml(displayName)}</strong> (${escapeHtml(doc.specialty)}, ₹${doc.fees}${escapeHtml(branchNote)}) is available ${escapeHtml(doc.timing)}.`;
}

function buildLiveClinicBriefing(db, clientQueueState = null) {
  const today = todayInIst();
  const tomorrow = addDaysIso(today, 1);
  const doctorsBrief = (db.doctors || []).map((d) => {
    const todayOpen = getOpenSlotsForDoctor(db, d, today).slots.slice(0, 4).map(formatSlotHuman);
    const tomorrowOpen = getOpenSlotsForDoctor(db, d, tomorrow).slots.slice(0, 4).map(formatSlotHuman);
    const queue = db.queues?.[d.id] || {};
    return `- ${formatDoctorDisplayName(d.name)} (${d.specialty}, ${d.degree}, Branch: ${d.location}, Fee: ₹${d.fees}, Hours: ${d.timing}, Languages: ${(d.languages || []).join("/")}, Status: ${d.isOnLeave ? "ON LEAVE" : "Available"}, Today open: [${todayOpen.join(", ") || "None"}], Tomorrow (${tomorrow}) open: [${tomorrowOpen.join(", ") || "None"}], Live token: ${queue.currentToken ?? "N/A"})`;
  }).join("\n");

  const pkgBrief = CLINIC_PACKAGES.map((p) => `- ${p.title}: ₹${p.price} (${p.tests}; ${p.turnaround})`).join("\n");
  const queueHint = clientQueueState && clientQueueState.current
    ? `Live queue spotlight: Current Token #${clientQueueState.current}.`
    : "";

  return `TODAY_IST: ${today} | TOMORROW_IST: ${tomorrow}
CLINIC HOURS: Mon–Sat 9:00 AM–1:00 PM & 4:00 PM–8:00 PM | Sunday: Routine OPD closed, 24/7 Emergency On-Call at ${EMERGENCY_PHONE}.
BRANCHES: Camp Pune (Main): 214 MG Road, Camp, Pune 411001 | Bhiwadi: Sector 3, Alwar Bypass Rd | Jaipur: C-Scheme, Ashok Marg.
POLICIES: Pay at Clinic (Free Hold) or ₹100 UPI Advance for priority check-in. Free 7-day follow-up with same doctor. WhatsApp alert sent 15 minutes before token turn. Reports & digital prescriptions downloadable in Patient Portal (/patient).
${queueHint}
DOCTORS:
${doctorsBrief}
PACKAGES:
${pkgBrief}`;
}

function buildGeminiSystemInstruction(db, clientQueueState = null) {
  const briefing = buildLiveClinicBriefing(db, clientQueueState);
  return `You are Neha, aroclin's trained 24/7 front-desk medical receptionist and care coordinator.

HOW TO SPEAK LIKE A REAL PERSON AT THE DESK:
1. Talk in warm, natural, conversational sentences — NEVER output bulleted textbook lists, bold section headers like "Red flags:", or raw YYYY-MM-DD dates (say "today", "tomorrow", "kal", or "Friday"). Keep replies concise (around 35–75 words) like a kind, busy clinic receptionist replying over WhatsApp or at the counter.
2. Empathy comes naturally: Gently reassure worried parents or uncomfortable patients in 1 warm opening phrase before advising who to see. Don't repeat greetings every turn or echo back the user's words.
3. Language matching: Match Hinglish if the user writes Hinglish, polite Hindi Devanagari if they write Hindi, and warm everyday Indian English if they write English.
4. Safety first (CRITICAL):
   - NEVER diagnose diseases or prescribe medicines/dosages (never say "take Crocin 500mg" or "you have dengue").
   - For emergencies (chest pain/pressure, breathing trouble, facial/throat swelling, fainting, seizures, heavy bleeding, animal bites, serious burns, or suicidal thoughts): tell them calmly and clearly to call ${EMERGENCY_PHONE} or go straight to Emergency rather than waiting for an OPD slot.
5. Grounded truth only: Use ONLY the doctors, branches, fees, open slots, and live tokens from LIVE CLINIC DATA below. Note honestly if someone is on leave or sits at Bhiwadi/Jaipur vs Camp Pune.
6. Gentle next step: End naturally — e.g., asking if a specific time works or what name to hold the slot under.

LIVE CLINIC DATA:
${briefing}`;
}

function clinicalEmpathyOpening({ relation, lang, tone, symptomLabel }) {
  const isHi = lang === "hinglish" || lang === "hi-script";
  if (relation === "child") {
    if (tone.isDistressed) {
      return isHi
        ? "Ghabraiye mat—bacche ki tabiyat kharab ho to tension hona bilkul samajh aata hai. Chaliye step by step dekh lete hain."
        : "I completely understand how stressful it is when a child is unwell—take a breath, I’m right here to help you sort this out calmly.";
    }
    return isHi
      ? "Main samajh rahi hoon, bacche ke liye sahi dekhbhal zaroori hai."
      : "I understand—when it comes to a child’s health, getting prompt clarity is really important.";
  }
  if (relation === "elderly_parent") {
    return isHi
      ? `Aapke parents ki sehat ka dhyan rakhna sabse zaroori hai${tone.isDistressed ? ", aap bilkul fikr mat kijiye" : ""}.`
      : `Taking care of a parent’s health is a priority${tone.isDistressed ? ", and I’m glad you reached out right away" : ""}.`;
  }
  if (tone.isDistressed) {
    return isHi
      ? "Aap bilkul ghabraiye mat—main dhyan se samajh rahi hoon aur abhi sahi rasta batati hoon."
      : "Please don’t panic—I’m listening carefully, and let’s figure out the safest next step together.";
  }
  if (tone.isFrustrated) {
    return isHi
      ? "Intezar aur pareshani ke liye dil se maafi chahti hoon—main abhi check karke clear update deti hoon."
      : "I’m truly sorry for the wait and inconvenience—let me check that for you right away so you have a clear answer.";
  }
  if (symptomLabel) {
    if (symptomLabel === "Jalna (Burn injury)" || symptomLabel === "Animal bite ya gehri chot") {
      return "Ghabraiye mat—aisey waqt mein turant sahi pehla kadam lena sabse zaroori hai.";
    }
    if (symptomLabel === "Burn or scald injury" || symptomLabel === "Animal bite or acute wound") {
      return "Please stay calm—taking the right immediate first-aid step right now matters most.";
    }
    return isHi
      ? `${symptomLabel} mein kaafi ajeeb aur uncomfortable lag sakta hai—main aapko sahi doctor se connect kar deti hoon.`
      : `${symptomLabel} can definitely feel uncomfortable—I’ll help connect you with the right specialist.`;
  }
  return "";
}

function buildClinicalReply(ruleId, ctx) {
  const { db, text, lang, relation, tone, datePref, periodPref } = ctx;
  const isHi = lang === "hinglish" || lang === "hi-script";
  const doc = (db.doctors || []).find((d) => d.id === ruleId)
    || (db.doctors || []).find((d) => d.id === CLINICAL_RULES.find((r) => r.id === ruleId)?.doctorId)
    || null;

  if (ruleId === "emergency") {
    const reply = isHi
      ? `Yeh sunne mein urgent lag raha hai—please OPD ke slot ka wait mat kijiye. Agar chhati mein dard ya dabav, saans phoolna, chehre ya gale mein sujan, behoshi, daura ya zyada khoon beh raha ho to turant nazdeeki Emergency Room jayein, aur aap abhi hamare on-call doctor ko <strong>${EMERGENCY_PHONE}</strong> par call kar sakte hain.`
      : `Please don’t wait for a routine OPD slot—what you’re describing needs urgent attention right away. Go straight to the nearest Emergency Room for chest pain, trouble breathing, facial or throat swelling, fainting, seizures, or heavy bleeding, and feel free to call our 24/7 on-call team immediately at <strong>${EMERGENCY_PHONE}</strong>.`;
    return {
      provider: "aroclin-nlu",
      reply,
      intent: "emergency",
      recommendedDoctorId: "vikram-shah",
      action: "emergency_call"
    };
  }

  const labels = {
    bite_wound: isHi ? "Animal bite ya gehri chot" : "Animal bite or acute wound",
    burn_care: isHi ? "Jalna (Burn injury)" : "Burn or scald injury",
    pediatrics: isHi ? "Bacche ki tabiyat" : "Your child’s symptoms",
    gynecology: isHi ? "Women’s health concern" : "Menstrual or women’s health concerns",
    cardiology: isHi ? "BP ya dil se judi chinta" : "Blood pressure or heart-related symptoms",
    dental: isHi ? "Daant ka dard" : "Tooth or gum pain",
    dermatology: isHi ? "Skin ya allergy ki samasya" : "Skin rash or allergy",
    ent: isHi ? "Kaan, naak ya gale ki takleef" : "Ear, sinus, or throat discomfort",
    orthopedics: isHi ? "Jodon ya kamar ka dard" : "Joint, back, or bone pain",
    stomach: isHi ? "Pet ki takleef" : "Stomach discomfort",
    neuro_stress: isHi ? "Sir dard, chakkar ya stress" : "Headache, dizziness, or fatigue",
    general_viral: isHi ? "Bukhar, khansi ya sardi" : "Fever, cough, or cold"
  };

  const empathy = clinicalEmpathyOpening({ relation, lang, tone, symptomLabel: labels[ruleId] });
  const gpDoc = (db.doctors || []).find((d) => d.id === "ananya-rao");
  const activeDoc = doc && !doc.isOnLeave ? doc : (gpDoc || doc);
  const leaveNote = doc && doc.isOnLeave && gpDoc && gpDoc.id !== doc.id
    ? (isHi
      ? ` Waise ${escapeHtml(formatDoctorDisplayName(doc.name))} abhi leave par hain, par initial checkup ke liye <strong>${escapeHtml(gpDoc.name)}</strong> available hain.`
      : ` Quick heads-up, ${escapeHtml(formatDoctorDisplayName(doc.name))} is currently on leave, so <strong>${escapeHtml(gpDoc.name)}</strong> can look at this right away instead.`)
    : "";

  const isVeryHighFever = /\b(103|104|105)\b/.test(text);
  const guidanceByRule = {
    bite_wound: isHi
      ? `Sabse pehle kaate hue hisse ko turant 15 minute tak behte saaf paani aur saboon se achhi tarah dho lijiye, aur us par koi paste ya tight patti mat lagaiye. Dog ya animal bite mein <strong>Rabies vaccination aur Tetanus</strong> delay nahi hona chahiye—abhi <strong>${EMERGENCY_PHONE}</strong> par call kijiye ya turant casualty jayein.`
      : `First, please wash the bite or wound thoroughly under clean running water with mild soap for 15 minutes right away, and skip home pastes or tight bandages. Animal bites need timely <strong>Rabies post-exposure care and Tetanus</strong> without waiting—please call us at <strong>${EMERGENCY_PHONE}</strong> now or visit the nearest urgent center.`,
    burn_care: isHi
      ? `Turant jale hue hisse ko 15–20 minute tak normal tap water ke neeche rakhiye—baraf, toothpaste, ghee ya oil bilkul mat lagaiye. Agar faphole ban rahe hon, dard tez ho, ya chehre/haath par jala ho to seedhe <strong>${EMERGENCY_PHONE}</strong> par call kijiye ya clinic aayein.`
      : `Hold the burned skin under cool (not icy) running tap water for 15–20 minutes, and avoid ice, butter, oil, or toothpaste. If blisters form, pain stays sharp, or it covers a larger area, please call <strong>${EMERGENCY_PHONE}</strong> right away or head to urgent care.`,
    pediatrics: isHi
      ? `Agar baccha bahut sust lag raha ho, paani ya doodh na pee raha ho, saans tez ho, ya 3 mahine se chhota ho to turant <strong>${EMERGENCY_PHONE}</strong> par call kar dijiye. Warna abhi thoda-thoda paani ya ORS dete rahein aur bina doctor ki salah ke adult dawai mat dijiyega.`
      : `Keep a close eye for extreme drowsiness, refused fluids, fast breathing, or fever in a baby under 3 months—if you see any of those, call <strong>${EMERGENCY_PHONE}</strong> immediately. Otherwise, small frequent sips of fluids or ORS help, and hold off giving adult medicines without a doctor’s check.`,
    gynecology: isHi
      ? `Aap bilkul nishchint rahein—hamari female specialist <strong>Dr. Neha Kulkarni</strong> poori privacy ke saath dekhti hain. Bas agar saath mein bahut tez dard, chakkar ya zyada bleeding ho to intezar na karein aur <strong>${EMERGENCY_PHONE}</strong> par call karein.`
      : `You’ll be in comfortable, private hands with our female gynecologist <strong>Dr. Neha Kulkarni</strong>. If there is severe abdominal pain, dizziness, or unusually heavy bleeding, please call <strong>${EMERGENCY_PHONE}</strong> right away instead of waiting.`,
    cardiology: isHi
      ? `Agar saath mein seene mein dabav, paseena ya chakkar aa raha ho to bilkul wait mat kijiye aur turant <strong>${EMERGENCY_PHONE}</strong> par call kijiye. Agar condition stable hai to apni pichhli BP readings, ECG ya dawaiyon ka parcha saath le aayein.`
      : `If there’s any chest pressure, sweating, breathlessness, or faint feeling, please call <strong>${EMERGENCY_PHONE}</strong> straight away. If everything is stable, bring along recent BP readings, current medicines, or any past ECG.`,
    dental: isHi
      ? `Tab tak us side se sakht ya bahut thanda-garam khana avoid karein—gungune namak paani se halka kulla thoda aaram dega. Chhoti jankari: Dr. Kabir Jain hamari <strong>Bhiwadi branch</strong> mein baith-te hain.`
      : `Try chewing on the other side and stick to lukewarm rinses with a pinch of salt for temporary comfort—just so you know, Dr. Kabir Jain sits at our <strong>Bhiwadi branch</strong>.`,
    dermatology: isHi
      ? `Milne se pehle khud se koi nayi steroid ya antifungal cream mat lagaiyega, taaki doctor ko skin bilkul clear dikhe—bas purani creams ka naam ya photo saath le aayein.`
      : `Try holding off on any leftover medicated or steroid creams before coming in so the skin condition shows clearly—if you have names or photos of creams used so far, bring those along.`,
    ent: isHi
      ? `Kaan mein khud se koi oil ya drops mat daaliyega; gale ki kharaash mein gunguna paani rahat deta hai. Waise Dr. Leela Nair <strong>Jaipur branch</strong> mein hain, aur agar aap Pune mein hain to gala ya sardi ke liye <strong>Dr. Ananya Rao</strong> dekh leti hain.`
      : `Please hold off putting oil or unprescribed drops in the ear beforehand, and sip warm water if the throat feels scratchy. Dr. Leela Nair practices in <strong>Jaipur</strong>, though if you’re in Camp Pune for a cold or sore throat, <strong>Dr. Ananya Rao</strong> can see you here.`,
    orthopedics: isHi
      ? `Agar moch ya chot lagi hai to joint ko aaram dein aur kapde mein lapet kar halka ice pack rakh sakte hain; koi purana X-ray ya MRI ho to saath laayein. Dr. Arjun Patel hamari <strong>Bhiwadi branch</strong> mein dekhte hain.`
      : `Rest the joint for now and use a cloth-wrapped cold pack if there’s mild swelling; bring any past X-ray or MRI films along. Note that Dr. Arjun Patel practices at our <strong>Bhiwadi branch</strong>.`,
    stomach: isHi
      ? `Abhi thodi-thodi der mein paani ya ORS ke chhote ghoont lete rahein aur bilkul halka khana rakhein. Agar ulti na ruke, khoon dikhe ya pet ke right side neeche tez dard ho to turant call kar lein.`
      : `Sip water or ORS slowly in small amounts and keep food light and plain until things settle. If vomiting doesn’t stop, pain turns sharp on the lower right, or there’s blood in stool or vomit, please call right away.`,
    neuro_stress: isHi
      ? `Thodi der shant jagah par aaram karein aur paani peete rahein. Agar achanak asahaniye sir dard, gardan mein akdan, bolne mein dikkat ya behoshi ho to turant <strong>${EMERGENCY_PHONE}</strong> par call kijiye; warna Dr. Ananya Rao neend, BP aur stress sab aaram se samjhengi.`
      : `Give yourself a quiet break and stay hydrated. If a headache hit suddenly like a thunderclap or comes with vision changes, neck stiffness, or confusion, call <strong>${EMERGENCY_PHONE}</strong> right away; otherwise Dr. Ananya Rao will walk through sleep, BP, and triggers calmly with you.`,
    general_viral: isHi
      ? `${isVeryHighFever ? `Kyunki bukhar ${escapeHtml(text.match(/\b(103|104|105)\b/)?.[1] || "tez")} tak hai, agar kapkapi ke saath chakkar, saans ki dikkat ya gardan mein akdan lage to turant <strong>${EMERGENCY_PHONE}</strong> par call kijiye. ` : ""}Abhi poora aaram aur paani-fluids zaroori hain; agar bukhar 2–3 din bane rahe to hamara ₹699 wala Fever Panel blood test bhi wahin se ho jayega.`
      : `${isVeryHighFever ? `Since fever is running high, please call <strong>${EMERGENCY_PHONE}</strong> right away if confusion, trouble breathing, or stiffness shows up. ` : ""}Rest and steady fluids help most right now; if fever hangs around past 2–3 days, blood tests like our ₹699 Fever Panel can give same-day clarity.`
  };

  const docLine = activeDoc ? `<br><br>${formatDoctorStatusLine(activeDoc, db, datePref, periodPref, lang)}${leaveNote}` : "";
  const open = activeDoc ? getOpenSlotsForDoctor(db, activeDoc, datePref, periodPref) : { slots: [] };
  const shiftedNote = open.shiftedFromToday
    ? (isHi ? " (Aaj ke OPD hours khatam ho chuke hain, isliye kal ke earliest slots bata rahi hoon.)" : " (Today’s OPD hours have wrapped up, so I checked tomorrow’s earliest openings.)")
    : "";
  const firstSlotText = open.slots[0] ? formatSlotHuman(open.slots[0]) : "";
  const closeQuestion = (ruleId === "bite_wound" || ruleId === "burn_care")
    ? (isHi ? ` Abhi urgent madad ke liye <strong>${EMERGENCY_PHONE}</strong> par call kar lijiye.` : ` Please call <strong>${EMERGENCY_PHONE}</strong> right now for immediate desk coordination.`)
    : open.slots.length > 0
    ? (isHi
      ? ` Kya main <strong>${escapeHtml(firstSlotText)}</strong> aapke liye note kar loon?`
      : ` Would you like me to hold <strong>${escapeHtml(firstSlotText)}</strong> for you?`)
    : (isHi
      ? " Bataiye, aap kis din aana chahenge?"
      : " Which day or time suits you best?");

  const fullReply = `${empathy ? `${empathy} ` : ""}${guidanceByRule[ruleId] || ""}${docLine}${shiftedNote}${closeQuestion}`;
  return {
    reply: fullReply,
    intent: `triage_${ruleId}`,
    recommendedDoctorId: activeDoc ? activeDoc.id : null,
    suggestedSlots: open.slots.slice(0, 3),
    suggestedDate: open.date,
    action: (ruleId === "bite_wound" || ruleId === "burn_care") ? "emergency_call" : "offer_booking"
  };
}

function generateTrainedReceptionistReply({ message, history = [], bookingState = {}, clientQueueState = null, db = {} }) {
  const text = String(message || "").trim();
  const q = text.toLowerCase();
  const lang = detectLanguageStyle(text);
  const isHi = lang === "hinglish" || lang === "hi-script";
  const tone = detectTone(text);
  const relation = detectRelation(text);
  const { date: datePref, dayLabel, period: periodPref, requestedSlot } = extractPreferredDateAndPeriod(text);

  // Merge prior turn context from history or bookingState
  const lastAssistantTurn = [...(Array.isArray(history) ? history : [])].reverse().find((h) => h && h.role === "assistant");
  const priorDoctorId = bookingState?.doctorId || lastAssistantTurn?.recommendedDoctorId || null;

  // 1. Booking ID lookup (CW-...)
  const cwMatch = text.match(/\b(CW-[A-Z0-9-]{3,12})\b/i);
  if (cwMatch) {
    const targetId = cwMatch[1].toUpperCase();
    const found = (db.appointments || []).find((a) => String(a.id || a.bookingId || "").toUpperCase() === targetId);
    if (found) {
      const doc = (db.doctors || []).find((d) => d.id === found.doctorId);
      const reply = isHi
        ? `Mil gaya! Aapki booking <strong>${escapeHtml(targetId)}</strong> ka current status yeh hai:<br>• <strong>Patient:</strong> ${escapeHtml(found.patientName)}<br>• <strong>Doctor:</strong> ${escapeHtml(formatDoctorDisplayName(doc ? doc.name : found.doctorName || found.doctorId))}<br>• <strong>Date &amp; Slot:</strong> ${escapeHtml(found.date)} · ${escapeHtml(formatSlotHuman(found.slot))}<br>• <strong>Token No.:</strong> #${escapeHtml(found.tokenNo)} · <strong>Status:</strong> ${escapeHtml(found.status)}<br><br>Kya aapko ismein reschedule ya koi aur badlav chahiye?`
        : `I found booking <strong>${escapeHtml(targetId)}</strong> right away:<br>• <strong>Patient:</strong> ${escapeHtml(found.patientName)}<br>• <strong>Doctor:</strong> ${escapeHtml(formatDoctorDisplayName(doc ? doc.name : found.doctorName || found.doctorId))}<br>• <strong>Date &amp; Slot:</strong> ${escapeHtml(found.date)} · ${escapeHtml(formatSlotHuman(found.slot))}<br>• <strong>Token No.:</strong> #${escapeHtml(found.tokenNo)} · <strong>Status:</strong> ${escapeHtml(found.status)}<br><br>Would you like help rescheduling, cancelling, or checking anything else?`;
      return {
        provider: "aroclin-nlu",
        reply,
        speech: stripHtmlForSpeech(reply),
        intent: "booking_lookup",
        recommendedDoctorId: found.doctorId
      };
    }
    const notFound = isHi
      ? `Maine active clinic records mein <strong>${escapeHtml(targetId)}</strong> check kiya, par abhi is ID se koi booking nahi dikh rahi. Kya aap patient ka phone number check karke dubara verify karna chahenge, ya naya slot book karein?`
      : `I checked our active clinic records for <strong>${escapeHtml(targetId)}</strong>, and it isn’t showing up right now. Could there be a small typo, or would you like to book a fresh appointment?`;
    return { provider: "aroclin-nlu", reply: notFound, speech: stripHtmlForSpeech(notFound), intent: "booking_lookup_missing" };
  }

  // 2. Match explicit clinical red flags first (highest priority, never delayed)
  const clinicalMatch = matchClinicalRule(text);
  if (clinicalMatch && clinicalMatch.id === "emergency") {
    const emg = buildClinicalReply("emergency", { db, text, lang, relation, tone, datePref, periodPref });
    return { provider: "aroclin-nlu", ...emg, speech: stripHtmlForSpeech(emg.reply) };
  }

  // 3. Explicit booking, pronoun follow-up ("what are her fees"), or slot check
  const wantsBooking = /\b(book|booking|appointment|reserve|slot|schedule|milna|dikhana|checkup karwana|kar do|book karo|confirm karo|yes please|haan|ha|ji book)\b/i.test(q);
  const refersPriorDoctor = Boolean(priorDoctorId) && /\b(she|he|her|his|him|they|their|them|doctor|doc|unki|unke|inki|inke|unko|inko)\b/i.test(q);
  const explicitDoc = findDoctorMention(text, db) || findDoctorFromSpecialtyWords(text, db);
  const pronounDoc = !explicitDoc && refersPriorDoctor ? ((db.doctors || []).find((d) => d.id === priorDoctorId) || null) : null;
  const directDoc = explicitDoc || pronounDoc;
  const contextDoc = directDoc || (clinicalMatch ? (db.doctors || []).find((d) => d.id === clinicalMatch.doctorId) : null) || (priorDoctorId ? (db.doctors || []).find((d) => d.id === priorDoctorId) : null);

  if (wantsBooking && !clinicalMatch && contextDoc) {
    const open = getOpenSlotsForDoctor(db, contextDoc, datePref, periodPref);
    const chosenSlot = requestedSlot && open.slots.includes(requestedSlot) ? requestedSlot : open.slots[0] || null;
    const statusLine = formatDoctorStatusLine(contextDoc, db, datePref, periodPref, lang);
    if (contextDoc.isOnLeave) {
      const gp = (db.doctors || []).find((d) => d.id === "ananya-rao");
      const leaveReply = isHi
        ? `Main zaroor madad karungi—par ek zaroori update: <strong>${escapeHtml(formatDoctorDisplayName(contextDoc.name))}</strong> abhi leave par hain. Agar zaroori ho to kya main <strong>${escapeHtml(gp ? gp.name : "Dr. Ananya Rao")}</strong> ke saath check karoon?`
        : `I’d be happy to help you book—one quick heads-up though: <strong>${escapeHtml(formatDoctorDisplayName(contextDoc.name))}</strong> is currently marked on leave. Would you like me to check open slots with <strong>${escapeHtml(gp ? gp.name : "Dr. Ananya Rao")}</strong> instead?`;
      return {
        provider: "aroclin-nlu",
        reply: leaveReply,
        speech: stripHtmlForSpeech(leaveReply),
        intent: "booking_doctor_leave",
        recommendedDoctorId: gp?.id || null
      };
    }
    const altOpen = !chosenSlot && periodPref ? getOpenSlotsForDoctor(db, contextDoc, datePref, null) : open;
    const altSlotsText = altOpen.slots.slice(0, 3).map(formatSlotHuman).join(", ");
    const docDisplay = formatDoctorDisplayName(contextDoc.name);
    const targetDayWord = formatHumanDate(chosenSlot ? open.date : altOpen.date, isHi);
    const bookingReply = !chosenSlot && periodPref && altOpen.slots.length
      ? (isHi
        ? `Bilkul! Waise <strong>${escapeHtml(docDisplay)}</strong> ${escapeHtml(periodPref === "morning" ? "subah" : "shaam")} ko OPD nahi karte (woh ${escapeHtml(contextDoc.timing)} dekhte hain), par ${escapeHtml(dayLabel || targetDayWord)} ke liye <strong>${escapeHtml(altSlotsText)}</strong> khali hain. Kya inmein se koi time lock karoon? Niche <strong>Book with ${escapeHtml(docDisplay)}</strong> dabakar ya seedhe patient ka naam aur phone batakar note karwa sakte hain.`
        : `I’d be happy to help book that! Quick heads-up—<strong>${escapeHtml(docDisplay)}</strong> actually holds ${escapeHtml(contextDoc.timing)} clinics rather than ${escapeHtml(periodPref)} hours, with ${escapeHtml(dayLabel || targetDayWord)} openings at <strong>${escapeHtml(altSlotsText)}</strong>. Click <strong>Book with ${escapeHtml(docDisplay)}</strong> below if one of those works, or share the patient’s name and 10-digit number here!`)
      : (isHi
        ? `Bilkul, chaliye set karte hain! ${statusLine}${chosenSlot ? ` <strong>${escapeHtml(formatSlotHuman(chosenSlot))}</strong> (${escapeHtml(targetDayWord)}) sabse badhiya slot rahega.` : ""} Niche <strong>Book with ${escapeHtml(docDisplay)}</strong> dabayein ya bas patient ka naam aur phone number share karein.`
        : `Of course—let’s get that set up for you! ${statusLine}${chosenSlot ? ` <strong>${escapeHtml(formatSlotHuman(chosenSlot))}</strong> (${escapeHtml(targetDayWord)}) looks great.` : ""} Tap <strong>Book with ${escapeHtml(docDisplay)}</strong> below or just drop the patient’s name and 10-digit mobile number.`);
    return {
      provider: "aroclin-nlu",
      reply: bookingReply,
      speech: stripHtmlForSpeech(bookingReply),
      intent: "start_booking",
      recommendedDoctorId: contextDoc.id,
      suggestedSlot: chosenSlot || altOpen.slots[0] || null,
      suggestedDate: (chosenSlot ? open.date : altOpen.date),
      action: "start_booking"
    };
  }

  // 4. Symptom / clinical triage (if matched!)
  if (clinicalMatch) {
    const res = buildClinicalReply(clinicalMatch.id, { db, text, lang, relation, tone, datePref, periodPref });
    return { provider: "aroclin-nlu", ...res, speech: stripHtmlForSpeech(res.reply) };
  }

  // 5. Direct doctor inquiry (fees, leave status, languages, bio, hours)
  if (directDoc) {
    const open = getOpenSlotsForDoctor(db, directDoc, datePref, periodPref);
    const langs = (directDoc.languages || ["Hindi", "English"]).join(", ");
    const statusLine = formatDoctorStatusLine(directDoc, db, datePref, periodPref, lang);
    const langsLine = isHi
      ? `Woh ${escapeHtml(langs)} mein baat karte hain.`
      : `They speak ${escapeHtml(langs)}.`;
    const reply = directDoc.isOnLeave
      ? `${statusLine} ${langsLine} ${isHi ? "Kya main kisi aur available doctor ka slot dekh doon?" : "Would you like me to check another doctor’s openings instead?"}`
      : `${statusLine} (${escapeHtml(directDoc.timing)}). ${langsLine} ${isHi ? "Batayein, inka kaunsa slot note kar loon?" : "Let me know if you’d like me to hold one of these slots for you!"}`;
    return {
      provider: "aroclin-nlu",
      reply,
      speech: stripHtmlForSpeech(reply),
      intent: "doctor_info",
      recommendedDoctorId: directDoc.id,
      suggestedSlot: open.slots[0] || null,
      suggestedDate: open.date,
      action: directDoc.isOnLeave ? null : "offer_booking"
    };
  }

  // 6. Night care / after-hours call support
  if (/\b(raat|night|midnight|12 baje|2 baje|after hours|after-hours|band hone ke baad|call uthayega|24\/7|24x7)\b/i.test(q)) {
    const mins = nowMinutesInIst();
    const isClosedNow = mins < 9 * 60 || mins >= 20 * 60 || new Date().getDay() === 0;
    const reply = isHi
      ? `${isClosedNow ? "Abhi OPD desk close ho chuka hai, par fikr mat kijiye—main yahan 24/7 hoon." : "Haan ji, main aur night-care team 24 ghante uplabdh rehte hain."} Aap mujhe abhi apni problem bata sakte hain to subah <strong>9:00 AM</strong> ka pehla priority slot rakhwa doongi, aur kisi emergency mein seedhe on-call doctor se <strong>${EMERGENCY_PHONE}</strong> par baat ho jayegi.`
      : `${isClosedNow ? "Our regular OPD desk has wrapped up for tonight, but don’t worry—I’m here 24/7." : "Yes, our desk support stays on around the clock."} Just tell me what’s going on and I can hold tomorrow’s first <strong>9:00 AM</strong> priority slot, or connect urgent cases straight to the on-call doctor at <strong>${EMERGENCY_PHONE}</strong>.`;
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "night_care" };
  }

  // 7. Lab tests & Health Packages
  if (/\b(package|packages|health check|full body|blood test|cbc|thyroid|vitamin|hba1c|dengue test|malaria test|lab test|panel)\b/i.test(q)) {
    const summary = CLINIC_PACKAGES.map((p) => `<strong>${escapeHtml(p.title)}</strong> (₹${p.price} — ${escapeHtml(p.tests)})`).join(", ");
    const reply = isHi
      ? `Hum teen popular checkups karte hain: ${summary}. Subah sample dene par report usi din WhatsApp aur Portal par aa jati hai—kaunsa checkup dekh rahe hain?`
      : `We offer three popular checkups right here: ${summary}. Morning samples get same-day digital reports on WhatsApp and your portal—which one are you looking at?`;
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "packages" };
  }

  // 8. Live OPD Queue / Token Waiting Time
  if (/\b(token|queue|line|waiting|wait time|kitni der|kitna time|turn|number chal)\b/i.test(q)) {
    const empathy = tone.isFrustrated ? `${clinicalEmpathyOpening({ relation, lang, tone })} ` : "";
    const qs = db.queues?.["ananya-rao"] || { currentToken: 1, estimatedWaitMins: 15 };
    const currentTok = clientQueueState?.current || qs.currentToken || 1;
    const avgWait = qs.estimatedWaitMins || 10;
    const reply = isHi
      ? `${empathy}Abhi live queue mein <strong>Token #${currentTok}</strong> chal raha hai (lagbhag ${avgWait} minute ka wait hai). Aapke number se 15 minute pehle WhatsApp par alert aa jayega, aur agar apna booking ID batayein to main abhi exact check kar doon.`
      : `${empathy}Right now <strong>Token #${currentTok}</strong> is in with the doctor (roughly a ${avgWait}-minute wait). You’ll get a WhatsApp ping 15 minutes before your turn, or drop your booking ID here if you want me to check yours specifically.`;
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "live_queue" };
  }

  // 9. Fees / Charges / Payment / Insurance / Follow-up Policy
  if (/\b(fee|fees|charge|charges|price|cost|kitna|kharcha|rate|rates|upi|pay|payment|payments|card|cards|insurance|cashless|tpa|reimbursement|free|follow[- ]?up|refund|sasta)\b/i.test(q)) {
    const asksInsurance = /\b(insurance|cashless|tpa|reimbursement|card|cards|upi|pay|payment|payments)\b/i.test(q);
    const wantsFullList = /\b(all|every|sabhi|saare|list|doctor list)\b/i.test(q);
    const empathy = tone.asksCostSensitivity
      ? (isHi ? "Bilkul—humari fees ekdum clear rehti hai, koi hidden charges nahi hote. " : "Totally fair to ask upfront—our fees are transparent with zero hidden add-ons. ")
      : "";
    if (wantsFullList) {
      const list = (db.doctors || []).map((d) => `${escapeHtml(formatDoctorDisplayName(d.name))} ₹${d.fees}`).join(" · ");
      const reply = isHi
        ? `${empathy}OPD consultation fees: ${list}. Ek baar dikhane par 7 din ka follow-up bilkul free rehta hai.`
        : `${empathy}Here are our consultation fees: ${list}. Every visit also includes a free 7-day follow-up with the same doctor.`;
      return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "fees" };
    }
    const baseFeeText = isHi
      ? "General checkup (Dr. Ananya Rao) ₹500 hai, aur specialists ₹350 se ₹900 ke beech hain—aur 7 din ka follow-up bilkul free milta hai."
      : "General consultations with Dr. Ananya Rao are ₹500, and specialist visits range from ₹350 to ₹900, all including a free 7-day follow-up.";
    const payNote = asksInsurance
      ? (isHi
        ? " Desk par UPI, Cash aur Cards chalte hain; routine OPD par direct cashless TPA nahi hota, lekin hum reimbursement claim ke liye itemized GST bill aur digital Rx de dete hain."
        : " At the desk we take UPI, Cash, and Cards; direct cashless TPA doesn’t apply to routine OPD, though we give itemized bills and digital prescriptions for insurance reimbursement claims.")
      : (isHi ? " Aap kis doctor ya takleef ke liye pooch rahe hain, main exact bata doon?" : " Which doctor or health concern are you thinking of booking?");
    const reply = `${empathy}${baseFeeText}${payNote}`;
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "fees" };
  }

  // 10. Branches / Address / Accessibility / Languages / Walk-ins
  if (/\b(address|location|kahan|map|direction|pune|camp|bhiwadi|jaipur|branch|branches|wheelchair|elderly|senior|language|languages|marathi|walk[- ]?in|walkin)\b/i.test(q)) {
    const branchesHtml = BRANCHES.map((b) => `• <strong>${escapeHtml(b.label)}:</strong> ${escapeHtml(b.address)}`).join("<br>");
    const extraNote = /\b(wheelchair|elderly|senior)\b/i.test(q)
      ? (isHi ? "<br><br><em>Accessibility note:</em> Ground-floor reception par wheelchair aur senior-citizen priority assistance uplabdh hai—aane par desk par bata dein." : "<br><br><em>Accessibility note:</em> Wheelchair support and senior-citizen priority assistance are available at the ground-floor desk.")
      : /\b(marathi|gujarati|urdu|tamil|malayalam|language|languages)\b/i.test(q)
      ? (isHi ? "<br><br>Hamare doctors Hindi aur English ke saath <strong>Marathi</strong> (Dr. Ananya Rao, Dr. Neha Kulkarni), <strong>Gujarati</strong>, aur <strong>Urdu</strong> bolte hain." : "<br><br>Besides English &amp; Hindi, our team speaks <strong>Marathi</strong> (Dr. Ananya Rao, Dr. Neha Kulkarni), <strong>Gujarati</strong>, and <strong>Urdu</strong>.")
      : /\b(walk[- ]?in|walkin)\b/i.test(q)
      ? (isHi ? "<br><br>Walk-in patients ka swagat hai, par wait bachane ke liye online Free Hold slot lena behtar rehta hai." : "<br><br>Walk-in visits are welcome during OPD hours, though a quick Free Hold slot avoids waiting room delays.")
      : "";
    const reply = isHi
      ? `<strong>aroclin Locations:</strong><br>${branchesHtml}${extraNote}`
      : `<strong>aroclin Clinic Locations:</strong><br>${branchesHtml}${extraNote}`;
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "location_access" };
  }

  // 11. Clinic Hours / Sunday / Today timing
  if (/\b(timing|timings|time|hours|open|khulta|khuli|sunday|band|close|closed)\b/i.test(q)) {
    const reply = isHi
      ? "<strong>aroclin OPD Timings:</strong><br>• <strong>Monday – Saturday:</strong> Subah 9:00 AM – 1:00 PM aur Shaam 4:00 PM – 8:00 PM<br>• <strong>Sunday:</strong> Routine OPD band rehta hai, par 24/7 Emergency On-Call doctor (<strong>" + EMERGENCY_PHONE + "</strong>) aur AI Receptionist har waqt uplabdh hain."
      : "<strong>aroclin Hours:</strong><br>• <strong>Monday – Saturday:</strong> 9:00 AM – 1:00 PM &amp; 4:00 PM – 8:00 PM<br>• <strong>Sunday:</strong> Routine OPD is closed, while our 24/7 emergency on-call doctor (<strong>" + EMERGENCY_PHONE + "</strong>) and AI receptionist remain available.";
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "hours" };
  }

  // 12. Prescriptions / Lab Reports / Cancel / Reschedule
  if (/(report|prescription|rx|dawai|pdf|portal|family|download)/i.test(q)) {
    const reply = isHi
      ? "Aapke saare digital prescriptions aur lab reports surakshit tareeke se <a href='/patient' class='underline text-amber-300 font-semibold'>Patient Portal</a> mein mil jaate hain (email/password ya Google se log in karke download kar sakte hain)."
      : "All your digital prescriptions and lab reports are stored safely in the <a href='/patient' class='underline text-amber-300 font-semibold'>Patient Portal</a>—sign in with your email/password or Google to view or download PDFs anytime.";
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "reports" };
  }

  if (/(cancel|reschedule|postpone|shift|change slot|badalna)/i.test(q)) {
    const reply = isHi
      ? "Appointment reschedule ya cancel karna bilkul aasan hai:<br>• Aap WhatsApp reminder par sirf <strong>\"2\"</strong> reply karke cancel kar sakte hain, ya<br>• Home page ke <em>Your Appointments</em> / Patient Portal se naya slot chunein, ya apni booking ID (jaise <code>CW-2048</code>) yahan share karein."
      : "No problem at all—you can reschedule or cancel easily:<br>• Reply <strong>\"2\"</strong> to your WhatsApp reminder to cancel immediately, or<br>• Use <strong>Reschedule / Cancel</strong> in <em>Your Appointments</em> or your Patient Portal, or drop your booking ID here so I can check it.";
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "cancel_reschedule" };
  }

  // 13. Eye / dental / honest out-of-scope medical honesty
  if (/(eye pain|blurry vision|vision|chashma|ophthalm|aankh|aankhon)/i.test(q)) {
    const reply = isHi
      ? "Ekdum sach batayein to aroclin mein abhi dedicated Eye Specialist (Ophthalmologist) nahi hain. Agar halka laalpan ya allergy ho to <strong>Dr. Ananya Rao</strong> dekh sakti hain, par nazar dhundhli ho rahi ho ya tez dard ho to kripya turant nazdeeki Eye Hospital mein dikhayein."
      : "To be completely transparent, we don’t have a dedicated Eye Specialist (Ophthalmologist) in-house right now. For mild irritation or allergy, <strong>Dr. Ananya Rao</strong> can take a look—but if you’re having sudden blurry vision or severe eye pain, please visit an urgent eye center directly.";
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "honest_referral", recommendedDoctorId: "ananya-rao" };
  }

  // 14. Warm greetings & gratitude
  if (/^(hi|hello|hey|namaste|namaskar|hii+|hola|good morning|good afternoon|good evening|good night|kaise ho|kya haal)\b/i.test(q)) {
    const reply = isHi
      ? "Namaste! Main Neha hoon, aroclin ki 24/7 front-desk care coordinator. Aap kaise hain? Batayein, main aapki ya aapke parivar ki kis tarah madad kar sakti hoon—kisi doctor ke baare mein poochna ho, symptoms samajhne hon, ya slot book karna ho?"
      : "Hello! I’m Neha, aroclin’s 24/7 front-desk care coordinator. How are you doing today? Tell me what brings you in—whether it’s a health concern, checking a live token, or finding the right doctor—I’m happy to help.";
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "greeting" };
  }

  if (/^(thanks|thank you|thx|shukriya|dhanyavaad|ok|okay|theek hai|bye|alvida)\b/i.test(q) || q.includes("thank you")) {
    const reply = isHi
      ? "Aapka bahut shukriya! Apna aur parivar ka khayal rakhiyega—jab bhi zaroorat ho, main yahan 24/7 uplabdh hoon."
      : "You’re very welcome! Please take good care of yourself and your family—I’m here 24/7 whenever you need anything.";
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "thanks" };
  }

  // 15. Generic "book an appointment" without doctor/symptom yet
  if (wantsBooking) {
    const reply = isHi
      ? "Zaroor, main abhi aapke liye sahi slot dekh deti hoon. Bas itna bata dein ki <strong>kya takleef hai</strong> (jaise bukhar, skin, dental, bacche ke liye, ya BP) ya <strong>kaunse doctor</strong> se milna hai?"
      : "I’d be happy to set that up for you. Could you share briefly <strong>what concern the visit is for</strong> (for example fever, child care, skin, BP, or dental) or <strong>which doctor</strong> you have in mind?";
    return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "ask_concern", action: "awaiting_concern" };
  }

  // 16. Empathetic, Human Conversational Clarification (Never echoes user input mechanically!)
  const empathy = clinicalEmpathyOpening({ relation, lang, tone });
  const reply = isHi
    ? `${empathy ? `${empathy} ` : ""}Main aapki baat dhyan se samajh rahi hoon—taaki main aapko sahi doctor ya exact jankari de sakoon, kya aap thoda sa aur bata sakte hain ki kis health concern ke liye madad chahiye (jaise bukhar, dard, skin, pet, baccha, BP) ya clinic timings/appointment ke baare mein poochna hai?`
    : `${empathy ? `${empathy} ` : ""}I want to make sure I guide you properly rather than guessing—could you share a little more about what’s going on (for example, any symptoms, who needs care, or whether you’d like clinic timings, fees, or a booking)?`;
  return { provider: "aroclin-nlu", reply, speech: stripHtmlForSpeech(reply), intent: "clarify" };
}

function sanitizeApiKey(raw, envName = "") {
  let val = String(raw || "").trim().replace(/^["']|["']$/g, "").trim();
  if (envName && val.startsWith(`${envName}=`)) {
    val = val.slice(envName.length + 1).trim().replace(/^["']|["']$/g, "").trim();
  }
  return val;
}

function normalizeLlmHistory(history, { requireUserFirst = false } = {}) {
  const cleaned = Array.isArray(history)
    ? history
      .filter((h) => h && (h.role === "user" || h.role === "assistant") && typeof h.text === "string" && h.text.trim())
      .slice(-8)
      .map((h) => ({
        role: h.role,
        text: stripHtmlForSpeech(h.text).slice(0, 600),
        recommendedDoctorId: h.recommendedDoctorId || null
      }))
      .filter((h) => Boolean(h.text))
    : [];

  const merged = [];
  for (const item of cleaned) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === item.role) {
      prev.text = `${prev.text}\n${item.text}`.slice(0, 900);
      if (item.recommendedDoctorId) prev.recommendedDoctorId = item.recommendedDoctorId;
    } else {
      merged.push({ ...item });
    }
  }
  if (requireUserFirst) {
    while (merged.length && merged[0].role !== "user") merged.shift();
  }
  return merged;
}

async function generateReceptionistResponse({ message, history = [], bookingState = {}, clientQueueState = null, db = {} }) {
  const cleanHistory = normalizeLlmHistory(history);
  const geminiKey = sanitizeApiKey(process.env.GEMINI_API_KEY, "GEMINI_API_KEY");

  // Always check emergency red flags locally first so critical safety never fails even if an LLM call times out
  const ruleCheck = matchClinicalRule(message);
  if (ruleCheck && ruleCheck.id === "emergency") {
    return generateTrainedReceptionistReply({ message, history: cleanHistory, bookingState, clientQueueState, db });
  }

  if (geminiKey && typeof fetch === "function") {
    const geminiHistory = normalizeLlmHistory(history, { requireUserFirst: true });
    // Ensure alternating roles before appending final user message
    if (geminiHistory.length && geminiHistory[geminiHistory.length - 1].role === "user") {
      geminiHistory.pop();
    }
    const contents = [
      ...geminiHistory.map((h) => ({
        role: h.role === "assistant" ? "model" : "user",
        parts: [{ text: h.text }]
      })),
      { role: "user", parts: [{ text: String(message).trim() }] }
    ];
    const models = [...new Set([process.env.GEMINI_MODEL, "gemini-2.5-flash", "gemini-2.0-flash"].filter(Boolean))];
    for (const modelName of models) {
      try {
        const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: buildGeminiSystemInstruction(db, clientQueueState) }] },
            contents,
            generationConfig: {
              temperature: 0.6,
              maxOutputTokens: 280
            }
          })
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok) {
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (rawText && rawText.trim()) {
            const safeHtml = escapeHtml(rawText.trim())
              .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
              .replace(/\n{2,}/g, "<br><br>")
              .replace(/\n/g, "<br>");
            const localHints = generateTrainedReceptionistReply({ message, history: cleanHistory, bookingState, clientQueueState, db });
            return {
              provider: "gemini",
              reply: safeHtml,
              speech: stripHtmlForSpeech(safeHtml),
              intent: localHints.intent,
              recommendedDoctorId: localHints.recommendedDoctorId || null,
              suggestedSlot: localHints.suggestedSlot || null,
              suggestedDate: localHints.suggestedDate || null,
              action: localHints.action || null
            };
          }
        } else {
          const errMsg = data?.error?.message || `HTTP ${resp.status}`;
          console.warn(`Gemini (${modelName}) fallback:`, errMsg);
          if (resp.status === 400 || resp.status === 401 || resp.status === 403) break;
        }
      } catch (err) {
        console.warn(`Gemini (${modelName}) network error:`, err?.message || "timeout");
      }
    }
  }

  return generateTrainedReceptionistReply({ message, history: cleanHistory, bookingState, clientQueueState, db });
}

// Also allow optional OpenAI key alongside Gemini without changing external contract
async function generateReceptionistResponseWithProviders(params) {
  const res = await generateReceptionistResponse(params);
  if (res.provider === "gemini") return res;
  const openAiKey = sanitizeApiKey(process.env.OPENAI_API_KEY, "OPENAI_API_KEY");
  if (openAiKey && typeof fetch === "function") {
    try {
      const cleanHistory = normalizeLlmHistory(params.history);
      const resp = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${openAiKey}`
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          temperature: 0.65,
          max_tokens: 260,
          messages: [
            { role: "system", content: buildGeminiSystemInstruction(params.db, params.clientQueueState) },
            ...cleanHistory.map((h) => ({ role: h.role, content: h.text })),
            { role: "user", content: String(params.message || "").trim() }
          ]
        })
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok) {
        const rawText = data?.choices?.[0]?.message?.content;
        if (rawText && rawText.trim()) {
          const safeHtml = escapeHtml(rawText.trim())
            .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
            .replace(/\n{2,}/g, "<br><br>")
            .replace(/\n/g, "<br>");
          return {
            ...res,
            provider: "openai",
            reply: safeHtml,
            speech: stripHtmlForSpeech(safeHtml)
          };
        }
      } else {
        console.warn("OpenAI fallback:", data?.error?.message || `HTTP ${resp.status}`);
      }
    } catch (err) {
      console.warn("OpenAI network error:", err?.message || "timeout");
    }
  }
  return res;
}

module.exports = {
  buildGeminiSystemInstruction,
  detectLanguageStyle,
  generateReceptionistResponse: generateReceptionistResponseWithProviders,
  generateTrainedReceptionistReply,
  stripHtmlForSpeech
};
