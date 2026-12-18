import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  buildMockId,
  clampBookingFee,
  formatWhatsapp,
  isActiveWhatsApp,
  isGoogleMapsLink,
  makeAccessCode,
  phoneKey,
  sameCode,
} from "../src/booking.js";
import { isSerayeDemoClientPhone } from "../src/demoClient.js";
import { packages } from "../src/data.js";
import {
  addMinutes,
  firstFreePhotographer,
  normalizePhotographers,
  normalizeTime,
  packageMinutes,
  photographerIds,
  slotStatus,
  takenPhotographers,
} from "../src/schedule.js";
import { DRIVE_FOLDER_URL } from "../src/accountData.js";
import { drivePhotoSrc, drivePhotos } from "../src/accountData.js";
import { bookingSnapshot } from "../src/bookingMeta.js";
import { applyClientPicks, emptyWorkflowEntry, workflowEntry } from "../src/orderFlow.js";
import { normalizeStage } from "../src/workflow.js";
import {
  applyPaymentAutomation,
  paymentMap,
  reviewSubmission,
  sanitizeBookingForClient,
  submitDp,
  submitSettlementWithProof,
} from "./paymentLedger.mjs";
import { ledgerFor } from "../src/payments.js";
import { mimeFromName, readProofFile } from "./paymentProofs.mjs";
import { readState, storageInfo, updateState } from "./store.mjs";

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_REVISION_ROUNDS = 3;

function defaultCentralDrive(state) {
  return cleanText(state?.centralDriveUrl, 400) || DRIVE_FOLDER_URL;
}

function pushArchive(state, existing) {
  if (!existing) return state;
  const archives = { ...(state.bookingArchives || {}) };
  const list = Array.isArray(archives[existing.id]) ? archives[existing.id].slice() : [];
  list.push({ at: new Date().toISOString(), booking: { ...existing } });
  archives[existing.id] = list.slice(-30);
  return { ...state, bookingArchives: archives };
}

function pushInbox(state, entry) {
  const inbox = Array.isArray(state.adminInbox) ? state.adminInbox.slice() : [];
  inbox.unshift({ id: `in-${Date.now()}`, at: new Date().toISOString(), ...entry });
  return { ...state, adminInbox: inbox.slice(0, 100) };
}

function readFlow(state, bookingId) {
  return workflowEntry(state.workflow, bookingId);
}

function writeFlow(state, bookingId, patch) {
  const workflow = { ...(state.workflow || {}) };
  const current = readFlow(state, bookingId);
  workflow[bookingId] = {
    ...current,
    ...patch,
    marks: patch.marks ? { ...current.marks, ...patch.marks } : current.marks,
    history: patch.history ? patch.history : current.history,
  };
  return { ...state, workflow };
}

function appendFlowHistory(state, bookingId, stage, by, note = "") {
  const flow = readFlow(state, bookingId);
  const entry = { stage: normalizeStage(stage), at: new Date().toISOString(), by, note: String(note || "").trim() };
  return writeFlow(state, bookingId, { history: flow.history.concat(entry) });
}

function setProgress(state, bookingId, stage, by = "admin", note = "") {
  const next = normalizeStage(stage);
  let patched = appendFlowHistory(state, bookingId, next, by, note);
  return {
    ...patched,
    progress: { ...(patched.progress || {}), [bookingId]: next },
  };
}

function adminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") return "";
  return "seraye-admin";
}

function adminLinkKey() {
  if (process.env.ADMIN_LINK_KEY) return process.env.ADMIN_LINK_KEY;
  return "seraye-admin";
}

