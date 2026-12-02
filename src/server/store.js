"use strict";

/**
 * Durable storage for the clinic state in PostgreSQL (through Prisma).
 *
 * Enabled when DATABASE_URL is set. Without it the app keeps using the local JSON file,
 * which is fine for development but is wiped on Vercel (/tmp is per-instance and temporary).
 */

const STATE_ID = "main";

let client = null;
let tableReady = null;
let testStore = null;

let warned = false;
function warnOnce(message) {
  if (!warned) {
    warned = true;
    console.warn(message);
  }
}

/** The usable PostgreSQL connection string, or "" when the app should use the local JSON file. */
function databaseUrl() {
  // Tests must never reach a real database, whatever DATABASE_URL a developer has in .env.
  if (process.env.NODE_ENV === "test") return "";
  const url = String(process.env.DATABASE_URL || "").trim();
  if (!url) {
    if (process.env.VERCEL) {
      warnOnce("DATABASE_URL is not set: accounts and clinic data are kept in /tmp and will be lost between requests on Vercel.");
    }
    return "";
  }
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    warnOnce("DATABASE_URL is ignored: it must be a direct postgres:// or postgresql:// connection string (prisma+postgres:// URLs are not supported). Using the local JSON file instead.");
    return "";
  }
  return url;
}

function isEnabled() {
  return Boolean(testStore || databaseUrl());
}

function getClient() {
  if (!client) {
    const { PrismaClient } = require("@prisma/client");
    const { PrismaPg } = require("@prisma/adapter-pg");
    // Small pool: every serverless instance opens its own connections.
    const adapter = new PrismaPg({ connectionString: databaseUrl(), max: 3 });
    client = new PrismaClient({ adapter });
  }
  return client;
}

function ensureTable() {
  if (!tableReady) {
    tableReady = getClient()
      .$executeRawUnsafe(
        `CREATE TABLE IF NOT EXISTS "clinic_state" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "data" JSONB NOT NULL,
          "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`
      )
      .catch((error) => {
        tableReady = null; // retry on the next request
        throw error;
      });
  }
  return tableReady;
}

/** Returns the stored clinic state object, or null when nothing has been saved yet. */
async function loadState() {
  if (testStore) return testStore.loadState();
  await ensureTable();
  const row = await getClient().clinicState.findUnique({ where: { id: STATE_ID } });
  return row ? row.data : null;
}

async function saveState(data) {
  if (testStore) return testStore.saveState(data);
  await ensureTable();
  await getClient().clinicState.upsert({
    where: { id: STATE_ID },
    create: { id: STATE_ID, data },
    update: { data }
  });
}

/** Tests inject an in-memory store ({ loadState, saveState }); pass null to disable. */
function setStoreForTests(store) {
  testStore = store || null;
}

module.exports = { isEnabled, loadState, saveState, setStoreForTests };
