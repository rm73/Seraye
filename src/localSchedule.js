import {
  buildBookingId,
  buildMockId,
  clampBookingFee,
  formatWhatsapp,
  isActiveWhatsApp,
  isGoogleMapsLink,
  makeAccessCode,
  phoneKey,
  sameCode,
} from "./booking";
import { mergeSerayeDemoClientBooking } from "./demoClient";
import { packages } from "./data";
import { packageEditedPhotos } from "./packageSpec";
import { applyClientPicks } from "./orderFlow";
import { bookingSnapshot } from "./bookingMeta";
import { appendStageHistory, normalizeStage } from "./workflow";
import {
  h1CutoffWib,
  isDpAccepted,
  ledgerFor,
  settlementDue,
} from "./payments";
import {
  addMinutes,
  DEFAULT_PHOTOGRAPHERS,
  firstFreePhotographer,
  normalizePhotographers,
  normalizeTime,
  packageMinutes,
  photographerIds,
  slotStatus,
  takenPhotographers,
} from "./schedule";

const STORAGE_KEY = "seraye-local-schedule";

const SERAYE_DEMO_PHOTOGRAPHER = {
  id: "S",
  name: "seraye-fotographer",
  phone: "08123456789",
  notes: "Akun demo fotografer Seraye",
};

function withSerayePhotographer(photographers) {
  const list = normalizePhotographers(photographers);
  if (list.some((item) => item.id === SERAYE_DEMO_PHOTOGRAPHER.id)) {
    return list.map((item) => (item.id === SERAYE_DEMO_PHOTOGRAPHER.id ? { ...item, ...SERAYE_DEMO_PHOTOGRAPHER } : item));
  }
  return list.concat(SERAYE_DEMO_PHOTOGRAPHER);
}

function shiftDate(days) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function cleanText(value, max) {
  return String(value || "").trim().slice(0, max);
}

function findPackage(packageId) {
  return packages.find((item) => item.id === packageId);
}

function paymentStatusValue(value, fallback = "belum") {
  if (value === "pelunasan" || value === "dp" || value === "belum") return value;
  return fallback;
}

function mockBooking({ name, whatsapp, date, startTime, packageId, location, notes, photographer, source, paymentStatus }) {
  const selected = findPackage(packageId);
  const minutes = packageMinutes(selected);
  return {
    id: buildBookingId({ date, startTime, code: selected.code }),
    name,
    whatsapp,
    date,
    startTime,
    endTime: addMinutes(startTime, minutes),
    packageId: selected.id,
    packageName: selected.name,
    packageCode: selected.code,
    minutes,
    location,
    notes,
    photographer,
    paymentStatus: paymentStatus || "dp",
    sortOrder: Date.now(),
    source,
    createdAt: new Date().toISOString(),
  };
}

function seedState() {
  const busy = shiftDate(5);
  const next = shiftDate(6);
  return {
    bookings: [
      mockBooking({
        name: "Nadia Putri",
        whatsapp: "081234560011",
        date: busy,
        startTime: "09:00",
        packageId: "sekejap",
        location: "Gerbang utama UI Depok",
        notes: "Mau foto dekat danau.",
        photographer: "A",
        source: "whatsapp",
        paymentStatus: "dp",
      }),
      mockBooking({
        name: "Reza Mahendra",
        whatsapp: "081345670022",
        date: busy,
        startTime: "09:15",
        packageId: "sekilas",
        location: "Fakultas Teknik UI",
        notes: "",
        photographer: "B",
        source: "copy",
        paymentStatus: "dp",
      }),
      mockBooking({
        name: "Aulia Rahman",
        whatsapp: "081856780033",
        date: busy,
        startTime: "09:30",
        packageId: "sejenak",
        location: "Balairung UI",
        notes: "Datang bersama orang tua.",
        photographer: "C",
        source: "whatsapp",
        paymentStatus: "pelunasan",
      }),
      mockBooking({
        name: "Salsa Kirana",
        whatsapp: "082167890044",
        date: next,
        startTime: "13:00",
        packageId: "sekawan",
        location: "Kampus ITS Surabaya",
        notes: "Butuh video portrait.",
        photographer: "A",
        source: "whatsapp",
        paymentStatus: "dp",
      }),
    ],
    blocks: [
      {
        id: "blk-mock-sore",
        startDate: busy,
        endDate: busy,
        startTime: "15:00",
        endTime: "17:00",
        reason: "Slot sore sudah dikunci",
      },
      {
        id: "blk-mock-lintas",
        startDate: shiftDate(8),
        endDate: shiftDate(9),
        startTime: "18:00",
        endTime: "10:00",
        reason: "Acara keluarga",
      },
      {
        id: "blk-mock-seharian",
        startDate: shiftDate(12),
        endDate: shiftDate(12),
        startTime: "",
        endTime: "",
        reason: "Libur, ditutup seharian",
      },
    ],
    photographers: DEFAULT_PHOTOGRAPHERS.map((item) => ({ ...item })),
    mocks: [
      {
        id: "mock-seed-1",
        name: "Dimas Pratama",
        whatsapp: "081298765432",
        packageId: "sekejap",
        packageName: "Sekejap",
        location: "Titik kumpul ITB Ganesha",
        notes: "Calon client follow-up",
        date: shiftDate(6),
        startTime: "09:00",
        extraPhotos: 2,
        createdAt: new Date().toISOString(),
      },
      {
        id: "mock-seed-sempurna",
        name: "Ichsan Demo",
        whatsapp: "081211223344",
        packageId: "sempurna",
        packageName: "Sempurna",
        location: "-",
        notes: "-",
        date: shiftDate(8),
        startTime: "14:00",
        extraPhotos: 1,
        includeMua: true,
        makeupDate: shiftDate(8),
        makeupTime: "10:30",
        hairStyle: "Hairdo",
        muaAddress: "Kost dekat kampus, Jl. Contoh No. 12",
        muaMap: "https://maps.app.goo.gl/example",
        createdAt: new Date().toISOString(),
      },
    ],
  };
}

