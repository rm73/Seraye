import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_PHOTOGRAPHERS, normalizePhotographers } from "../src/schedule.js";
import { mergeSerayeDemoClientBooking } from "../src/demoClient.js";
import { mergeSerayePhotographerAccount } from "./defaultPhotographer.mjs";

const emptyState = () => ({
  bookings: [],
  blocks: [],
  photographers: DEFAULT_PHOTOGRAPHERS.map((item) => ({ ...item })),
  mocks: [],
  feedback: [],
  revisions: {},
  bookingArchives: {},
  centralDriveUrl: "",
  adminInbox: [],
  workflow: {},
  paymentLedger: {},
});

function normalizeState(parsed) {
  return {
    bookings: Array.isArray(parsed?.bookings) ? parsed.bookings : [],
    blocks: Array.isArray(parsed?.blocks) ? parsed.blocks : [],
    photographers: normalizePhotographers(parsed?.photographers),
    mocks: Array.isArray(parsed?.mocks) ? parsed.mocks : [],
    feedback: Array.isArray(parsed?.feedback) ? parsed.feedback : [],
    accounts: Array.isArray(parsed?.accounts) ? parsed.accounts : [],
    progress: parsed?.progress && typeof parsed.progress === "object" ? parsed.progress : {},
    revisions: parsed?.revisions && typeof parsed.revisions === "object" ? parsed.revisions : {},
    bookingArchives: parsed?.bookingArchives && typeof parsed.bookingArchives === "object" ? parsed.bookingArchives : {},
    centralDriveUrl: typeof parsed?.centralDriveUrl === "string" ? parsed.centralDriveUrl : "",
    adminInbox: Array.isArray(parsed?.adminInbox) ? parsed.adminInbox : [],
    edits: parsed?.edits && typeof parsed.edits === "object" ? parsed.edits : {},
    workflow: parsed?.workflow && typeof parsed.workflow === "object" ? parsed.workflow : {},
    paymentLedger: parsed?.paymentLedger && typeof parsed.paymentLedger === "object" ? parsed.paymentLedger : {},
  };
}

function bookingsFile() {
  return process.env.BOOKINGS_PATH || path.join(process.cwd(), "data", "bookings.json");
}

function redisCredentials() {
  const urlKey = Object.keys(process.env).find(
    (key) => process.env[key] && /(?:^|_)(?:KV_REST_API_URL|UPSTASH_REDIS_REST_URL)$/.test(key),
  );
  if (!urlKey) return null;
  const tokenKey = urlKey.endsWith("KV_REST_API_URL")
    ? urlKey.replace(/KV_REST_API_URL$/, "KV_REST_API_TOKEN")
    : urlKey.replace(/UPSTASH_REDIS_REST_URL$/, "UPSTASH_REDIS_REST_TOKEN");
  const token = process.env[tokenKey];
  if (!token) return null;
  return { url: process.env[urlKey], token };
}

async function kvCommand(command) {
  const redis = redisCredentials();
  const response = await fetch(redis.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${redis.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });
  if (!response.ok) throw new Error("Penyimpanan Redis gagal diakses.");
  const payload = await response.json();
  if (payload.error) throw new Error("Penyimpanan Redis gagal diakses.");
  return payload.result;
}

async function readKv() {
  const result = await kvCommand(["GET", "seraye-schedule"]);
  if (!result) return emptyState();
  return normalizeState(JSON.parse(result));
}

async function writeKv(state) {
  await kvCommand(["SET", "seraye-schedule", JSON.stringify(state)]);
}

async function readFileState() {
  try {
    const raw = await readFile(bookingsFile(), "utf8");
    return normalizeState(JSON.parse(raw));
  } catch (error) {
    if (error.code === "ENOENT") return emptyState();
    throw error;
  }
}

async function writeFileState(state) {
  const file = bookingsFile();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(state, null, 2));
}

function storageUnavailable() {
  const failure = new Error("Data belum tersimpan karena penyimpanan server belum terhubung.");
  failure.status = 503;
  return failure;
}

export function storageInfo() {
  if (redisCredentials()) return { storage: "redis", persistent: true };
  if (process.env.VERCEL) return { storage: "file", persistent: false };
  return { storage: "file", persistent: true };
}

async function loadState() {
  if (redisCredentials()) return readKv();
  if (process.env.VERCEL) return emptyState();
  return readFileState();
}

function canPersist() {
  if (redisCredentials()) return true;
  if (process.env.VERCEL) return false;
  return true;
}

export async function readState() {
  const state = await loadState();
  let merged = mergeSerayePhotographerAccount(state);
  merged = mergeSerayeDemoClientBooking(merged);
  if (merged === state) return state;
  if (canPersist()) await writeState(merged);
  return merged;
}

export async function writeState(state) {
  if (redisCredentials()) {
    await writeKv(state);
    return;
  }
  if (process.env.VERCEL) throw storageUnavailable();
  try {
    await writeFileState(state);
  } catch (error) {
    if (error.code === "EROFS" || error.code === "EPERM" || error.code === "EACCES" || error.code === "ENOENT") {
      throw storageUnavailable();
    }
    throw error;
  }
}

let queue = Promise.resolve();

export function updateState(mutator) {
  const run = queue.then(async () => {
    const current = await readState();
    const next = await mutator(current);
    await writeState(next);
    return next;
  });
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
