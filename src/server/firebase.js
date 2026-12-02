"use strict";

let firebaseServices;

function extractFirebaseServiceAccount() {
  let projectId = String(process.env.FIREBASE_PROJECT_ID || "").trim();
  let clientEmail = String(process.env.FIREBASE_CLIENT_EMAIL || "").trim();
  let privateKey = String(process.env.FIREBASE_PRIVATE_KEY || "").trim();
  if (privateKey.startsWith("{")) {
    try {
      const serviceAccount = JSON.parse(privateKey);
      projectId = projectId || String(serviceAccount.project_id || "").trim();
      clientEmail = clientEmail || String(serviceAccount.client_email || "").trim();
      privateKey = String(serviceAccount.private_key || "");
    } catch {
      throw new Error("FIREBASE_PRIVATE_KEY must be a PEM private key or service-account JSON.");
    }
  }
  if (!projectId && clientEmail) {
    const emailMatch = clientEmail.match(/@([a-z0-9-]+)\.iam\.gserviceaccount\.com$/i);
    if (emailMatch) projectId = emailMatch[1];
  }
  privateKey = privateKey.replace(/^["']|["']$/g, "").replace(/\\n/g, "\n");
  return { projectId, clientEmail, privateKey };
}

function getPublicFirebaseConfig() {
  const rawApiKey = String(process.env.FIREBASE_API_KEY || "");
  const apiKeyMatch = rawApiKey.match(/AIza[0-9A-Za-z_-]{20,}/);
  const apiKey = apiKeyMatch ? apiKeyMatch[0] : rawApiKey.replace(/^FIREBASE_API_KEY\s*[:=]?\s*/i, "").trim();

  const rawAppId = String(process.env.FIREBASE_APP_ID || "");
  const appIdMatch = rawAppId.match(/\d+:\d+:web:[0-9a-fA-F]+/);
  const appId = appIdMatch ? appIdMatch[0] : rawAppId.replace(/^FIREBASE_APP_ID\s*[:=]?\s*/i, "").trim();

  let projectId = String(process.env.FIREBASE_PROJECT_ID || "").trim();
  if (!projectId) {
    try {
      projectId = extractFirebaseServiceAccount().projectId;
    } catch (_) {
      // Ignore malformed service account key while building public client config.
    }
  }
  const rawAuthDomain = String(process.env.FIREBASE_AUTH_DOMAIN || "").trim();
  if (!projectId && rawAuthDomain.endsWith(".firebaseapp.com")) {
    projectId = rawAuthDomain.slice(0, -".firebaseapp.com".length);
  }
  const authDomain = rawAuthDomain || (projectId ? `${projectId}.firebaseapp.com` : "");

  return { apiKey, authDomain, projectId, appId };
}

function getFirebaseServices() {
  if (firebaseServices) return firebaseServices;
  const { projectId, clientEmail, privateKey } = extractFirebaseServiceAccount();
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("Firebase Admin is not configured. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY.");
  }

  const admin = require("firebase-admin");
  const { getApps } = require("firebase-admin/app");
  const { getAuth } = require("firebase-admin/auth");
  const { FieldValue, getFirestore } = require("firebase-admin/firestore");
  const appName = "carewell-server";
  const app = getApps().find((item) => item.name === appName)
    || admin.initializeApp({
      credential: admin.cert({ projectId, clientEmail, privateKey }),
      projectId
    }, appName);
  firebaseServices = {
    auth: getAuth(app),
    firestore: getFirestore(app),
    fieldValue: FieldValue
  };
  return firebaseServices;
}

/** Test hook: lets the test suite supply fake Firebase services instead of real credentials. */
function setFirebaseServicesForTests(services) {
  firebaseServices = services;
}

module.exports = {
  getPublicFirebaseConfig,
  getFirebaseServices,
  setFirebaseServicesForTests
};
