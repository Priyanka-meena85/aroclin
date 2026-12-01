"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { isDemoAuthEnabled } = require("../demo-auth");

test("enables demo auth for explicitly opted-in local development", () => {
  assert.equal(isDemoAuthEnabled({
    NODE_ENV: "development",
    DEMO_AUTH_ENABLED: "true"
  }), true);
});

test("enables demo auth only for the opted-in Vercel demo preview branch", () => {
  assert.equal(isDemoAuthEnabled({
    VERCEL: "1",
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "demo",
    DEMO_AUTH_ENABLED: "true"
  }), true);
});

test("rejects demo auth in production and on other preview branches", () => {
  assert.equal(isDemoAuthEnabled({
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "demo",
    DEMO_AUTH_ENABLED: "true"
  }), false);
  assert.equal(isDemoAuthEnabled({
    VERCEL: "1",
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "main",
    DEMO_AUTH_ENABLED: "true"
  }), false);
});

test("requires explicit opt-in in local development and Vercel Preview", () => {
  assert.equal(isDemoAuthEnabled({ NODE_ENV: "development" }), false);
  assert.equal(isDemoAuthEnabled({
    VERCEL: "1",
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "demo"
  }), false);
});
