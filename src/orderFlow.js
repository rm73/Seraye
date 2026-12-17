import { drivePhotoSrc, drivePhotos } from "./accountData";
import { normalizeStage, STAGES } from "./workflow";

export function emptyWorkflowEntry() {
  return { marks: {}, history: [], verifiedAt: "", submittedAt: "", retouchDoneAt: "" };
}

export function workflowEntry(map, bookingId) {
  const base = map?.[bookingId];
  if (!base || typeof base !== "object") return emptyWorkflowEntry();
  return {
    marks: base.marks && typeof base.marks === "object" ? { ...base.marks } : {},
    history: Array.isArray(base.history) ? base.history.slice() : [],
    verifiedAt: base.verifiedAt || "",
    submittedAt: base.submittedAt || "",
    retouchDoneAt: base.retouchDoneAt || "",
  };
}

export function galleryForBooking(booking, workflowMap, stage) {
  const normalized = normalizeStage(stage);
  const flow = workflowEntry(workflowMap, booking.id);
  const base = Array.isArray(booking.photos) && booking.photos.length ? booking.photos : drivePhotos;
  if (normalized >= 5 && normalized < 9) {
    return base
      .filter((photo) => flow.marks[photo.id])
      .map((photo) => ({
        ...photo,
        src: photo.src || drivePhotoSrc(photo.id, 800),
      }));
  }
  if (normalized >= 9) {
    return (Array.isArray(booking.photos) && booking.photos.length ? booking.photos : base).map((photo) => ({
      ...photo,
      src: photo.src || drivePhotoSrc(photo.id, 800),
    }));
  }
  return [];
}

export function applyClientPicks(booking, picks, workflowMap) {
  const flow = workflowEntry(workflowMap, booking.id);
  const pool = Array.isArray(booking.photos) && booking.photos.length ? booking.photos : drivePhotos;
  const selectedIds = new Set(Object.keys(picks || {}));
  const photos = pool
    .filter((photo) => selectedIds.has(photo.id) && flow.marks[photo.id])
    .map((photo) => ({
      id: photo.id,
      name: photo.name || photo.id,
      src: photo.src || drivePhotoSrc(photo.id, 800),
      note: String(picks[photo.id] || "").trim(),
    }));
  return photos;
}

export function stageLabel(stage) {
  const id = normalizeStage(stage);
  return STAGES[id - 1]?.label || `Tahap ${id}`;
}

export function roleStageHint(role, stage) {
  const id = normalizeStage(stage);
  if (role === "client") {
    if (id < 3) return "Menunggu sesi dan unggahan foto.";
    if (id < 5) return "Fotografer/admin sedang menyiapkan kurasi.";
    if (id === 5 || id === 6) return "Pilih foto untuk diedit di menu Review Foto.";
    if (id === 7 || id === 8) return "Fotografer mengedit; hasil akan dirilis setelah acc admin.";
    return "Unduh hasil final dari dashboard.";
  }
  if (role === "photographer") {
    if (id < 2) return "Menunggu pelunasan klien.";
    if (id === 2) return "Tandai sesi selesai setelah pemotretan.";
    if (id === 3) return "Unggah raw ke Drive terpusat lalu update tahap.";
    if (id === 4) return "Tandai foto kurasi lalu kirim ke admin.";
    if (id < 7) return "Menunggu kurasi klien.";
    if (id === 7) return "Edit pilihan klien lalu submit ke admin.";
    if (id === 8) return "Menunggu acc admin.";
    return "Pesanan selesai untuk klien.";
  }
  if (id === 4) return "Verifikasi tanda fotografer lalu buka kurasi klien.";
  if (id === 6) return "Pantau kurasi klien atau dorong ke retouch.";
  if (id === 8) return "Acc hasil edit lalu rilis Drive ke klien.";
  return STAGES[id - 1]?.hint || "";
}