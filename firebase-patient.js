"use strict";

const crypto = require("node:crypto");
const { normalizeEmail } = require("./src/server/email");

function emailMappingDocumentId(email, documentSecret) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !documentSecret) throw new Error("Email and document secret are required.");
  return crypto.createHmac("sha256", documentSecret).update(normalizedEmail).digest("hex");
}

async function getOrCreateFirebasePatient(auth, email, name) {
  try {
    const user = await auth.getUserByEmail(email);
    if (!user.emailVerified || (name && !user.displayName)) {
      return auth.updateUser(user.uid, {
        emailVerified: true,
        ...(name && !user.displayName ? { displayName: name } : {})
      });
    }
    return user;
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    try {
      return await auth.createUser({
        email,
        emailVerified: true,
        ...(name ? { displayName: name } : {})
      });
    } catch (createError) {
      if (createError.code !== "auth/email-already-exists") throw createError;
      return auth.getUserByEmail(email);
    }
  }
}

async function saveFirebasePatientMapping({ fieldValue, firestore, uid, email, patientId, documentSecret }) {
  const mappingRef = firestore
    .collection("firebasePatientMappings")
    .doc(emailMappingDocumentId(email, documentSecret));
  const profileRef = firestore.collection("patientProfiles").doc(uid);
  await firestore.runTransaction(async (transaction) => {
    const mapping = await transaction.get(mappingRef);
    const mappedUid = mapping.exists ? mapping.data().uid : "";
    if (mappedUid && mappedUid !== uid) {
      throw Object.assign(new Error("This email is already linked to a different Firebase account."), { code: "mapping/conflict" });
    }
    const timestamp = fieldValue.serverTimestamp();
    transaction.set(mappingRef, { uid, patientId, updatedAt: timestamp }, { merge: true });
    transaction.set(profileRef, { uid, email: normalizeEmail(email), patientId, role: "patient", updatedAt: timestamp }, { merge: true });
  });
}

async function getFirebasePatientMapping({ firestore, uid, email, documentSecret }) {
  const mappingRef = firestore
    .collection("firebasePatientMappings")
    .doc(emailMappingDocumentId(email, documentSecret));
  const profileRef = firestore.collection("patientProfiles").doc(uid);
  const [mapping, profile] = await Promise.all([mappingRef.get(), profileRef.get()]);
  if (!mapping.exists || !profile.exists) return null;
  const mappingData = mapping.data();
  const profileData = profile.data();
  if (mappingData.uid !== uid || normalizeEmail(profileData.email) !== normalizeEmail(email) || profileData.role !== "patient") {
    return null;
  }
  return { patientId: mappingData.patientId || profileData.patientId || "" };
}

module.exports = {
  emailMappingDocumentId,
  getFirebasePatientMapping,
  getOrCreateFirebasePatient,
  saveFirebasePatientMapping
};
