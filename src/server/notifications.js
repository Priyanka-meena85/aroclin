"use strict";

const { WHATSAPP_API_VERSION } = require("./config");
const { acquireDb, saveDb } = require("./db");

async function sendEmailOtp(email, otp) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) throw new Error("Email verification is not configured. Contact the clinic.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Your aroclin sign-in code",
      text: `Your aroclin verification code is ${otp}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`,
      html: `<p>Your aroclin sign-in code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${otp}</p><p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>`
    }),
    signal: AbortSignal.timeout(15000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Email OTP delivery failed:", response.status, result.name || "provider_error");
    throw new Error("We could not send the verification email. Check the address and try again.");
  }
  return result;
}

async function processScheduledWhatsApp() {
  const token = process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_API_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME;
  if (!token || !phoneNumberId || !templateName || processScheduledWhatsApp.running) return false;
  processScheduledWhatsApp.running = true;
  let releaseDb = async () => {};
  try {
    const lease = await acquireDb();
    const db = lease.db;
    releaseDb = lease.release;
    const now = Date.now();
    const due = (db.scheduledMessages || [])
      .filter((message) => message.status === "Scheduled" && new Date(message.dueAt).getTime() <= now)
      .slice(0, 10);
    for (const message of due) {
      message.status = "Sending";
      message.attempts = (message.attempts || 0) + 1;
      saveDb();
      try {
        let recipient = String(message.phone || "").replace(/\D/g, "");
        if (recipient.length === 10) recipient = `91${recipient}`;
        const response = await fetch(`https://graph.facebook.com/${WHATSAPP_API_VERSION}/${phoneNumberId}/messages`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          signal: AbortSignal.timeout(30000),
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: recipient,
            type: "template",
            template: {
              name: templateName,
              language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en_US" },
              components: [{
                type: "body",
                parameters: [
                  { type: "text", text: String(message.patient || "Patient").slice(0, 100) },
                  { type: "text", text: String(message.text || "").slice(0, 900) }
                ]
              }]
            }
          })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error?.message || `WhatsApp API returned ${response.status}.`);
        message.status = "Sent";
        message.providerMessageId = result.messages?.[0]?.id || "";
        message.sentAt = new Date().toISOString();
      } catch (error) {
        message.lastError = String(error.message || error).slice(0, 240);
        message.status = message.attempts >= 5 ? "Failed" : "Scheduled";
        message.dueAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();
      }
      saveDb();
    }
  } finally {
    processScheduledWhatsApp.running = false;
    await releaseDb();
  }
  return true;
}

module.exports = {
  sendEmailOtp,
  processScheduledWhatsApp
};
