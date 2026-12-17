import { shiftDate } from "./admin/ui";
import { DRIVE_FOLDER_URL } from "./accountData";

export const MAX_REVISION_ROUNDS = 3;

/** Deadline pengerjaan edit (H+7 dari tanggal sesi). */
export function workDeadlineStamp(booking) {
  return booking?.date ? shiftDate(booking.date, 7) : "";
}

export function workDeadlineDiff(stamp) {
  if (!stamp) return 0;
  const end = new Date(`${stamp}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((end.getTime() - today.getTime()) / 86400000);
}

export function formatWorkDeadline(booking) {
  const stamp = workDeadlineStamp(booking);
  const diff = workDeadlineDiff(stamp);
  const when = stamp
    ? new Date(`${stamp}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })
    : "";
  if (!stamp) return "Deadline: —";
  if (diff > 1) return `Deadline: ${diff} hari lagi (${when})`;
  if (diff === 1) return `Deadline: 1 hari lagi (${when})`;
  if (diff === 0) return `Deadline: Hari ini (${when})`;
  return `Deadline: lewat ${Math.abs(diff)} hari (${when})`;
}

export function centralDriveUrl(schedule) {
  const url = String(schedule?.centralDriveUrl || "").trim();
  return url || DRIVE_FOLDER_URL;
}

export const PHOTOGRAPHER_STAGES = [
  { stage: 3, label: "Upload Image", hint: "Unggah hasil ke Google Drive admin." },
  { stage: 4, label: "Tanda Kurasi", hint: "Tandai foto yang boleh dilihat klien." },
  { stage: 7, label: "Retouching", hint: "Edit pilihan klien dan revisi tambahan." },
  { stage: 8, label: "Acc Admin", hint: "Menunggu persetujuan admin." },
  { stage: 9, label: "Final Klien", hint: "Pesanan selesai untuk klien." },
];

export function photographerStepState(globalStage, stepStage) {
  const stage = Number(globalStage) || 2;
  if (stage >= 9) return "is-done";
  if (stepStage === 3) {
    if (stage >= 7) return "is-done";
    if (stage >= 3) return "is-now";
    return "";
  }
  if (stepStage === 4) {
    if (stage >= 7) return "is-done";
    if (stage >= 4 && stage < 7) return stage === 4 ? "is-now" : "is-done";
    return "";
  }
  if (stepStage === 7) {
    if (stage > 7) return "is-done";
    if (stage === 7) return "is-now";
    return "";
  }
  if (stepStage === 8) {
    if (stage > 8) return "is-done";
    if (stage === 8) return "is-now";
    return "";
  }
  if (stepStage === 9) {
    if (stage >= 9) return "is-done";
    return "";
  }
  return "";
}

export function bookingSnapshot(booking) {
  if (!booking) return "";
  const keys = ["name", "whatsapp", "date", "startTime", "endTime", "location", "packageId", "photographer", "notes", "extraPhotos"];
  return JSON.stringify(keys.map((key) => booking[key]));
}