"use strict";

let firebaseServices;

function getFirebaseServices() {
  if (firebaseServices) return firebaseServices;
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
  privateKey = privateKey.replace(/^["']|["']$/g, "").replace(/\\n/g, "\n");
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
  getFirebaseServices,
  setFirebaseServicesForTests
};