function normalizeState(parsed) {
  return {
    bookings: (Array.isArray(parsed?.bookings) ? parsed.bookings : []).map((booking) => (
      booking?.accessCode ? booking : { ...booking, accessCode: makeAccessCode() }
    )),
    blocks: Array.isArray(parsed?.blocks) ? parsed.blocks : [],
    photographers: normalizePhotographers(parsed?.photographers),
    mocks: Array.isArray(parsed?.mocks) ? parsed.mocks : [],
    revisions: parsed?.revisions && typeof parsed.revisions === "object" ? parsed.revisions : {},
    bookingArchives: parsed?.bookingArchives && typeof parsed.bookingArchives === "object" ? parsed.bookingArchives : {},
    centralDriveUrl: typeof parsed?.centralDriveUrl === "string" ? parsed.centralDriveUrl : "",
    adminInbox: Array.isArray(parsed?.adminInbox) ? parsed.adminInbox : [],
    progress: parsed?.progress && typeof parsed.progress === "object" ? parsed.progress : {},
    workflow: parsed?.workflow && typeof parsed.workflow === "object" ? parsed.workflow : {},
    paymentLedger: parsed?.paymentLedger && typeof parsed.paymentLedger === "object" ? parsed.paymentLedger : {},
  };
}

function syncLegacyProgress(progress) {
  try {
    const raw = JSON.parse(localStorage.getItem("seraye-v2") || "{}");
    localStorage.setItem("seraye-v2", JSON.stringify({ ...raw, progress }));
  } catch {
    // abaikan
  }
}