function tokenSecret() {
  return process.env.ADMIN_SECRET || adminPassword() || "seraye-dev-secret";
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

function readBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === "string") {
    if (!req.body) return Promise.resolve({});
    try {
      return Promise.resolve(JSON.parse(req.body));
    } catch {
      return Promise.reject(Object.assign(new Error("Format data tidak dikenali."), { status: 400 }));
    }
  }
  return new Promise((resolve, reject) => {
    if (req.readableEnded) {
      resolve({});
      return;
    }
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 100_000) {
        reject(Object.assign(new Error("Data terlalu besar."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Format data tidak dikenali."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function signToken(extra = {}) {
  const payload = Buffer.from(
    JSON.stringify({ role: "admin", ...extra, exp: Date.now() + TOKEN_TTL_MS, nonce: randomBytes(8).toString("hex") }),
  ).toString("base64url");
  const signature = createHmac("sha256", tokenSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function readToken(req) {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1] || "";
  if (!token || !token.includes(".")) return null;
  const [payload, signature] = token.split(".");
  const expected = createHmac("sha256", tokenSecret()).update(payload).digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data?.exp || data.exp <= Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function isAdmin(req) {
  return readToken(req)?.role === "admin";
}

function cleanText(value, max) {
  return String(value || "").trim().slice(0, max);
}

function makeBookingId(date, startTime, code) {
  const [year, month, day] = date.split("-");
  const start = normalizeTime(startTime).slice(0, 5).replace(":", "");
  return `${day}${month}${year}${start}${code}`;
}

function findClientBooking(bookings, phone, bookingIdOrCode) {
  const key = phoneKey(phone);
  const code = cleanText(bookingIdOrCode, 40).toUpperCase();
  if (!key || !code) return null;
  return (
    (bookings || []).find((item) => {
      if (phoneKey(item.whatsapp) !== key) return false;
      if (String(item.id).toUpperCase() === code) return true;
      return sameCode(item.accessCode, code);
    }) || null
  );
}

function findPackage(packageId) {
  return packages.find((item) => item.id === packageId);
}

function publicSchedule(state) {
  return {
    bookings: state.bookings.map((booking) => ({
      id: booking.id,
      date: booking.date,
      startTime: booking.startTime,
      endTime: booking.endTime,
      photographer: booking.photographer || "",
    })),
    blocks: state.blocks,
    capacity: photographerIds(state.photographers).length,
    ...storageInfo(),
  };
}

function paymentStatusValue(value, fallback = "belum") {
  if (value === "pelunasan" || value === "dp" || value === "belum") return value;
  return fallback;
}

function buildRecord(input, existing) {
  const selected = findPackage(input.packageId);
  if (!selected) {
    throw Object.assign(new Error("Paket tidak dikenali."), { status: 400 });
  }
  const date = cleanText(input.date, 10);
  const startTime = normalizeTime(input.startTime);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !startTime) {
    throw Object.assign(new Error("Tanggal atau jam belum lengkap."), { status: 400 });
  }
  const name = cleanText(input.name, 80);
  const whatsapp = formatWhatsapp(cleanText(input.whatsapp, 20));
  const location = cleanText(input.location, 160);
  if (location.length < 3) {
    throw Object.assign(new Error("Lokasi titik temu wajib diisi."), { status: 400 });
  }
  if (name.length < 3) {
    throw Object.assign(new Error("Nama lengkap minimal 3 karakter."), { status: 400 });
  }
  if (!isActiveWhatsApp(whatsapp)) {
    throw Object.assign(
      new Error("Nomor WhatsApp belum valid. Pakai format 08… atau 628… (10–15 digit)."),
      { status: 400 },
    );
  }
  const muaMap = cleanText(input.muaMap, 300);
  const includeMua = Boolean(input.includeMua);
  if (includeMua && !isGoogleMapsLink(muaMap)) {
    throw Object.assign(
      new Error("Tautan Google Maps harus berisi link Google, contoh https://maps.app.goo.gl/"),
      { status: 400 },
    );
  }
  return {
    id: cleanText(input.id, 40) || existing?.id || makeBookingId(date, startTime, selected.code),
    name,
    whatsapp,
    date,
    startTime,
    endTime: addMinutes(startTime, packageMinutes(selected)),
    packageId: selected.id,
    packageName: selected.name,
    packageCode: selected.code,
    minutes: packageMinutes(selected),
    location,
    notes: cleanText(input.notes, 500),
    extraPhotos: Math.max(0, Number(input.extraPhotos) || 0),
    includeMua,
    makeupDate: cleanText(input.makeupDate, 10),
    makeupTime: normalizeTime(input.makeupTime),
    hairStyle: cleanText(input.hairStyle, 20),
    muaAddress: cleanText(input.muaAddress, 240),
    muaMap,
    totalPrice: Number(input.totalPrice) || selected.price,
    bookingFee: Number(input.bookingFee) || 100000,
    paymentStatus: paymentStatusValue(
      input.paymentStatus,
      existing?.paymentStatus || (input.paymentProofName ? "dp" : "belum"),
    ),
    accessCode: existing?.accessCode || makeAccessCode(),
    driveUrl: cleanText(input.driveUrl, 400) || existing?.driveUrl || "",
    photographer: existing?.photographer || "",
    sortOrder: Number.isFinite(Number(input.sortOrder))
      ? Number(input.sortOrder)
      : Number(existing?.sortOrder) || Date.now(),
    source: existing?.source || (input.source === "copy" ? "copy" : input.source === "admin" || input.source === "mock" ? "admin" : "whatsapp"),
    createdAt: existing?.createdAt || new Date().toISOString(),
  };
}

function assertSlot(state, record) {
  const status = slotStatus({
    bookings: state.bookings,
    blocks: state.blocks,
    date: record.date,
    start: record.startTime,
    end: record.endTime,
    ignoreId: record.id,
    photographers: state.photographers,
  });
  if (!status.ok) throw Object.assign(new Error(status.message), { status: 409 });
}

function assignPhotographer(state, record, requested, auto) {
  const ids = photographerIds(state.photographers);
  const taken = takenPhotographers(state.bookings, record.date, record.startTime, record.endTime, record.id);
  if (!auto) {
    if (!requested) return "";
    if (!ids.includes(requested)) {
      throw Object.assign(new Error("Fotografer tidak dikenali."), { status: 400 });
    }
    if (taken.has(requested)) {
      throw Object.assign(new Error(`Fotografer ${requested} sudah ada sesi di jam ini.`), { status: 409 });
    }
    return requested;
  }
  if (record.photographer && !taken.has(record.photographer)) return record.photographer;
  return firstFreePhotographer(state.bookings, record.date, record.startTime, record.endTime, record.id, state.photographers);
}

function buildMock(input, existing) {
  const name = cleanText(input.name, 80);
  const whatsapp = formatWhatsapp(cleanText(input.whatsapp, 20));
  if (name.length < 3) {
    throw Object.assign(new Error("Nama lengkap minimal 3 karakter."), { status: 400 });
  }
  if (!isActiveWhatsApp(whatsapp)) {
    throw Object.assign(
      new Error("Nomor WhatsApp belum valid. Pakai format 08… atau 628… (10–15 digit)."),
      { status: 400 },
    );
  }
  const selected = findPackage(input.packageId) || packages[0];
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || "")) ? input.date : "";
  const startTime = normalizeTime(input.startTime);
  const id = buildMockId({ date, startTime, packageName: selected.name });
  if (!id) {
    throw Object.assign(new Error("Tanggal dan jam mulai wajib diisi untuk ID mock."), { status: 400 });
  }
  return {
    id,
    name,
    whatsapp,
    packageId: selected.id,
    packageName: selected.name,
    location: cleanText(input.location, 160),
    notes: cleanText(input.notes, 500),
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || "")) ? input.date : "",
    startTime: normalizeTime(input.startTime),
    extraPhotos: Math.max(0, Number(input.extraPhotos) || 0),
    makeupDate: cleanText(input.makeupDate, 10),
    makeupTime: normalizeTime(input.makeupTime),
    hairStyle: cleanText(input.hairStyle, 20),
    muaAddress: cleanText(input.muaAddress, 240),
    muaMap: cleanText(input.muaMap, 300),
    createdAt: existing?.createdAt || new Date().toISOString(),
  };
}

function saveBooking(state, record) {
  const index = state.bookings.findIndex((item) => item.id === record.id);
  const bookings = state.bookings.slice();
  if (index >= 0) bookings[index] = record;
  else bookings.push(record);
  return { ...state, bookings };
}

async function handleAuth(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const body = await readBody(req);
  const password = adminPassword();
  const linkKey = adminLinkKey();
  const passwordOk = password && cleanText(body.password, 200) === password;
  const linkOk = linkKey && cleanText(body.key, 200) === linkKey;
  if (!password && !linkKey) {
    return send(res, 503, { message: "Kata sandi admin belum diatur di server." });
  }
  if (!passwordOk && !linkOk) return send(res, 401, { message: "Kata sandi admin salah." });
  return send(res, 200, { token: signToken() });
}

async function handleAvailability(req, res) {
  if (req.method !== "GET") return send(res, 405, { message: "Metode tidak didukung." });
  const state = await readState();
  return send(res, 200, publicSchedule(state));
}

async function handleClientBooking(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const body = await readBody(req);
  const next = await updateState((state) => {
    const existing = state.bookings.find((item) => item.id === cleanText(body.id, 40));
    const record = buildRecord(body, existing);
    assertSlot(state, record);
    record.photographer = assignPhotographer(state, record, "", true);
    const withBooking = saveBooking(state, record);
    return {
      ...withBooking,
      progress: { ...(withBooking.progress || {}), [record.id]: 1 },
    };
  });
  const saved = next.bookings.find((item) => item.id === cleanText(body.id, 40));
  return send(res, 200, { booking: saved, progress: next.progress });
}

async function handleAdminSchedule(req, res) {
  if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
  if (req.method !== "GET") return send(res, 405, { message: "Metode tidak didukung." });
  const state = await updateState((current) => applyPaymentAutomation(current));
  return send(res, 200, {
    ...state,
    centralDriveUrl: defaultCentralDrive(state),
    workflow: state.workflow || {},
    paymentLedger: paymentMap(state),
    ...storageInfo(),
  });
}

async function handleAdminBookings(req, res) {
  if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method === "POST" || req.method === "PUT") {
    const body = await readBody(req);
    let savedId = "";
    const next = await updateState((state) => {
      const existing = state.bookings.find((item) => item.id === cleanText(body.id, 40));
      if (req.method === "PUT" && !existing) {
        throw Object.assign(new Error("Booking tidak ditemukan."), { status: 404 });
      }
      const record = buildRecord({ ...body, source: "admin" }, existing);
      if (!existing && state.bookings.some((item) => item.id === record.id)) {
        record.id = `${record.id}-${Date.now().toString(36).slice(-3)}`;
      }
      assertSlot(state, record);
      record.photographer = assignPhotographer(state, record, cleanText(body.photographer, 8).toUpperCase(), false);
      record.source = existing?.source || "admin";
      savedId = record.id;
      let base = state;
      if (existing && bookingSnapshot(existing) !== bookingSnapshot(record)) {
        base = pushArchive(state, existing);
      }
      const withBooking = saveBooking(base, record);
      const mockId = cleanText(body.mockId, 40);
      if (!mockId) return withBooking;
      return {
        ...withBooking,
        mocks: (withBooking.mocks || []).filter((item) => item.id !== mockId),
      };
    });
    const saved = next.bookings.find((item) => item.id === savedId);
    return send(res, 200, {
      booking: saved,
      bookings: next.bookings,
      blocks: next.blocks,
      photographers: next.photographers,
      mocks: next.mocks,
    });
  }
  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    const next = await updateState((state) => ({
      ...state,
      bookings: state.bookings.filter((item) => item.id !== id),
    }));
    return send(res, 200, { bookings: next.bookings, blocks: next.blocks });
  }
  return send(res, 405, { message: "Metode tidak didukung." });
}

