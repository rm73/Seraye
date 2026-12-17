const KEY = "seraye-v2";

export const MAX_STAGE = 9;

export const STAGES = [
  { id: 1, label: "DP / Lunas H-1", hint: "Pelunasan tercatat sebelum sesi (H-1)." },
  { id: 2, label: "Sesi Pemotretan", hint: "Sesi foto berlangsung; ditandai fotografer." },
  { id: 3, label: "Raw G-Drive", hint: "Foto mentah sudah diunggah ke Google Drive." },
  { id: 4, label: "Tanda Kurasi", hint: "Fotografer menandai foto yang boleh dilihat klien." },
  { id: 5, label: "Verifikasi Admin", hint: "Admin menyesuaikan tanda lalu mengunci untuk klien." },
  { id: 6, label: "Kurasi Klien", hint: "Klien memilih foto sesuai kuota paket dan add-on." },
  { id: 7, label: "Retouching", hint: "Fotografer mengedit pilihan dan catatan klien." },
  { id: 8, label: "Acc Hasil Edit", hint: "Admin mengkurasi hasil edit sebelum dirilis." },
  { id: 9, label: "Final Klien", hint: "Hasil bisa diunduh klien dengan batas waktu." },
];

const LEGACY_MAP = { 1: 2, 2: 3, 3: 6, 4: 7, 5: 9 };

export function normalizeStage(value) {
  const raw = Number(value);
  if (raw >= 1 && raw <= MAX_STAGE) return raw;
  if (raw >= 1 && raw <= 5) return LEGACY_MAP[raw] || 2;
  return 2;
}

export function stageFrom(progress, bookingId) {
  return normalizeStage(progress?.[bookingId]);
}

function readRaw() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeRaw(patch) {
  const next = { ...readRaw(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function readWorkflowBookings() {
  const data = readRaw();
  return data.workflow && typeof data.workflow === "object" ? data.workflow : {};
}

export function readWorkflow(bookingId) {
  const base = readWorkflowBookings()[bookingId];
  return {
    marks: base?.marks && typeof base.marks === "object" ? { ...base.marks } : {},
    history: Array.isArray(base?.history) ? base.history.slice() : [],
    verifiedAt: base?.verifiedAt || "",
  };
}

export function saveWorkflow(bookingId, patch) {
  const all = readWorkflowBookings();
  const current = readWorkflow(bookingId);
  const next = {
    ...current,
    ...patch,
    marks: patch.marks ? { ...current.marks, ...patch.marks } : current.marks,
    history: patch.history ? patch.history : current.history,
  };
  writeRaw({ workflow: { ...all, [bookingId]: next } });
  return next;
}

export function appendStageHistory(bookingId, stage, by = "admin", note = "") {
  const flow = readWorkflow(bookingId);
  const entry = { stage: normalizeStage(stage), at: new Date().toISOString(), by, note: String(note || "").trim() };
  return saveWorkflow(bookingId, { history: flow.history.concat(entry) });
}

export function setPhotoMark(bookingId, photoId, marked, by = "photographer") {
  const flow = readWorkflow(bookingId);
  const marks = { ...flow.marks };
  if (marked) marks[photoId] = { by, at: new Date().toISOString() };
  else delete marks[photoId];
  return saveWorkflow(bookingId, { marks });
}

export function togglePhotoMark(bookingId, photoId, by = "photographer") {
  const flow = readWorkflow(bookingId);
  const marked = Boolean(flow.marks[photoId]);
  return setPhotoMark(bookingId, photoId, !marked, by);
}

export function photographerMaySet(stage) {
  const id = normalizeStage(stage);
  return [2, 3, 4, 7].includes(id);
}

export function clientVisibleDrive(stage) {
  return normalizeStage(stage) >= 9;
}

export function clientMayCurate(stage) {
  const id = normalizeStage(stage);
  return id >= 5 && id < 7;
}

export function hydrateWorkflowFromServer(serverWorkflow) {
  if (!serverWorkflow || typeof serverWorkflow !== "object") return;
  const all = readWorkflowBookings();
  const merged = { ...all };
  Object.entries(serverWorkflow).forEach(([bookingId, flow]) => {
    if (!flow || typeof flow !== "object") return;
    const current = readWorkflow(bookingId);
    merged[bookingId] = {
      ...current,
      ...flow,
      marks: flow.marks && typeof flow.marks === "object" ? { ...flow.marks } : current.marks,
      history: Array.isArray(flow.history) ? flow.history.slice() : current.history,
    };
  });
  writeRaw({ workflow: merged });
}

export function mergeServerProgress(serverProgress) {
  if (!serverProgress || typeof serverProgress !== "object") return readRaw().progress || {};
  const current = readRaw();
  const progress = { ...(current.progress || {}), ...serverProgress };
  writeRaw({ progress });
  return progress;
}

export function ledgerAutoStatus(booking, stage) {
  if (booking?.ledgerStatus === "cancel" || booking?.cancelled || booking?.paymentStatus === "cancel") return "cancel";
  if (normalizeStage(stage) >= 9) return "selesai";
  if (booking?.paymentStatus === "pelunasan") return "lunas";
  if (booking?.paymentStatus === "dp") return "dp";
  return "dp";
}