function readFlow(state, bookingId) {
  const base = state.workflow?.[bookingId];
  return {
    marks: base?.marks && typeof base.marks === "object" ? { ...base.marks } : {},
    history: Array.isArray(base?.history) ? base.history.slice() : [],
    verifiedAt: base?.verifiedAt || "",
    submittedAt: base?.submittedAt || "",
    retouchDoneAt: base?.retouchDoneAt || "",
  };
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

export function setUnifiedProgress(bookingId, stage, meta = {}) {
  const nextStage = normalizeStage(stage);
  const state = readState();
  const progress = { ...(state.progress || {}), [bookingId]: nextStage };
  let patched = writeState({ ...state, progress });
  syncLegacyProgress(progress);
  appendStageHistory(bookingId, nextStage, meta.by || "admin", meta.note || "");
  return progress;
}

export function postWorkflow({ bookingId, action, photoId, photographerId }) {
  const state = readState();
  const booking = state.bookings.find((item) => item.id === bookingId);
  if (!booking) throw new Error("Booking tidak ditemukan.");
  if (photographerId && booking.photographer !== photographerId) {
    throw new Error("Pesanan ini bukan penugasanmu.");
  }
  if (action === "toggle-mark") {
    const flow = readFlow(state, bookingId);
    const marks = { ...flow.marks };
    if (marks[photoId]) delete marks[photoId];
    else marks[photoId] = { by: photographerId ? "photographer" : "admin", at: new Date().toISOString() };
    const next = writeState(writeFlow(state, bookingId, { marks }));
    return { workflow: next.workflow[bookingId], progress: next.progress || {} };
  }
  if (action === "submit-marks") {
    const stage = Number(state.progress?.[bookingId]) || 1;
    if (stage !== 4) throw new Error("Kurasi hanya bisa dikirim pada tahap tanda foto.");
    const flow = readFlow(state, bookingId);
    if (!Object.keys(flow.marks).length) throw new Error("Tandai minimal satu foto sebelum dikirim ke admin.");
    let patched = writeFlow(state, bookingId, { submittedAt: new Date().toISOString() });
    patched = pushInbox(patched, {
      type: "curation",
      bookingId,
      name: booking.name,
      message: `Kurasi fotografer: ${Object.keys(flow.marks).length} foto ditandai.`,
    });
    patched = writeState(patched);
    setUnifiedProgress(bookingId, 5, { by: "photographer", note: "Kurasi dikirim ke admin" });
    return { workflow: patched.workflow[bookingId], progress: readState().progress };
  }
  if (action === "verify") {
    const flow = readFlow(state, bookingId);
    if (!Object.keys(flow.marks).length) throw new Error("Tandai minimal satu foto untuk klien.");
    let patched = writeState(writeFlow(state, bookingId, { verifiedAt: new Date().toISOString() }));
    setUnifiedProgress(bookingId, 6, { by: "admin", note: "Kurasi diverifikasi admin" });
    return { workflow: patched.workflow[bookingId], progress: readState().progress };
  }
  throw new Error("Aksi workflow tidak dikenali.");
}

export function submitClientCuration(phone, { bookingId, picks }) {
  const state = readState();
  const booking = state.bookings.find((item) => item.id === bookingId && phoneKey(item.whatsapp) === phoneKey(phone));
  if (!booking) throw new Error("Booking tidak ditemukan.");
  const stage = Number(state.progress?.[bookingId]) || 1;
  if (stage < 5 || stage > 6) throw new Error("Kurasi klien belum dibuka untuk booking ini.");
  const photos = applyClientPicks(booking, picks, state.workflow || {});
  if (!photos.length) throw new Error("Pilih minimal satu foto yang sudah ditandai admin.");
  let patched = writeState(saveBooking(state, { ...booking, photos }));
  patched = pushInbox(patched, {
    type: "client-curation",
    bookingId,
    name: booking.name,
    message: `Klien memilih ${photos.length} foto untuk diedit.`,
  });
  patched = writeState(patched);
  setUnifiedProgress(bookingId, 7, { by: "client", note: "Kurasi klien dikirim" });
  const saved = readState().bookings.find((item) => item.id === bookingId);
  return { booking: saved, stage: 7, progress: readState().progress };
}

export function readState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return writeState(seedState());
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.bookings) || !Array.isArray(parsed.blocks)) return writeState(seedState());
    return writeState(normalizeState(parsed));
  } catch {
    return writeState(seedState());
  }
}

