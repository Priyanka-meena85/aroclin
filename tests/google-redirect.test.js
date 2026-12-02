"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Runs the real browser client (api.js) against a fake Firebase SDK to cover the Google sign-in
// popup path and the full-page redirect fallback used when popups are blocked (common on mobile).
const apiSource = fs.readFileSync(path.join(__dirname, "..", "api.js"), "utf8");

function createBrowser({ popupError = null, redirectUser = undefined, exchangeStatus = 200 } = {}) {
  const calls = { popup: 0, redirect: 0, getRedirectResult: 0, signOut: 0, exchanges: [], scripts: [] };
  const makeStorage = () => {
    const map = new Map();
    return {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => map.set(key, String(value)),
      removeItem: (key) => map.delete(key)
    };
  };
  const user = { getIdToken: async () => "fake-firebase-id-token-for-tests" };
  const auth = {
    signInWithPopup: async () => {
      calls.popup += 1;
      if (popupError) throw popupError;
      return { user };
    },
    signInWithRedirect: async () => { calls.redirect += 1; },
    getRedirectResult: async () => {
      calls.getRedirectResult += 1;
      return redirectUser === undefined ? { user } : redirectUser;
    },
    signOut: async () => { calls.signOut += 1; }
  };
  const firebase = {
    apps: [],
    initializeApp(config) { this.apps.push(config); },
    auth: Object.assign(() => auth, {
      GoogleAuthProvider: class { setCustomParameters() {} }
    })
  };
  const window = {};
  const sandbox = {
    window,
    localStorage: makeStorage(),
    sessionStorage: makeStorage(),
    document: {
      querySelector: () => null,
      createElement: () => ({ dataset: {} }),
      head: {
        appendChild(script) {
          calls.scripts.push(script.src);
          if (/firebase-auth-compat/.test(script.src)) window.firebase = firebase;
          Promise.resolve().then(() => script.onload());
        }
      }
    },
    fetch: async (url, options = {}) => {
      const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
      if (url === "/api/public-config") {
        return reply(200, { firebaseConfig: { apiKey: "AIzaFake", authDomain: "x.firebaseapp.com", projectId: "x", appId: "1:2:web:3" } });
      }
      if (url === "/api/csrf-token") return reply(200, { csrfToken: "csrf" });
      if (url === "/api/auth/firebase/session") {
        calls.exchanges.push(JSON.parse(options.body));
        return exchangeStatus === 200
          ? reply(200, { success: true, token: "clinic-session-token", patient: { id: "CW-1", email: "a@b.test" } })
          : reply(exchangeStatus, { error: "Firebase patient authentication could not be verified." });
      }
      return reply(404, {});
    },
    URL, Promise, JSON, Error
  };
  sandbox.window = Object.assign(window, sandbox);
  vm.runInNewContext(apiSource, sandbox);
  return { api: window.CareWellApi, calls, sandbox, auth };
}

const REDIRECT_FLAG = "carewell_google_redirect";

test("Google popup sign-in exchanges the Firebase token for a clinic session", async () => {
  const { api, calls, sandbox } = createBrowser();
  const result = await api.signInWithGoogle();
  assert.equal(result.patient.id, "CW-1");
  assert.equal(calls.popup, 1);
  assert.equal(calls.redirect, 0);
  assert.equal(calls.exchanges.length, 1);
  assert.equal(calls.exchanges[0].firebaseIdToken, "fake-firebase-id-token-for-tests");
  assert.equal(sandbox.localStorage.getItem("carewell_jwt_token"), "clinic-session-token");
  assert.ok(calls.scripts.every((src) => src.startsWith("https://www.gstatic.com/firebasejs/10.14.1/")), "SDK is pinned");
});

test("a blocked popup falls back to a full-page redirect and remembers it", async () => {
  for (const code of ["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"]) {
    const { api, calls, sandbox } = createBrowser({ popupError: Object.assign(new Error("blocked"), { code }) });
    const result = await api.signInWithGoogle();
    assert.deepEqual({ ...result }, { redirecting: true }, code);
    assert.equal(calls.redirect, 1, code);
    assert.equal(calls.exchanges.length, 0, "no session until the user returns from Google");
    assert.equal(sandbox.sessionStorage.getItem(REDIRECT_FLAG), "1", code);
  }
});

test("returning from the Google redirect finishes the sign-in exactly once", async () => {
  const { api, calls, sandbox } = createBrowser();
  sandbox.sessionStorage.setItem(REDIRECT_FLAG, "1");
  const result = await api.completeGoogleRedirect();
  assert.equal(result.patient.id, "CW-1");
  assert.equal(calls.getRedirectResult, 1);
  assert.equal(calls.exchanges.length, 1);
  assert.equal(sandbox.localStorage.getItem("carewell_jwt_token"), "clinic-session-token");
  assert.equal(sandbox.sessionStorage.getItem(REDIRECT_FLAG), null, "flag is cleared");

  // A reload must not replay the exchange.
  assert.equal(await api.completeGoogleRedirect(), null);
  assert.equal(calls.exchanges.length, 1);
});

test("page loads without a pending Google redirect do nothing (and do not load Firebase)", async () => {
  const { api, calls } = createBrowser();
  assert.equal(await api.completeGoogleRedirect(), null);
  assert.equal(calls.getRedirectResult, 0);
  assert.equal(calls.scripts.length, 0);
});

test("a redirect that returns no signed-in user is ignored without error", async () => {
  const { api, calls, sandbox } = createBrowser({ redirectUser: { user: null } });
  sandbox.sessionStorage.setItem(REDIRECT_FLAG, "1");
  assert.equal(await api.completeGoogleRedirect(), null);
  assert.equal(calls.exchanges.length, 0);
  assert.equal(sandbox.localStorage.getItem("carewell_jwt_token"), null);
});

test("a rejected server exchange signs out of Firebase and surfaces the error", async () => {
  const { api, calls, sandbox } = createBrowser({ exchangeStatus: 401 });
  sandbox.sessionStorage.setItem(REDIRECT_FLAG, "1");
  await assert.rejects(() => api.completeGoogleRedirect(), /could not be verified/);
  assert.equal(calls.signOut, 1);
  assert.equal(sandbox.localStorage.getItem("carewell_jwt_token"), null);
});

test("Google sign-in errors are shown in plain language", async () => {
  const cases = {
    "auth/popup-closed-by-user": /closed before it finished/,
    "auth/unauthorized-domain": /not allowed on this website address/,
    "auth/network-request-failed": /Network error/
  };
  for (const [code, message] of Object.entries(cases)) {
    const { api } = createBrowser({ popupError: Object.assign(new Error("raw firebase text"), { code }) });
    await assert.rejects(() => api.signInWithGoogle(), message, code);
  }
});
