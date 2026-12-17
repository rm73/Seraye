export const QRIS_PAYEE_NAME = "Seraye Moments";
export const PROOF_MAX_BYTES = 5 * 1024 * 1024;

/** Batas H-1: hari sebelum tanggal sesi, pukul 05.00 WIB. */
export function h1CutoffWib(dateISO) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateISO || ""))) return null;
  const [year, month, day] = dateISO.split("-").map(Number);
  const utcMs = Date.UTC(year, month - 1, day - 1, 5 - 7, 0, 0);
  return new Date(utcMs);
}

export function emptyLedger() {
  return {
    dpAmountVerified: 0,
    dpPendingAmount: 0,
    dpStatus: "belum",
    settlementStatus: "belum_bayar",
    lastRejectReason: "",
    paymentOverdue: false,
    submissions: [],
  };
}

export function ledgerFor(map, bookingId) {
  const row = map?.[bookingId];
  if (!row || typeof row !== "object") return emptyLedger();
  return {
    ...emptyLedger(),
    ...row,
    submissions: Array.isArray(row.submissions) ? row.submissions.slice() : [],
  };
}

export function isDpAccepted(ledger) {
  return ledger?.dpStatus === "diterima" && Number(ledger.dpAmountVerified) > 0;
}

export function isLunas(ledger, booking) {
  if (ledger?.settlementStatus === "lunas") return true;
  return booking?.paymentStatus === "pelunasan";
}

export function settlementDue(totalPrice, dpVerified) {
  return Math.max(0, Number(totalPrice) - Number(dpVerified || 0));
}

export function formatDeadlineWib(dateISO) {
  const cut = h1CutoffWib(dateISO);
  if (!cut) return "—";
  return cut.toLocaleString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });
}

export function daysUntilCutoff(dateISO, now = new Date()) {
  const cut = h1CutoffWib(dateISO);
  if (!cut) return null;
  return Math.ceil((cut.getTime() - now.getTime()) / 86400000);
}

export function paymentNotifyKey(ledger, booking) {
  const row = ledger || emptyLedger();
  const ps = booking?.paymentStatus || "belum";
  return `${row.dpStatus}|${row.settlementStatus}|${ps}|${row.lastRejectReason || ""}|${row.paymentOverdue ? 1 : 0}`;
}