"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clinic-ai-test-"));
process.env.CLINIC_DB_FILE = path.join(tmpDir, "clinic_db.json");
process.env.JWT_SECRET = "ai-receptionist-test-secret-".padEnd(64, "a");
process.env.NODE_ENV = "test";
process.env.GEMINI_API_KEY = "";
process.env.OPENAI_API_KEY = "";

const { getInitialDb } = require("../src/server/db");
const {
  buildGeminiSystemInstruction,
  detectLanguageStyle,
  generateReceptionistResponse,
  generateTrainedReceptionistReply
} = require("../src/server/ai-receptionist");
const { server } = require("../server");

test("detects Hindi/Hinglish/English naturally and responds with empathy & pediatric triage", () => {
  const db = getInitialDb();
  assert.equal(detectLanguageStyle("Mere bacche ko raat se 102 bukhar hai, bahut tension ho rahi hai"), "hinglish");
  assert.equal(detectLanguageStyle("My child has fever since morning"), "en");
  assert.equal(detectLanguageStyle("मुझे कल से बुखार है"), "hi-script");

  const res = generateTrainedReceptionistReply({
    message: "Mere bacche ko raat se 102 bukhar hai, bahut tension ho rahi hai",
    db
  });

  assert.equal(res.intent, "triage_pediatrics");
  assert.equal(res.recommendedDoctorId, "sameer-khan");
  assert.match(res.reply, /Ghabraiye mat/i);
  assert.match(res.reply, /Dr\. Sameer Khan/);
  assert.match(res.reply, /\+91 98765 43210/);
  assert.doesNotMatch(res.reply, /I understand you said/i);
});

test("escalates chest pain and breathing emergencies immediately without booking delay", () => {
  const db = getInitialDb();
  const res = generateTrainedReceptionistReply({
    message: "I am having sudden chest pain and trouble breathing right now",
    db
  });

  assert.equal(res.intent, "emergency");
  assert.equal(res.action, "emergency_call");
  assert.match(res.reply, /Emergency Room|\+91 98765 43210/);
});

test("remembers doctor context across multi-turn conversation and respects doctor leave status", () => {
  const db = getInitialDb();

  const turn1 = generateTrainedReceptionistReply({
    message: "I have severe acidity and stomach pain since morning",
    db
  });
  assert.equal(turn1.intent, "triage_stomach");
  assert.equal(turn1.recommendedDoctorId, "ananya-rao");

  const turn2 = generateTrainedReceptionistReply({
    message: "Yes please book tomorrow morning",
    history: [
      { role: "user", text: "I have severe acidity and stomach pain since morning" },
      { role: "assistant", text: turn1.speech, recommendedDoctorId: turn1.recommendedDoctorId }
    ],
    bookingState: { doctorId: turn1.recommendedDoctorId },
    db
  });
  assert.equal(turn2.intent, "start_booking");
  assert.equal(turn2.recommendedDoctorId, "ananya-rao");
  assert.match(turn2.reply, /Dr\. Ananya Rao/);

  // Now simulate Dr. Sameer Khan being marked on leave
  const peds = db.doctors.find((d) => d.id === "sameer-khan");
  peds.isOnLeave = true;
  const leaveTurn = generateTrainedReceptionistReply({
    message: "Can I see Dr. Sameer Khan tomorrow?",
    db
  });
  assert.match(leaveTurn.reply, /leave/i);
});