async function handleAdminBlocks(req, res) {
  if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method === "POST") {
    const body = await readBody(req);
    const startDate = cleanText(body.startDate, 10);
    const endDate = cleanText(body.endDate || body.startDate, 10);
    const startTime = normalizeTime(body.startTime);
    const endTime = normalizeTime(body.endTime);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
      return send(res, 400, { message: "Rentang tanggal blokir belum benar." });
    }
    if ((startTime && !endTime) || (!startTime && endTime)) {
      return send(res, 400, { message: "Isi jam mulai dan jam selesai, atau kosongkan keduanya untuk menutup seharian." });
    }
    if (startTime && endTime && `${startDate}T${startTime}` >= `${endDate}T${endTime}`) {
      return send(res, 400, { message: "Jam selesai harus setelah jam mulai." });
    }
    const block = {
      id: `blk${Date.now().toString(36)}`,
      startDate,
      endDate,
      startTime,
      endTime,
      reason: cleanText(body.reason, 120) || "Ditutup admin",
    };
    const next = await updateState((state) => ({ ...state, blocks: state.blocks.concat(block) }));
    return send(res, 200, { blocks: next.blocks, bookings: next.bookings });
  }
  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    const next = await updateState((state) => ({
      ...state,
      blocks: state.blocks.filter((item) => item.id !== id),
    }));
    return send(res, 200, { blocks: next.blocks, bookings: next.bookings });
  }
  return send(res, 405, { message: "Metode tidak didukung." });
}