function writeState(state) {
  const withDemo = mergeSerayeDemoClientBooking(state);
  const next = normalizeState({
    ...withDemo,
    photographers: withSerayePhotographer(withDemo.photographers),
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function publicSchedule() {
  const state = readState();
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
  if (!status.ok) throw new Error(status.message);
}

function assignPhotographer(state, record, requested, auto) {
  const ids = photographerIds(state.photographers);
  const taken = takenPhotographers(state.bookings, record.date, record.startTime, record.endTime, record.id);
  if (!auto) {
    if (!requested) return "";
    if (!ids.includes(requested)) throw new Error("Fotografer tidak dikenali.");
    if (taken.has(requested)) throw new Error(`Fotografer ${requested} sudah ada sesi di jam ini.`);
    return requested;
  }
  if (record.photographer && !taken.has(record.photographer)) return record.photographer;
  return firstFreePhotographer(state.bookings, record.date, record.startTime, record.endTime, record.id, state.photographers);
}

function buildRecord(input, existing) {
  const selected = findPackage(input.packageId);
  if (!selected) throw new Error("Paket tidak dikenali.");
  const date = cleanText(input.date, 10);
  const startTime = normalizeTime(input.startTime);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !startTime) throw new Error("Tanggal atau jam belum lengkap.");
  const name = cleanText(input.name, 80);
  const whatsapp = formatWhatsapp(cleanText(input.whatsapp, 20));
  const location = cleanText(input.location, 160);
  if (location.length < 3) throw new Error("Lokasi titik temu wajib diisi.");
  if (name.length < 3) throw new Error("Nama lengkap minimal 3 karakter.");
  if (!isActiveWhatsApp(whatsapp)) {
    throw new Error("Nomor WhatsApp belum valid. Pakai format 08… atau 628… (10–15 digit).");
  }
  const muaMap = cleanText(input.muaMap, 300);
  const includeMua = Boolean(input.includeMua);
  if (includeMua && !isGoogleMapsLink(muaMap)) {
    throw new Error("Tautan Google Maps harus berisi link Google, contoh https://maps.app.goo.gl/");
  }
  return {
    id: cleanText(input.id, 40) || existing?.id || buildBookingId({ date, startTime, code: selected.code }),
    name,
    whatsapp,
    date,
    startTime,
    endTime: addMinutes(startTime, packageMinutes(selected)),
    packageId: selected.id,
    packageName: selected.name,
    packageCode: selected.code,
    minutes: packageMinutes(selected),
    editedPhotos: packageEditedPhotos(selected),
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

function saveBooking(state, record) {
  const index = state.bookings.findIndex((item) => item.id === record.id);
  const bookings = state.bookings.slice();
  if (index >= 0) bookings[index] = record;
  else bookings.push(record);
  return { ...state, bookings };
}

export function matchClientBooking(phone, bookingIdOrCode) {
  const key = phoneKey(phone);
  const code = String(bookingIdOrCode || "").trim().toUpperCase();
  if (!key || !code) return null;
  return (
    readState().bookings.find((booking) => {
      if (phoneKey(booking.whatsapp) !== key) return false;
      if (booking.id.toUpperCase() === code) return true;
      return sameCode(booking.accessCode, code);
    }) || null
  );
}

export function listClientBookings(phone) {
  const key = phoneKey(phone);
  if (!key) return [];
  return readState().bookings.filter((booking) => phoneKey(booking.whatsapp) === key);
}

export function ensureClientAccount(state, phone, name) {
  const key = phoneKey(phone);
  const accounts = Array.isArray(state.accounts) ? state.accounts.slice() : [];
  if (accounts.some((item) => item.role === "client" && phoneKey(item.phone) === key)) return state;
  accounts.push({
    id: `client-${key}`,
    role: "client",
    name: cleanText(name, 120) || "Klien Seraye",
    phone: formatPhoneDisplay(phone),
    createdAt: new Date().toISOString(),
  });
  return { ...state, accounts };
}

function formatPhoneDisplay(phone) {
  const digits = phoneKey(phone);
  if (!digits.startsWith("62")) return phone;
  return `0${digits.slice(2)}`;
}

function writePaymentLedger(state, bookingId, patch) {
  const map = { ...(state.paymentLedger || {}) };
  const current = ledgerFor(map, bookingId);
  map[bookingId] = { ...current, ...patch, submissions: patch.submissions || current.submissions };
  return { ...state, paymentLedger: map };
}

function syncLocalPaymentBooking(state, bookingId) {
  const booking = state.bookings.find((item) => item.id === bookingId);
  if (!booking) return state;
  const ledger = ledgerFor(state.paymentLedger, bookingId);
  let paymentStatus = booking.paymentStatus || "belum";
  let bookingFee = Number(booking.bookingFee) || 0;
  if (isDpAccepted(ledger)) {
    paymentStatus = ledger.settlementStatus === "lunas" ? "pelunasan" : "dp";
    bookingFee = Number(ledger.dpAmountVerified) || bookingFee;
  } else if (ledger.settlementStatus === "lunas") {
    paymentStatus = "pelunasan";
  }
  return saveBooking(state, { ...booking, paymentStatus, bookingFee });
}

function sanitizeLocalClient(state, booking) {
  const ledger = ledgerFor(state.paymentLedger, booking.id);
  const cutoff = h1CutoffWib(booking.date);
  const lunas = ledger.settlementStatus === "lunas" || booking.paymentStatus === "pelunasan";
  const photographers = normalizePhotographers(state.photographers);
  const match = photographers.find((item) => item.id === booking.photographer);
  const contact = lunas
    ? { name: match?.name || "Fotografer", phone: match?.phone || "", locked: false }
    : null;
  const view = { ...booking };
  delete view.photographer;
  return {
    booking: view,
    payment: {
      dpAmountVerified: ledger.dpAmountVerified,
      dpStatus: ledger.dpStatus,
      settlementStatus: ledger.settlementStatus,
      lastRejectReason: ledger.lastRejectReason,
      paymentOverdue: ledger.paymentOverdue,
      settlementDue: settlementDue(booking.totalPrice, ledger.dpAmountVerified),
      pelunasanDeadline: cutoff ? cutoff.toISOString() : "",
    },
    photographerContact: contact,
    photographerLocked: !contact,
  };
}

export function listClientBookingPayloads(phone, activeId) {
  const state = applyLocalPaymentAutomation(readState());
  const progress = Object.keys(state.progress || {}).length ? state.progress : {};
  const bookings = listClientBookings(phone).map((booking) => {
    const stage = Number(progress[booking.id]) || 1;
    const payload = sanitizeLocalClient(state, booking);
    if (stage < 9) delete payload.booking.driveUrl;
    return { ...payload, stage };
  });
  return {
    bookings,
    activeId,
    revisions: state.revisions || {},
    workflow: state.workflow || {},
    progress,
    paymentLedger: state.paymentLedger || {},
  };
}

function applyLocalPaymentAutomation(state) {
  let next = state;
  const now = new Date();
  (state.bookings || []).forEach((booking) => {
    if (!booking?.date) return;
    const cutoff = h1CutoffWib(booking.date);
    if (!cutoff) return;
    const ledger = ledgerFor(next.paymentLedger, booking.id);
    const paymentOverdue = now.getTime() >= cutoff.getTime() && ledger.settlementStatus !== "lunas";
    if (paymentOverdue !== Boolean(ledger.paymentOverdue)) {
      next = writePaymentLedger(next, booking.id, { paymentOverdue });
    }
    if (now.getTime() >= cutoff.getTime() && ledger.dpStatus === "menunggu_verifikasi") {
      const pending = ledger.submissions.filter((item) => item.kind === "dp" && item.status === "menunggu_verifikasi");
      const last = pending[pending.length - 1];
      if (!last) return;
      const submissions = ledger.submissions.slice();
      const idx = submissions.findIndex((item) => item.id === last.id);
      submissions[idx] = {
        ...last,
        status: "diterima",
        decidedAt: now.toISOString(),
        decidedBy: "otomatis-h1",
        autoApproved: true,
      };
      next = writePaymentLedger(next, booking.id, {
        submissions,
        dpStatus: "diterima",
        dpAmountVerified: last.amount,
        dpPendingAmount: 0,
        lastRejectReason: "",
      });
      next = syncLocalPaymentBooking(next, booking.id);
    }
  });
  return writeState(next);
}

export function submitLocalDp(phone, input) {
  const state = readState();
  const booking = state.bookings.find((item) => item.id === cleanText(input.bookingId, 40) && phoneKey(item.whatsapp) === phoneKey(phone));
  if (!booking) throw new Error("Booking tidak ditemukan.");
  const ledger = ledgerFor(state.paymentLedger, booking.id);
  if (ledger.dpStatus === "diterima") throw new Error("DP sudah dikonfirmasi admin.");
  if (ledger.dpStatus === "menunggu_verifikasi") throw new Error("Bukti DP masih menunggu verifikasi admin.");
  const selected = findPackage(booking.packageId);
  const amount = clampBookingFee(booking.totalPrice, selected?.includesMua, input.bookingFee);
  if (!input.proofData) throw new Error("Bukti pembayaran wajib diunggah.");
  const submission = {
    id: `pay-${Date.now().toString(36)}`,
    kind: "dp",
    amount,
    fileName: input.proofName || "bukti.jpg",
    mime: input.proofMime || "image/jpeg",
    storageKey: `inline:local`,
    proofData: input.proofData,
    status: "menunggu_verifikasi",
    uploadedAt: new Date().toISOString(),
    decidedAt: "",
    decidedBy: "",
    rejectReason: "",
  };
  let next = writePaymentLedger(state, booking.id, {
    dpPendingAmount: amount,
    dpStatus: "menunggu_verifikasi",
    lastRejectReason: "",
    submissions: ledger.submissions.concat(submission),
  });
  next = pushInbox(next, { type: "payment", bookingId: booking.id, name: booking.name, message: `Bukti DP menunggu verifikasi.`, submissionId: submission.id });
  next = syncLocalPaymentBooking(next, booking.id);
  next = writeState(ensureClientAccount(next, booking.whatsapp, booking.name));
  const saved = next.bookings.find((item) => item.id === booking.id);
  return { ...sanitizeLocalClient(next, saved), stage: Number(next.progress?.[booking.id]) || 1 };
}

export function submitLocalSettlement(phone, input) {
  const state = readState();
  const booking = state.bookings.find((item) => item.id === cleanText(input.bookingId, 40) && phoneKey(item.whatsapp) === phoneKey(phone));
  if (!booking) throw new Error("Booking tidak ditemukan.");
  const ledger = ledgerFor(state.paymentLedger, booking.id);
  if (!isDpAccepted(ledger)) throw new Error("DP harus dikonfirmasi admin sebelum pelunasan.");
  if (ledger.settlementStatus === "menunggu_verifikasi") throw new Error("Bukti pelunasan masih menunggu verifikasi.");
  if (ledger.settlementStatus === "lunas") throw new Error("Pelunasan sudah lunas.");
  const amount = settlementDue(booking.totalPrice, ledger.dpAmountVerified);
  if (!input.proofData) throw new Error("Bukti pembayaran wajib diunggah.");
  const submission = {
    id: `pay-${Date.now().toString(36)}`,
    kind: "pelunasan",
    amount,
    fileName: input.proofName || "bukti.jpg",
    mime: input.proofMime || "image/jpeg",
    storageKey: "inline:local",
    proofData: input.proofData,
    status: "menunggu_verifikasi",
    uploadedAt: new Date().toISOString(),
    decidedAt: "",
    decidedBy: "",
    rejectReason: "",
  };
  let next = writePaymentLedger(state, booking.id, {
    settlementStatus: "menunggu_verifikasi",
    lastRejectReason: "",
    submissions: ledger.submissions.concat(submission),
  });
  next = pushInbox(next, { type: "payment", bookingId: booking.id, name: booking.name, message: `Bukti pelunasan menunggu verifikasi.`, submissionId: submission.id });
  next = writeState(syncLocalPaymentBooking(next, booking.id));
  const saved = next.bookings.find((item) => item.id === booking.id);
  return { ...sanitizeLocalClient(next, saved), stage: Number(next.progress?.[booking.id]) || 1 };
}

export function reviewLocalPayment(body, seedState, actor = "admin") {
  const state = seedState || readState();
  const bookingId = cleanText(body.bookingId, 40);
  const submissionId = cleanText(body.submissionId, 40);
  const ledger = ledgerFor(state.paymentLedger, bookingId);
  const index = ledger.submissions.findIndex((item) => item.id === submissionId);
  if (index < 0) throw new Error("Pengajuan pembayaran tidak ditemukan.");
  const submission = ledger.submissions[index];
  if (submission.status !== "menunggu_verifikasi") throw new Error("Pengajuan ini sudah diputuskan.");
  const submissions = ledger.submissions.slice();
  const now = new Date().toISOString();
  if (body.action === "tolak") {
    const reason = cleanText(body.reason, 400);
    if (!reason) throw new Error("Alasan penolakan wajib diisi.");
    submissions[index] = { ...submission, status: "ditolak", decidedAt: now, decidedBy: actor, rejectReason: reason };
    const patch = { submissions, lastRejectReason: reason };
    if (submission.kind === "dp") patch.dpStatus = "ditolak";
    else patch.settlementStatus = "ditolak";
    let next = writePaymentLedger(state, bookingId, patch);
    next = writeState(syncLocalPaymentBooking(next, bookingId));
    return { paymentLedger: next.paymentLedger, booking: next.bookings.find((item) => item.id === bookingId) };
  }
  if (body.action === "terima") {
    submissions[index] = { ...submission, status: "diterima", decidedAt: now, decidedBy: actor, rejectReason: "", autoApproved: actor === "otomatis-h1" };
    const patch = { submissions, lastRejectReason: "" };
    if (submission.kind === "dp") {
      patch.dpStatus = "diterima";
      patch.dpAmountVerified = submission.amount;
      patch.dpPendingAmount = 0;
    } else {
      patch.settlementStatus = "lunas";
    }
    let next = writePaymentLedger(state, bookingId, patch);
    next = writeState(syncLocalPaymentBooking(next, bookingId));
    return { paymentLedger: next.paymentLedger, booking: next.bookings.find((item) => item.id === bookingId) };
  }
  throw new Error("Keputusan tidak dikenali.");
}

export function recordClientDp(phone, bookingId, input) {
  return submitLocalDp(phone, { ...input, bookingId });
}

export function createClientBooking(input) {
  const state = readState();
  const existing = state.bookings.find((item) => item.id === cleanText(input.id, 40));
  const record = buildRecord(input, existing);
  assertSlot(state, record);
  record.photographer = assignPhotographer(state, record, "", true);
  let next = writeState(saveBooking(state, record));
  const progress = { ...(next.progress || {}), [record.id]: 1 };
  next = writeState({ ...next, progress });
  syncLegacyProgress(progress);
  return { booking: next.bookings.find((item) => item.id === record.id) };
}

export function saveAdminBooking(input, method) {
  const state = readState();
  const existing = state.bookings.find((item) => item.id === cleanText(input.id, 40));
  if (method === "PUT" && !existing) throw new Error("Booking tidak ditemukan.");
  const record = buildRecord({ ...input, source: "admin" }, existing);
  if (!existing && state.bookings.some((item) => item.id === record.id)) {
    record.id = `${record.id}-${Date.now().toString(36).slice(-3)}`;
  }
  assertSlot(state, record);
  record.photographer = assignPhotographer(state, record, cleanText(input.photographer, 8).toUpperCase(), false);
  record.source = existing?.source || "admin";
  let base = state;
  if (existing && bookingSnapshot(existing) !== bookingSnapshot(record)) {
    const archives = { ...(state.bookingArchives || {}) };
    const list = Array.isArray(archives[existing.id]) ? archives[existing.id].slice() : [];
    list.push({ at: new Date().toISOString(), booking: { ...existing } });
    archives[existing.id] = list.slice(-30);
    base = { ...state, bookingArchives: archives };
  }
  let next = writeState(saveBooking(base, record));
  if (input.mockId) {
    next = writeState({
      ...next,
      mocks: next.mocks.filter((item) => item.id !== input.mockId),
    });
  }
  return { booking: next.bookings.find((item) => item.id === record.id), bookings: next.bookings, blocks: next.blocks, photographers: next.photographers, mocks: next.mocks };
}

export function deleteAdminBooking(id) {
  const state = readState();
  const next = writeState({ ...state, bookings: state.bookings.filter((item) => item.id !== id) });
  return { bookings: next.bookings, blocks: next.blocks, photographers: next.photographers, mocks: next.mocks };
}

export function createBlock(input) {
  const startDate = cleanText(input.startDate, 10);
  const endDate = cleanText(input.endDate || input.startDate, 10);
  const startTime = normalizeTime(input.startTime);
  const endTime = normalizeTime(input.endTime);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
    throw new Error("Rentang tanggal blokir belum benar.");
  }
  if ((startTime && !endTime) || (!startTime && endTime)) {
    throw new Error("Isi jam mulai dan jam selesai, atau kosongkan keduanya untuk menutup seharian.");
  }
  if (startTime && endTime && `${startDate}T${startTime}` >= `${endDate}T${endTime}`) {
    throw new Error("Jam selesai harus setelah jam mulai.");
  }
  const block = {
    id: `blk${Date.now().toString(36)}`,
    startDate,
    endDate,
    startTime,
    endTime,
    reason: cleanText(input.reason, 120) || "Ditutup admin",
  };
  const state = readState();
  const next = writeState({ ...state, blocks: state.blocks.concat(block) });
  return { blocks: next.blocks, bookings: next.bookings, photographers: next.photographers, mocks: next.mocks };
}

export function deleteBlock(id) {
  const state = readState();
  const next = writeState({ ...state, blocks: state.blocks.filter((item) => item.id !== id) });
  return { blocks: next.blocks, bookings: next.bookings, photographers: next.photographers, mocks: next.mocks };
}

export function saveAdminPhotographer(input, method) {
  const state = readState();
  const phone = cleanText(input.phone, 20);
  if (!isActiveWhatsApp(phone)) {
    throw new Error("Nomor WhatsApp belum valid. Pakai format 08… atau 628… (10–15 digit).");
  }
  const current = normalizePhotographers(state.photographers);
  const requestedId = cleanText(input.id, 8).toUpperCase();
  let savedId = requestedId;
  if (method === "PUT") {
    const index = current.findIndex((item) => item.id === requestedId);
    if (index < 0) throw new Error("Fotografer tidak ditemukan.");
    current[index] = {
      id: requestedId,
      name: cleanText(input.name, 80) || current[index].name,
      phone,
      notes: cleanText(input.notes, 240),
    };
  } else {
    let id = requestedId;
    if (!id) {
      const used = new Set(current.map((item) => item.id));
      id = "A";
      while (used.has(id)) {
        id = String.fromCharCode(id.charCodeAt(0) + 1);
        if (id > "Z") throw new Error("Slot ID fotografer A–Z sudah penuh.");
      }
    }
    if (current.some((item) => item.id === id)) throw new Error("ID fotografer sudah dipakai.");
    savedId = id;
    current.push({
      id,
      name: cleanText(input.name, 80) || `Fotografer ${id}`,
      phone,
      notes: cleanText(input.notes, 240),
    });
  }
  const next = writeState({ ...state, photographers: current });
  return {
    photographer: next.photographers.find((item) => item.id === savedId) || null,
    photographers: next.photographers,
    bookings: next.bookings,
    blocks: next.blocks,
    mocks: next.mocks,
  };
}

export function deleteAdminPhotographer(id) {
  const state = readState();
  const current = normalizePhotographers(state.photographers);
  const target = cleanText(id, 8).toUpperCase();
  if (current.length <= 1) throw new Error("Minimal satu fotografer harus tetap ada.");
  if (!current.some((item) => item.id === target)) throw new Error("Fotografer tidak ditemukan.");
  const next = writeState({
    ...state,
    photographers: current.filter((item) => item.id !== target),
    bookings: state.bookings.map((booking) =>
      booking.photographer === target ? { ...booking, photographer: "" } : booking,
    ),
  });
  return { photographers: next.photographers, bookings: next.bookings, blocks: next.blocks, mocks: next.mocks };
}

function buildMock(input, existing) {
  const name = cleanText(input.name, 80);
  const whatsapp = formatWhatsapp(cleanText(input.whatsapp, 20));
  if (name.length < 3) throw new Error("Nama lengkap minimal 3 karakter.");
  if (!isActiveWhatsApp(whatsapp)) {
    throw new Error("Nomor WhatsApp belum valid. Pakai format 08… atau 628… (10–15 digit).");
  }
  const selected = findPackage(input.packageId) || packages[0];
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || "")) ? input.date : "";
  const startTime = normalizeTime(input.startTime);
  const id = buildMockId({ date, startTime, packageName: selected.name });
  if (!id) throw new Error("Tanggal dan jam mulai wajib diisi untuk ID mock.");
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
    includeMua: Boolean(selected.includesMua || input.includeMua),
    createdAt: existing?.createdAt || new Date().toISOString(),
  };
}

