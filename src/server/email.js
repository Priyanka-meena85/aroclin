"use strict";

/** Patient email is trimmed and lowercased before any lookup, comparison or storage. */
function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

module.exports = { normalizeEmail };
