"use strict";

const { WHATSAPP_API_VERSION } = require("./config");
const { acquireDb, saveDb } = require("./db");

async function sendResendEmail({ to, subject, text, html }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) throw new Error("Email delivery is not configured. Contact the clinic.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ from, to: [to], subject, text, html }),
    signal: AbortSignal.timeout(15000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Email delivery failed:", response.status, result.name || "provider_error");
    throw new Error("We could not send the email. Check the address and try again.");
  }
  return result;
}

async function sendPasswordResetEmail(email, resetUrl) {
  const safeUrl = String(resetUrl || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
  return sendResendEmail({
    to: email,
    subject: "Reset your aroclin Patient Portal password",
    text: `We received a request to reset your aroclin Patient Portal password. Open this link within 15 minutes to set a new password:\n\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
    html: `<p>We received a request to reset your <strong>aroclin Patient Portal</strong> password.</p><p><a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#0B4F6C;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600">Reset Password</a></p><p>This link expires in 15 minutes. If you did not request a reset, you can ignore this email.</p>`
  });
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
  sendPasswordResetEmail,
  processScheduledWhatsApp
};