async function handleAdminPhotographers(req, res) {
  if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method === "POST" || req.method === "PUT") {
    const body = await readBody(req);
    const phone = cleanText(body.phone, 20);
    if (!isActiveWhatsApp(phone)) {
      return send(res, 400, { message: "Nomor WhatsApp belum valid. Pakai format 08… atau 628… (10–15 digit)." });
    }
    let savedId = "";
    const next = await updateState((state) => {
      const current = normalizePhotographers(state.photographers);
      const requestedId = cleanText(body.id, 8).toUpperCase();
      if (req.method === "PUT") {
        const index = current.findIndex((item) => item.id === requestedId);
        if (index < 0) throw Object.assign(new Error("Fotografer tidak ditemukan."), { status: 404 });
        current[index] = {
          id: requestedId,
          name: cleanText(body.name, 80) || current[index].name,
          phone,
          notes: cleanText(body.notes, 240),
        };
        savedId = requestedId;
        return { ...state, photographers: current };
      }
      let id = requestedId;
      if (!id) {
        const used = new Set(current.map((item) => item.id));
        id = "A";
        while (used.has(id)) {
          id = String.fromCharCode(id.charCodeAt(0) + 1);
          if (id > "Z") throw Object.assign(new Error("Slot ID fotografer A–Z sudah penuh."), { status: 409 });
        }
      }
      if (current.some((item) => item.id === id)) {
        throw Object.assign(new Error("ID fotografer sudah dipakai."), { status: 409 });
      }
      savedId = id;
      return {
        ...state,
        photographers: current.concat({
          id,
          name: cleanText(body.name, 80) || `Fotografer ${id}`,
          phone,
          notes: cleanText(body.notes, 240),
        }),
      };
    });
    return send(res, 200, {
      photographer: next.photographers.find((item) => item.id === savedId) || null,
      photographers: next.photographers,
      bookings: next.bookings,
      blocks: next.blocks,
      mocks: next.mocks,
    });
  }
  if (req.method === "DELETE") {
    const id = cleanText(url.searchParams.get("id"), 8).toUpperCase();
    const next = await updateState((state) => {
      const current = normalizePhotographers(state.photographers);
      if (current.length <= 1) {
        throw Object.assign(new Error("Minimal satu fotografer harus tetap ada."), { status: 400 });
      }
      if (!current.some((item) => item.id === id)) {
        throw Object.assign(new Error("Fotografer tidak ditemukan."), { status: 404 });
      }
      return {
        ...state,
        photographers: current.filter((item) => item.id !== id),
        bookings: state.bookings.map((booking) =>
          booking.photographer === id ? { ...booking, photographer: "" } : booking,
        ),
      };
    });
    return send(res, 200, { photographers: next.photographers, bookings: next.bookings, blocks: next.blocks, mocks: next.mocks });
  }
  return send(res, 405, { message: "Metode tidak didukung." });
}

async function handleAdminMocks(req, res) {
  if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method === "POST" || req.method === "PUT") {
    const body = await readBody(req);
    let savedId = "";
    const next = await updateState((state) => {
      const mocks = Array.isArray(state.mocks) ? state.mocks.slice() : [];
      const existing = mocks.find((item) => item.id === cleanText(body.id, 40));
      if (req.method === "PUT" && !existing) {
        throw Object.assign(new Error("Mock customer tidak ditemukan."), { status: 404 });
      }
      const record = buildMock(body, existing);
      savedId = record.id;
      const withoutPrevious = existing ? mocks.filter((item) => item.id !== existing.id) : mocks;
      if (withoutPrevious.some((item) => item.id === record.id)) {
        throw Object.assign(new Error("ID mock sudah dipakai untuk tanggal, jam, dan paket ini."), { status: 409 });
      }
      return { ...state, mocks: withoutPrevious.concat(record) };
    });
    return send(res, 200, {
      mock: next.mocks.find((item) => item.id === savedId),
      mocks: next.mocks,
      bookings: next.bookings,
      blocks: next.blocks,
      photographers: next.photographers,
    });
  }
  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    const next = await updateState((state) => ({
      ...state,
      mocks: (state.mocks || []).filter((item) => item.id !== id),
    }));
    return send(res, 200, {
      mocks: next.mocks,
      bookings: next.bookings,
      blocks: next.blocks,
      photographers: next.photographers,
    });
  }
  return send(res, 405, { message: "Metode tidak didukung." });
}

function maskClientName(name) {
  const text = cleanText(name, 80);
  if (!text) return "";
  return `${Array.from(text)[0]}***`;
}

function publicFeedback(item) {
  return {
    id: item.id,
    service: item.service,
    website: item.website,
    message: item.message || "",
    packageName: item.packageName || "",
    name: maskClientName(item.name),
    createdAt: item.createdAt,
    featured: true,
  };
}

async function handleFeedback(req, res) {
  if (req.method === "GET") {
    const state = await readState();
    const feedback = (state.feedback || []).filter((item) => item.featured).map(publicFeedback);
    return send(res, 200, { feedback });
  }
  if (req.method === "PUT") {
    if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
    const body = await readBody(req);
    const id = cleanText(body.id, 40);
    const next = await updateState((state) => ({
      ...state,
      feedback: (state.feedback || []).map((item) => (item.id === id ? { ...item, featured: Boolean(body.featured) } : item)),
    }));
    return send(res, 200, { feedback: next.feedback });
  }
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const body = await readBody(req);
  const service = Number(body.service);
  const website = Number(body.website);
  if (service < 1 || service > 5 || website < 1 || website > 5) {
    return send(res, 400, { message: "Pilih bintang untuk Seraye Moments dan untuk website seraye." });
  }
  const entry = {
    id: `fb${Date.now().toString(36)}`,
    service,
    website,
    message: cleanText(body.message, 1000),
    name: cleanText(body.name, 80),
    packageName: cleanText(body.packageName, 80),
    featured: false,
    createdAt: new Date().toISOString(),
  };
  const next = await updateState((state) => ({
    ...state,
    feedback: [entry, ...(Array.isArray(state.feedback) ? state.feedback : [])],
  }));
  return send(res, 200, { feedback: entry, feedbackList: next.feedback });
}

function cleanAccount(item) {
  const role = ["client", "photographer", "admin"].includes(item?.role) ? item.role : "client";
  return {
    id: cleanText(item?.id, 40),
    name: cleanText(item?.name, 80),
    role,
    phone: cleanText(item?.phone, 20),
    password: cleanText(item?.password, 80),
    lastLoginAt: cleanText(item?.lastLoginAt, 40),
    online: false,
    locked: Boolean(item?.locked),
    photographerId: cleanText(item?.photographerId, 8).toUpperCase(),
  };
}