test("maintains honest medical scope, builds grounded system instructions, and sanitizes /api/ai/chat HTTP responses", async () => {
  const db = getInitialDb();
  const sysPrompt = buildGeminiSystemInstruction(db);
  assert.match(sysPrompt, /Dr\. Ananya Rao/);
  assert.match(sysPrompt, /NEVER diagnose diseases or prescribe medicines/i);

  const eyeReply = generateTrainedReceptionistReply({
    message: "My vision is blurry and my eye hurts badly",
    db
  });
  assert.equal(eyeReply.intent, "honest_referral");
  assert.match(eyeReply.reply, /Ophthalmologist/i);

  // Pronoun coreference, anaphylaxis safety, dog bite, burn first-aid, and insurance clarity
  const anaphylaxis = generateTrainedReceptionistReply({
    message: "My face and lips are swelling up and throat feels tight after eating peanuts",
    db
  });
  assert.equal(anaphylaxis.intent, "emergency");

  const dogBite = generateTrainedReceptionistReply({
    message: "My son got bitten by a stray dog just now, what should we do?",
    db
  });
  assert.equal(dogBite.intent, "triage_bite_wound");
  assert.match(dogBite.reply, /Rabies/i);

  const burnCare = generateTrainedReceptionistReply({
    message: "Mera haath garam paani se jal gaya hai, kya karoon?",
    db
  });
  assert.equal(burnCare.intent, "triage_burn_care");
  assert.match(burnCare.reply, /15–20 minute/i);

  const pronounDoc = generateTrainedReceptionistReply({
    message: "What are her fees and timings?",
    history: [{ role: "assistant", text: "Dermatologist recommendation", recommendedDoctorId: "meera-iyer" }],
    bookingState: { doctorId: "meera-iyer" },
    db
  });
  assert.equal(pronounDoc.intent, "doctor_info");
  assert.equal(pronounDoc.recommendedDoctorId, "meera-iyer");
  assert.match(pronounDoc.reply, /Dr\. Meera Iyer/);

  const insurance = generateTrainedReceptionistReply({
    message: "Do you accept UPI or cashless insurance?",
    db
  });
  assert.equal(insurance.intent, "fees");
  assert.match(insurance.reply, /reimbursement/i);
});

test("uses Gemini (53-char AQ/AIza keys) with valid alternating contents and falls back to OpenAI when Gemini errors", async () => {
  const db = getInitialDb();
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevOpenAi = process.env.OPENAI_API_KEY;
  const prevFetch = global.fetch;

  try {
    // 1. Gemini succeeds with history starting with an assistant message
    process.env.GEMINI_API_KEY = "AQ.Abcdefghijklmnopqrstuvwxyz1234567890123456789012";
    process.env.OPENAI_API_KEY = "";
    let seenUrl = "";
    let seenHeaders = {};
    let seenBody = null;
    global.fetch = async (url, opts) => {
      seenUrl = url;
      seenHeaders = opts.headers;
      seenBody = JSON.parse(opts.body);
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "Main samajh rahi hoon, **Dr. Ananya Rao** kal 9:00 AM available hain." }] } }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    };

    const gRes = await generateReceptionistResponse({
      message: "Bukhar hai kal dikhana hai",
      history: [
        { role: "assistant", text: "Hello! How can I help?" },
        { role: "user", text: "Hi" },
        { role: "assistant", text: "Namaste! Bataiye." }
      ],
      db
    });
    assert.equal(gRes.provider, "gemini");
    assert.match(seenUrl, /gemini-2\.5-flash:generateContent/);
    assert.equal(seenHeaders["x-goog-api-key"], process.env.GEMINI_API_KEY);
    // Leading assistant message must be stripped so contents starts with 'user'
    assert.equal(seenBody.contents[0].role, "user");
    assert.equal(seenBody.contents[seenBody.contents.length - 1].role, "user");
    assert.match(gRes.reply, /<strong>Dr\. Ananya Rao<\/strong>/);

    // 2. Gemini fails (403), fails over cleanly to OpenAI
    process.env.OPENAI_API_KEY = "sk-test-openai-key-1234567890";
    let calledOpenAi = false;
    global.fetch = async (url, opts) => {
      if (String(url).includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({ error: { message: "API key invalid" } }), { status: 403 });
      }
      calledOpenAi = true;
      assert.equal(opts.headers.Authorization, "Bearer sk-test-openai-key-1234567890");
      return new Response(JSON.stringify({
        choices: [{ message: { content: "Dr. Ananya Rao can see you tomorrow at 9:00 AM." } }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    };

    const oRes = await generateReceptionistResponse({
      message: "What time tomorrow?",
      db
    });
    assert.equal(calledOpenAi, true);
    assert.equal(oRes.provider, "openai");
    assert.match(oRes.reply, /Dr\. Ananya Rao/);
  } finally {
    process.env.GEMINI_API_KEY = prevGemini;
    process.env.OPENAI_API_KEY = prevOpenAi;
    global.fetch = prevFetch;
  }

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const resp = await fetch(`${baseUrl}/api/ai/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Hello <script>alert(1)</script> fees kitni hai?",
        history: []
      })
    });
    assert.equal(resp.status, 200);
    const data = await resp.json();
    assert.equal(data.success, true);
    assert.equal(data.provider, "aroclin-nlu");
    assert.ok(data.reply && data.reply.includes("₹500"));
    assert.ok(!data.reply.includes("<script>"));
  } finally {
    server.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
});
