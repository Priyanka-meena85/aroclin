"use strict";

function isDemoPreviewDeployment(env = process.env) {
  return Boolean(env.VERCEL)
    && env.VERCEL_ENV === "preview"
    && env.VERCEL_GIT_COMMIT_REF === "demo";
}

function isDemoAuthEnabled(env = process.env) {
  if (env.DEMO_AUTH_ENABLED !== "true") return false;
  if (env.VERCEL) return isDemoPreviewDeployment(env);
  return env.NODE_ENV === "development";
}

module.exports = { isDemoAuthEnabled, isDemoPreviewDeployment };