async function handleAdminAccounts(req, res) {
  if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
  if (req.method !== "PUT" && req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const body = await readBody(req);
  if (!Array.isArray(body.accounts)) return send(res, 400, { message: "Daftar akun tidak valid." });
  const accounts = body.accounts.map(cleanAccount).filter((item) => item.id && item.name && item.phone);
  const next = await updateState((state) => ({ ...state, accounts }));
  return send(res, 200, { accounts: next.accounts });
}

async function handleStaffLogin(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const body = await readBody(req);
  const phone = phoneKey(body.phone);
  const password = cleanText(body.password, 80);
  const state = await readState();
  const account = (state.accounts || []).find((item) => phoneKey(item.phone) === phone);
  if (!account) return send(res, 404, { message: "Akun tidak ditemukan." });
  if (account.password !== password) return send(res, 401, { message: "Kata sandi tidak sesuai." });
  if (account.role === "admin") {
    return send(res, 403, { message: "Akun pengelola masuk lewat halaman admin." });
  }
  const now = new Date().toISOString();
  await updateState((current) => ({
    ...current,
    accounts: (current.accounts || []).map((item) => (
      item.id === account.id ? { ...item, lastLoginAt: now } : item
    )),
  }));
  if (account.role === "photographer") {
    return send(res, 200, {
      role: "photographer",
      name: account.name,
      photographerId: account.photographerId,
      token: signToken({ role: "photographer", photographerId: account.photographerId, accountId: account.id }),
    });
  }
  return send(res, 200, { role: "client", name: account.name });
}

function photographerBooking(booking) {
  return {
    id: booking.id,
    name: booking.name,
    date: booking.date,
    startTime: booking.startTime,
    endTime: booking.endTime,
    packageId: booking.packageId,
    packageName: booking.packageName,
    location: booking.location,
    notes: booking.notes,
    extraPhotos: booking.extraPhotos,
    editedPhotos: Number(booking.editedPhotos) || 0,
    includeMua: booking.includeMua,
    makeupDate: booking.makeupDate,
    makeupTime: booking.makeupTime,
    photographer: booking.photographer,
    createdAt: booking.createdAt,
    sortOrder: booking.sortOrder,
    driveUrl: booking.driveUrl || "",
    photos: Array.isArray(booking.photos)
      ? booking.photos.slice(0, 80).map((photo) => ({
        id: cleanText(photo?.id, 80),
        src: cleanText(photo?.src, 2000),
        name: cleanText(photo?.name, 120),
        note: cleanText(photo?.note, 400),
      })).filter((photo) => photo.id)
      : [],
  };
}

const clientAttempts = new Map();

function ensureClientAccount(state, phone, name) {
  const key = phoneKey(phone);
  const accounts = Array.isArray(state.accounts) ? state.accounts.slice() : [];
  if (accounts.some((item) => item.role === "client" && phoneKey(item.phone) === key)) return state;
  const digits = key.startsWith("62") ? `0${key.slice(2)}` : phone;
  accounts.push({
    id: `client-${key}`,
    role: "client",
    name: cleanText(name, 120) || "Klien Seraye",
    phone: digits,
    createdAt: new Date().toISOString(),
  });
  return { ...state, accounts };
}

async function handleClientLogin(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const body = await readBody(req);
  const phone = phoneKey(body.phone);
  const bookingId = cleanText(body.bookingId || body.code, 40).toUpperCase();
  const bucket = clientAttempts.get(phone) || { n: 0, until: 0 };
  const demoLogin = isSerayeDemoClientPhone(phone);
  if (!demoLogin && Date.now() < bucket.until) {
    return send(res, 429, { message: "Terlalu banyak percobaan. Coba lagi beberapa menit lagi." });
  }
  const state = await readState();
  const booking = findClientBooking(state.bookings, phone, bookingId);
  if (!booking) {
    if (!demoLogin) {
      bucket.n += 1;
      if (bucket.n >= 5) {
        bucket.until = Date.now() + 10 * 60 * 1000;
        bucket.n = 0;
      }
      clientAttempts.set(phone, bucket);
    }
    return send(res, 401, { message: "Nomor WhatsApp atau ID Pemesanan tidak cocok." });
  }
  clientAttempts.delete(phone);
  return send(res, 200, {
    name: booking.name,
    bookingId: booking.id,
    token: signToken({ role: "client", bookingId: booking.id, phone }),
  });
}

async function handleClientDp(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const token = readToken(req);
  if (token?.role !== "client" || !token.phone) return send(res, 401, { message: "Sesi klien berakhir. Masuk lagi." });
  const body = await readBody(req);
  const bookingId = cleanText(body.bookingId || token.bookingId, 40);
  let savedId = "";
  const next = await updateState(async (state) => {
    const booking = (state.bookings || []).find((item) => item.id === bookingId && phoneKey(item.whatsapp) === token.phone);
    if (!booking) throw Object.assign(new Error("Booking tidak ditemukan."), { status: 404 });
    savedId = booking.id;
    let patched = await submitDp(state, booking, body, packages);
    patched = ensureClientAccount(patched, booking.whatsapp, booking.name);
    return patched;
  });
  const booking = next.bookings.find((item) => item.id === savedId);
  const payload = sanitizeBookingForClient(next, booking);
  return send(res, 200, { ...payload, stage: Number(next.progress?.[savedId]) || 1 });
}

async function handleClientSettlement(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const token = readToken(req);
  if (token?.role !== "client" || !token.phone) return send(res, 401, { message: "Sesi klien berakhir. Masuk lagi." });
  const body = await readBody(req);
  const bookingId = cleanText(body.bookingId || token.bookingId, 40);
  let savedId = "";
  const next = await updateState(async (state) => {
    const booking = (state.bookings || []).find((item) => item.id === bookingId && phoneKey(item.whatsapp) === token.phone);
    if (!booking) throw Object.assign(new Error("Booking tidak ditemukan."), { status: 404 });
    savedId = booking.id;
    return submitSettlementWithProof(state, booking, body);
  });
  const booking = next.bookings.find((item) => item.id === savedId);
  return send(res, 200, { ...sanitizeBookingForClient(next, booking), stage: Number(next.progress?.[savedId]) || 1 });
}

async function handleClientBookings(req, res) {
  const token = readToken(req);
  if (token?.role !== "client" || !token.phone) return send(res, 401, { message: "Sesi klien berakhir. Masuk lagi." });
  if (req.method !== "GET") return send(res, 405, { message: "Metode tidak didukung." });
  const state = await updateState((current) => applyPaymentAutomation(current));
  const progress = state.progress || {};
  const bookings = (state.bookings || [])
    .filter((item) => phoneKey(item.whatsapp) === token.phone)
    .map((item) => {
      const stage = Number(progress[item.id]) || 1;
      const payload = sanitizeBookingForClient(state, item);
      if (stage < 9) delete payload.booking.driveUrl;
      return { ...payload, stage };
    })
    .sort((a, b) => String(b.booking.date).localeCompare(String(a.booking.date)));
  return send(res, 200, {
    bookings,
    activeId: token.bookingId,
    revisions: state.revisions || {},
    workflow: state.workflow || {},
    progress: state.progress || {},
    paymentLedger: paymentMap(state),
  });
}

async function handleClientSession(req, res) {
  const token = readToken(req);
  if (token?.role !== "client" || !token.bookingId) return send(res, 401, { message: "Sesi klien berakhir. Masuk lagi." });
  if (req.method !== "GET") return send(res, 405, { message: "Metode tidak didukung." });
  const state = await updateState((current) => applyPaymentAutomation(current));
  const booking = (state.bookings || []).find((item) => item.id === token.bookingId && phoneKey(item.whatsapp) === token.phone);
  if (!booking) return send(res, 404, { message: "Booking tidak ditemukan." });
  const stage = Number(state.progress?.[booking.id]) || 1;
  const payload = sanitizeBookingForClient(state, booking);
  if (stage < 9) delete payload.booking.driveUrl;
  return send(res, 200, { ...payload, stage });
}

async function handleAdminPaymentReview(req, res) {
  if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const body = await readBody(req);
  const bookingId = cleanText(body.bookingId, 40);
  const submissionId = cleanText(body.submissionId, 40);
  const action = cleanText(body.action, 20);
  const reason = cleanText(body.reason, 400);
  const next = await updateState((state) => reviewSubmission(state, bookingId, submissionId, action, reason, "admin"));
  return send(res, 200, {
    paymentLedger: paymentMap(next),
    booking: next.bookings.find((item) => item.id === bookingId) || null,
  });
}

async function handlePaymentProof(req, res) {
  if (req.method !== "GET") return send(res, 405, { message: "Metode tidak didukung." });
  const token = readToken(req);
  if (!token) return send(res, 401, { message: "Sesi berakhir. Masuk lagi." });
  const url = new URL(req.url || "/", "http://localhost");
  const bookingId = cleanText(url.searchParams.get("bookingId"), 40);
  const submissionId = cleanText(url.searchParams.get("submissionId"), 40);
  const state = await readState();
  const ledger = ledgerFor(paymentMap(state), bookingId);
  const submission = ledger.submissions.find((item) => item.id === submissionId);
  if (!submission) return send(res, 404, { message: "Bukti tidak ditemukan." });
  if (token.role === "client") {
    const booking = (state.bookings || []).find((item) => item.id === bookingId && phoneKey(item.whatsapp) === token.phone);
    if (!booking) return send(res, 403, { message: "Akses ditolak." });
  } else if (token.role !== "admin") {
    return send(res, 403, { message: "Akses ditolak." });
  }
  try {
    let buffer;
    if (String(submission.storageKey || "").startsWith("inline:") && submission.proofData) {
      const match = /^data:[^;]+;base64,(.+)$/i.exec(submission.proofData);
      buffer = Buffer.from(match?.[1] || "", "base64");
    } else {
      buffer = await readProofFile(submission.storageKey);
    }
    if (!buffer?.length) return send(res, 404, { message: "File bukti tidak ditemukan di server." });
    res.statusCode = 200;
    res.setHeader("content-type", submission.mime || mimeFromName(submission.fileName));
    res.setHeader("content-disposition", `attachment; filename="${submission.fileName || "bukti"}"`);
    res.setHeader("cache-control", "private, no-store");
    res.end(buffer);
  } catch {
    return send(res, 404, { message: "File bukti tidak ditemukan di server." });
  }
}

async function handlePhotographerSchedule(req, res) {
  const token = readToken(req);
  if (token?.role !== "photographer") return send(res, 401, { message: "Sesi fotografer berakhir. Masuk lagi." });
  if (req.method !== "GET") return send(res, 405, { message: "Metode tidak didukung." });
  const state = await readState();
  return send(res, 200, {
    photographerId: token.photographerId,
    photographers: state.photographers,
    bookings: (state.bookings || []).map(photographerBooking),
    blocks: state.blocks,
    progress: state.progress || {},
    revisions: state.revisions || {},
    bookingArchives: state.bookingArchives || {},
    centralDriveUrl: defaultCentralDrive(state),
    workflow: state.workflow || {},
  });
}

async function handleWorkflow(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const token = readToken(req);
  if (!token || (token.role !== "admin" && token.role !== "photographer")) {
    return send(res, 401, { message: "Sesi berakhir. Masuk lagi." });
  }
  const body = await readBody(req);
  const bookingId = cleanText(body.bookingId || body.id, 40);
  const action = cleanText(body.action, 40);
  if (!bookingId || !action) return send(res, 400, { message: "Booking atau aksi tidak dikenali." });

  const next = await updateState((state) => {
    const booking = (state.bookings || []).find((item) => item.id === bookingId);
    if (!booking) throw Object.assign(new Error("Booking tidak ditemukan."), { status: 404 });
    if (token.role === "photographer" && booking.photographer !== token.photographerId) {
      throw Object.assign(new Error("Pesanan ini bukan penugasanmu."), { status: 403 });
    }
    const by = token.role === "admin" ? "admin" : "photographer";

    if (action === "toggle-mark") {
      const photoId = cleanText(body.photoId, 80);
      if (!photoId) throw Object.assign(new Error("Foto tidak dikenali."), { status: 400 });
      const flow = readFlow(state, bookingId);
      const marks = { ...flow.marks };
      if (marks[photoId]) delete marks[photoId];
      else marks[photoId] = { by, at: new Date().toISOString() };
      return writeFlow(state, bookingId, { marks });
    }

    if (action === "submit-marks") {
      const stage = Number(state.progress?.[bookingId]) || 1;
      if (stage !== 4) throw Object.assign(new Error("Kurasi hanya bisa dikirim pada tahap tanda foto."), { status: 403 });
      const flow = readFlow(state, bookingId);
      if (!Object.keys(flow.marks).length) {
        throw Object.assign(new Error("Tandai minimal satu foto sebelum dikirim ke admin."), { status: 400 });
      }
      let patched = writeFlow(state, bookingId, { submittedAt: new Date().toISOString() });
      patched = pushInbox(patched, {
        type: "curation",
        bookingId,
        name: booking.name,
        message: `Kurasi fotografer: ${Object.keys(flow.marks).length} foto ditandai.`,
        photographerId: booking.photographer,
      });
      patched = setProgress(patched, bookingId, 5, by, "Kurasi dikirim ke admin");
      return patched;
    }

    if (action === "verify") {
      const flow = readFlow(state, bookingId);
      if (!Object.keys(flow.marks).length) {
        throw Object.assign(new Error("Tandai minimal satu foto untuk klien."), { status: 400 });
      }
      let patched = writeFlow(state, bookingId, { verifiedAt: new Date().toISOString() });
      return setProgress(patched, bookingId, 6, by, "Kurasi diverifikasi admin");
    }

    throw Object.assign(new Error("Aksi workflow tidak dikenali."), { status: 400 });
  });

  return send(res, 200, {
    workflow: next.workflow?.[bookingId] || emptyWorkflowEntry(),
    progress: next.progress || {},
  });
}

async function handleClientCuration(req, res) {
  const token = readToken(req);
  if (token?.role !== "client" || !token.phone) return send(res, 401, { message: "Sesi klien berakhir. Masuk lagi." });
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const body = await readBody(req);
  const bookingId = cleanText(body.bookingId || body.id, 40);
  const picks = body.picks && typeof body.picks === "object" ? body.picks : {};
  const next = await updateState((state) => {
    const booking = (state.bookings || []).find(
      (item) => item.id === bookingId && phoneKey(item.whatsapp) === token.phone,
    );
    if (!booking) throw Object.assign(new Error("Booking tidak ditemukan."), { status: 404 });
    const stage = Number(state.progress?.[bookingId]) || 1;
    if (stage < 5 || stage > 6) {
      throw Object.assign(new Error("Kurasi klien belum dibuka untuk booking ini."), { status: 403 });
    }
    const photos = applyClientPicks(booking, picks, state.workflow || {});
    if (!photos.length) throw Object.assign(new Error("Pilih minimal satu foto yang sudah ditandai admin."), { status: 400 });
    let patched = saveBooking(state, { ...booking, photos });
    patched = pushInbox(patched, {
      type: "client-curation",
      bookingId,
      name: booking.name,
      message: `Klien memilih ${photos.length} foto untuk diedit.`,
    });
    patched = setProgress(patched, bookingId, 7, "client", "Kurasi klien dikirim");
    return patched;
  });
  const saved = next.bookings.find((item) => item.id === bookingId);
  return send(res, 200, {
    booking: saved,
    stage: next.progress?.[bookingId],
    progress: next.progress,
  });
}

async function handleProgress(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const token = readToken(req);
  if (!token || (token.role !== "admin" && token.role !== "photographer")) {
    return send(res, 401, { message: "Sesi berakhir. Masuk lagi." });
  }
  const body = await readBody(req);
  const id = cleanText(body.id, 40);
  const stage = Number(body.stage);
  if (!id || stage < 1 || stage > 9) return send(res, 400, { message: "Tahap tidak dikenali." });
  if (token.role === "photographer" && ![2, 3, 4, 7].includes(stage)) {
    return send(res, 403, { message: "Fotografer hanya bisa menandai sesi, unggah raw, tanda kurasi, dan selesai retouch." });
  }
  const next = await updateState((state) => {
    if (token.role === "photographer") {
      const booking = state.bookings.find((item) => item.id === id);
      if (!booking || booking.photographer !== token.photographerId) {
        throw Object.assign(new Error("Pesanan ini bukan penugasanmu."), { status: 403 });
      }
    }
    const by = token.role === "photographer" ? "photographer" : "admin";
    return setProgress(state, id, stage, by, `Tahap ${stage}`);
  });
  return send(res, 200, { progress: next.progress, workflow: next.workflow || {} });
}

async function handlePhotographerDrive(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  return send(res, 403, { message: "Tautan Google Drive hanya bisa diatur admin. Buka folder Drive terpusat dari dashboard." });
}

async function handlePhotographerRetouchSubmit(req, res) {
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const token = readToken(req);
  if (token?.role !== "photographer") return send(res, 401, { message: "Sesi fotografer berakhir. Masuk lagi." });
  const body = await readBody(req);
  const id = cleanText(body.id, 40);
  const note = cleanText(body.note, 500) || "Retouch selesai — menunggu acc admin.";
  const next = await updateState((state) => {
    const booking = (state.bookings || []).find((item) => item.id === id);
    if (!booking || booking.photographer !== token.photographerId) {
      throw Object.assign(new Error("Pesanan ini bukan penugasanmu."), { status: 403 });
    }
    let patched = pushInbox(state, {
      type: "retouch",
      bookingId: id,
      name: booking.name,
      message: note,
      photographerId: token.photographerId,
    });
    patched = writeFlow(patched, id, { retouchDoneAt: new Date().toISOString() });
    return setProgress(patched, id, 8, "photographer", note);
  });
  return send(res, 200, { progress: next.progress, notified: true });
}

async function handleClientRevisions(req, res) {
  const token = readToken(req);
  if (token?.role !== "client" || !token.phone) return send(res, 401, { message: "Sesi klien berakhir. Masuk lagi." });
  if (req.method !== "POST") return send(res, 405, { message: "Metode tidak didukung." });
  const body = await readBody(req);
  const id = cleanText(body.bookingId || body.id, 40);
  const note = cleanText(body.note, 500);
  const priority = Boolean(body.priority);
  const order = Number(body.order) || Date.now();
  const next = await updateState((state) => {
    const booking = (state.bookings || []).find(
      (item) => item.id === id && phoneKey(item.whatsapp) === token.phone,
    );
    if (!booking) throw Object.assign(new Error("Booking tidak ditemukan."), { status: 404 });
    const stage = Number(state.progress?.[id]) || 1;
    if (stage < 9) throw Object.assign(new Error("Edit tambahan baru bisa diajukan setelah hasil final dirilis."), { status: 403 });
    const revisions = { ...(state.revisions || {}) };
    const bucket = revisions[id] || { used: 0, items: [] };
    const used = Number(bucket.used) || 0;
    if (used >= MAX_REVISION_ROUNDS) {
      throw Object.assign(new Error("Kuota edit tambahan (3x) untuk booking ini sudah habis."), { status: 403 });
    }
    if (!note) throw Object.assign(new Error("Tulis catatan edit yang kamu inginkan."), { status: 400 });
    const item = {
      id: `rev-${Date.now().toString(36)}`,
      note,
      priority,
      order,
      status: "open",
      createdAt: new Date().toISOString(),
    };
    revisions[id] = {
      used: used + 1,
      items: bucket.items.concat(item),
    };
    let patched = pushInbox(state, {
      type: "revision",
      bookingId: id,
      name: booking.name,
      message: note,
      priority,
    });
    patched = { ...patched, revisions };
    return setProgress(patched, id, 7, "client", "Revisi edit tambahan");
  });
  return send(res, 200, { revisions: next.revisions[id], progress: next.progress[id] });
}

async function handleGalleryAccess(req, res) {
  if (req.method !== "GET") return send(res, 405, { message: "Metode tidak didukung." });
  const url = new URL(req.url || "/", "http://localhost");
  const code = cleanText(url.searchParams.get("code") || url.searchParams.get("kode"), 20).toUpperCase();
  if (!code) return send(res, 400, { message: "Kode akses wajib diisi." });
  const state = await readState();
  const booking = (state.bookings || []).find((item) => String(item.accessCode || "").toUpperCase() === code);
  if (!booking) return send(res, 404, { message: "Kode akses tidak dikenali." });
  const stage = Number(state.progress?.[booking.id]) || 1;
  const photos = Array.isArray(booking.photos) && booking.photos.length
    ? booking.photos
    : [];
  const driveUrl = stage >= 9 ? (booking.driveUrl || defaultCentralDrive(state)) : "";
  return send(res, 200, {
    name: booking.name,
    packageName: booking.packageName,
    location: booking.location,
    dateLabel: new Date(`${booking.date}T00:00:00`).toLocaleDateString("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
    driveUrl,
    photos: photos.slice(0, 120).map((photo) => ({
      id: photo.id,
      name: photo.name,
      src: photo.src,
    })),
    accessCode: booking.accessCode,
  });
}

async function handleAdminCentralDrive(req, res) {
  if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
  if (req.method === "GET") {
    const state = await readState();
    return send(res, 200, { centralDriveUrl: defaultCentralDrive(state) });
  }
  if (req.method === "POST") {
    const body = await readBody(req);
    const centralDriveUrl = cleanText(body.centralDriveUrl, 400);
    if (centralDriveUrl && !/^https:\/\/\S+$/i.test(centralDriveUrl)) {
      return send(res, 400, { message: "Tautan harus diawali https://." });
    }
    const next = await updateState((state) => ({ ...state, centralDriveUrl }));
    return send(res, 200, { centralDriveUrl: defaultCentralDrive(next) });
  }
  return send(res, 405, { message: "Metode tidak didukung." });
}

async function handleAdminInbox(req, res) {
  if (!isAdmin(req)) return send(res, 401, { message: "Sesi admin berakhir. Masuk lagi." });
  if (req.method === "GET") {
    const state = await readState();
    return send(res, 200, { inbox: state.adminInbox || [] });
  }
  if (req.method === "DELETE") {
    const next = await updateState((state) => ({ ...state, adminInbox: [] }));
    return send(res, 200, { inbox: next.adminInbox });
  }
  return send(res, 405, { message: "Metode tidak didukung." });
}

const routes = {
  "/api/auth": handleAuth,
  "/api/availability": handleAvailability,
  "/api/bookings": handleClientBooking,
  "/api/client/login": handleClientLogin,
  "/api/client/booking": handleClientSession,
  "/api/client/bookings": handleClientBookings,
  "/api/client/dp": handleClientDp,
  "/api/client/settlement": handleClientSettlement,
  "/api/payment-proof": handlePaymentProof,
  "/api/admin/payment-review": handleAdminPaymentReview,
  "/api/feedback": handleFeedback,
  "/api/admin/schedule": handleAdminSchedule,
  "/api/admin/bookings": handleAdminBookings,
  "/api/admin/blocks": handleAdminBlocks,
  "/api/admin/photographers": handleAdminPhotographers,
  "/api/admin/mocks": handleAdminMocks,
  "/api/admin/accounts": handleAdminAccounts,
  "/api/staff/login": handleStaffLogin,
  "/api/photographer/schedule": handlePhotographerSchedule,
  "/api/photographer/drive": handlePhotographerDrive,
  "/api/photographer/retouch-submit": handlePhotographerRetouchSubmit,
  "/api/client/revisions": handleClientRevisions,
  "/api/client/curation": handleClientCuration,
  "/api/workflow": handleWorkflow,
  "/api/gallery/access": handleGalleryAccess,
  "/api/admin/central-drive": handleAdminCentralDrive,
  "/api/admin/inbox": handleAdminInbox,
  "/api/progress": handleProgress,
};

export async function handleApi(req, res, forcedPath) {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    const path = (forcedPath || url.pathname).replace(/\/$/, "") || "/";
    const handler = routes[path];
    if (!handler) return send(res, 404, { message: "Tidak ditemukan." });
    await handler(req, res);
  } catch (error) {
    send(res, error.status || 500, { message: error.message || "Server gagal memproses permintaan." });
  }
}
