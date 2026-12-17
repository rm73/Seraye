import { paymentNotifyKey } from "./payments";
import { normalizeStage } from "./workflow";

const KEY = "seraye-progress-seen";

function readRaw() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

function writeRaw(data) {
  localStorage.setItem(KEY, JSON.stringify(data));
}

export function progressSnapshot(booking) {
  return `${normalizeStage(booking?.stage)}|${booking?.paymentStatus || "belum"}|${paymentNotifyKey(booking?.payment, booking)}`;
}

export function seedSeenIfMissing(bookings) {
  const seen = readRaw();
  let changed = false;
  bookings.forEach((booking) => {
    if (!booking?.id) return;
    if (seen[booking.id] === undefined) {
      seen[booking.id] = progressSnapshot(booking);
      changed = true;
    }
  });
  if (changed) writeRaw(seen);
}

export function unreadBookingIds(bookings) {
  const seen = readRaw();
  const unread = new Set();
  bookings.forEach((booking) => {
    if (!booking?.id) return;
    const snap = progressSnapshot(booking);
    if (seen[booking.id] !== undefined && seen[booking.id] !== snap) unread.add(booking.id);
  });
  return unread;
}

export function markBookingSeen(booking) {
  if (!booking?.id) return;
  const seen = readRaw();
  seen[booking.id] = progressSnapshot(booking);
  writeRaw(seen);
}