export function saveAdminMock(input, method) {
  const state = readState();
  const mocks = state.mocks.slice();
  const existing = mocks.find((item) => item.id === cleanText(input.id, 40));
  if (method === "PUT" && !existing) throw new Error("Mock customer tidak ditemukan.");
  const record = buildMock(input, existing);
  const withoutPrevious = existing ? mocks.filter((item) => item.id !== existing.id) : mocks;
  if (withoutPrevious.some((item) => item.id === record.id)) {
    throw new Error("ID mock sudah dipakai untuk tanggal, jam, dan paket ini.");
  }
  const nextMocks = withoutPrevious.concat(record);
  const next = writeState({ ...state, mocks: nextMocks });
  return { mock: record, mocks: next.mocks, bookings: next.bookings, blocks: next.blocks, photographers: next.photographers };
}

export function deleteAdminMock(id) {
  const state = readState();
  const next = writeState({ ...state, mocks: state.mocks.filter((item) => item.id !== id) });
  return { mocks: next.mocks, bookings: next.bookings, blocks: next.blocks, photographers: next.photographers };
}

const MAX_REVISION_ROUNDS = 3;

function pushInbox(state, entry) {
  const inbox = Array.isArray(state.adminInbox) ? state.adminInbox.slice() : [];
  inbox.unshift({ id: `in-${Date.now()}`, at: new Date().toISOString(), ...entry });
  return { ...state, adminInbox: inbox.slice(0, 100) };
}

export function submitClientRevision(phone, body) {
  const state = readState();
  const id = cleanText(body.bookingId || body.id, 40);
  const note = cleanText(body.note, 500);
  const booking = state.bookings.find((item) => item.id === id && phoneKey(item.whatsapp) === phoneKey(phone));
  if (!booking) throw new Error("Booking tidak ditemukan.");
  const stage = Number(state.progress?.[id]) || 1;
  if (stage < 9) throw new Error("Edit tambahan baru bisa diajukan setelah hasil final dirilis.");
  const revisions = { ...(state.revisions || {}) };
  const bucket = revisions[id] || { used: 0, items: [] };
  const used = Number(bucket.used) || 0;
  if (used >= MAX_REVISION_ROUNDS) throw new Error("Kuota edit tambahan (3x) untuk booking ini sudah habis.");
  if (!note) throw new Error("Tulis catatan edit yang kamu inginkan.");
  const item = {
    id: `rev-${Date.now().toString(36)}`,
    note,
    priority: Boolean(body.priority),
    order: Number(body.order) || Date.now(),
    status: "open",
    createdAt: new Date().toISOString(),
  };
  revisions[id] = { used: used + 1, items: bucket.items.concat(item) };
  let next = pushInbox(state, { type: "revision", bookingId: id, name: booking.name, message: note, priority: Boolean(body.priority) });
  writeState({ ...next, revisions });
  setUnifiedProgress(id, 7, { by: "client", note: "Revisi edit tambahan" });
  return { revisions: revisions[id], progress: 7 };
}

export function saveCentralDrive(url) {
  const next = writeState({ ...readState(), centralDriveUrl: cleanText(url, 400) });
  return { centralDriveUrl: next.centralDriveUrl };
}

export function readAdminInbox() {
  return { inbox: readState().adminInbox || [] };
}

export function submitPhotographerRetouch(photographerId, bookingId) {
  const state = readState();
  const booking = state.bookings.find((item) => item.id === bookingId && item.photographer === photographerId);
  if (!booking) throw new Error("Pesanan ini bukan penugasanmu.");
  const progress = { ...(JSON.parse(localStorage.getItem("seraye-v2") || "{}").progress || {}) };
  const next = writeState(pushInbox(state, {
    type: "retouch",
    bookingId,
    name: booking.name,
    message: "Retouch selesai — menunggu acc admin.",
    photographerId,
  }));
  setUnifiedProgress(bookingId, 8, { by: "photographer", note: "Retouch selesai — menunggu acc admin." });
  return { progress: readState().progress, notified: true, adminInbox: next.adminInbox };
}
