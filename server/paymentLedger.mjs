import { clampBookingFee } from "../src/booking.js";
import { h1CutoffWib, isDpAccepted, emptyLedger, ledgerFor, settlementDue } from "../src/payments.js";
import { saveProofFile } from "./paymentProofs.mjs";
import { normalizePhotographers } from "../src/schedule.js";

async function storeProof(bookingId, submissionId, proof, ext) {
  try {
    const saved = await saveProofFile(bookingId, submissionId, proof.buffer, ext);
    return { storageKey: saved.storageKey, proofData: "" };
  } catch {
    return {
      storageKey: `inline:${submissionId}`,
      proofData: `data:${proof.mime};base64,${proof.buffer.toString("base64")}`,
    };
  }
}

function pushInbox(state, entry) {
  const inbox = Array.isArray(state.adminInbox) ? state.adminInbox.slice() : [];
  inbox.unshift({ id: `in-${Date.now()}`, at: new Date().toISOString(), ...entry });
  return { ...state, adminInbox: inbox.slice(0, 100) };
}

export function paymentMap(state) {
  return state.paymentLedger && typeof state.paymentLedger === "object" ? state.paymentLedger : {};
}

export function writeLedger(state, bookingId, patch) {
  const map = { ...paymentMap(state) };
  const current = ledgerFor(map, bookingId);
  map[bookingId] = { ...current, ...patch, submissions: patch.submissions || current.submissions };
  return { ...state, paymentLedger: map };
}

function syncBookingPaymentFields(state, bookingId) {
  const booking = state.bookings.find((item) => item.id === bookingId);
  if (!booking) return state;
  const ledger = ledgerFor(paymentMap(state), bookingId);
  let paymentStatus = booking.paymentStatus || "belum";
  let bookingFee = Number(booking.bookingFee) || 0;
  if (isDpAccepted(ledger)) {
    paymentStatus = paymentStatus === "pelunasan" ? "pelunasan" : "dp";
    bookingFee = Number(ledger.dpAmountVerified) || bookingFee;
  } else if (ledger.dpStatus === "menunggu_verifikasi") {
    paymentStatus = "belum";
  } else if (ledger.settlementStatus === "lunas") {
    paymentStatus = "pelunasan";
  }
  const index = state.bookings.findIndex((item) => item.id === bookingId);
  const bookings = state.bookings.slice();
  bookings[index] = { ...booking, paymentStatus, bookingFee };
  return { ...state, bookings };
}

function parseProofPayload(body) {
  const name = String(body.proofName || body.paymentProofName || "bukti.jpg").slice(0, 120);
  const data = String(body.proofData || body.proof || "");
  let buffer;
  let mime = String(body.proofMime || "").slice(0, 80);
  if (data.startsWith("data:")) {
    const match = /^data:([^;]+);base64,(.+)$/i.exec(data);
    if (!match) throw Object.assign(new Error("Format bukti tidak dikenali."), { status: 400 });
    mime = mime || match[1];
    buffer = Buffer.from(match[2], "base64");
  } else if (data) {
    buffer = Buffer.from(data, "base64");
  } else {
    throw Object.assign(new Error("Bukti pembayaran wajib diunggah."), { status: 400 });
  }
  if (buffer.length > 5 * 1024 * 1024) {
    throw Object.assign(new Error("Bukti maksimal 5 MB."), { status: 400 });
  }
  if (!mime) mime = "image/jpeg";
  const ok = mime.startsWith("image/") || mime === "application/pdf";
  if (!ok) throw Object.assign(new Error("Bukti harus JPG, PNG, atau PDF."), { status: 400 });
  return { name, buffer, mime };
}

export async function submitDp(state, booking, body, packages) {
  const map = paymentMap(state);
  const ledger = ledgerFor(map, booking.id);
  if (ledger.dpStatus === "diterima") {
    throw Object.assign(new Error("DP sudah dikonfirmasi admin. Tidak bisa mengubah nominal."), { status: 403 });
  }
  if (ledger.dpStatus === "menunggu_verifikasi") {
    throw Object.assign(new Error("Bukti DP masih menunggu verifikasi admin."), { status: 409 });
  }
  const selected = packages.find((item) => item.id === booking.packageId);
  const amount = clampBookingFee(booking.totalPrice, selected?.includesMua, body.bookingFee);
  const proof = parseProofPayload(body);
  const submissionId = `pay-${Date.now().toString(36)}`;
  const ext = proof.mime === "application/pdf" ? "pdf" : "jpg";
  const stored = await storeProof(booking.id, submissionId, proof, ext);
  const submission = {
    id: submissionId,
    kind: "dp",
    amount,
    fileName: proof.name,
    mime: proof.mime,
    storageKey: stored.storageKey,
    proofData: stored.proofData || "",
    status: "menunggu_verifikasi",
    uploadedAt: new Date().toISOString(),
    decidedAt: "",
    decidedBy: "",
    rejectReason: "",
  };
  let next = writeLedger(state, booking.id, {
    dpPendingAmount: amount,
    dpStatus: "menunggu_verifikasi",
    lastRejectReason: "",
    submissions: ledger.submissions.concat(submission),
  });
  next = pushInbox(next, {
    type: "payment",
    bookingId: booking.id,
    name: booking.name,
    message: `Bukti DP ${amount} menunggu verifikasi.`,
    submissionId,
  });
  return syncBookingPaymentFields(next, booking.id);
}

export async function submitSettlement(state, booking) {
  const ledger = ledgerFor(paymentMap(state), booking.id);
  if (!isDpAccepted(ledger)) {
    throw Object.assign(new Error("DP harus dikonfirmasi admin sebelum pelunasan."), { status: 403 });
  }
  if (ledger.settlementStatus === "menunggu_verifikasi") {
    throw Object.assign(new Error("Bukti pelunasan masih menunggu verifikasi."), { status: 409 });
  }
  if (ledger.settlementStatus === "lunas") {
    throw Object.assign(new Error("Pelunasan sudah lunas."), { status: 403 });
  }
  return { amount: settlementDue(booking.totalPrice, ledger.dpAmountVerified), ledger };
}

export async function submitSettlementWithProof(state, booking, body) {
  const { amount, ledger } = await submitSettlement(state, booking);
  const proof = parseProofPayload(body);
  if (Number(body.amount) && Number(body.amount) !== amount) {
    throw Object.assign(new Error(`Nominal pelunasan harus ${amount}.`), { status: 400 });
  }
  const submissionId = `pay-${Date.now().toString(36)}`;
  const ext = proof.mime === "application/pdf" ? "pdf" : "jpg";
  const stored = await storeProof(booking.id, submissionId, proof, ext);
  const submission = {
    id: submissionId,
    kind: "pelunasan",
    amount,
    fileName: proof.name,
    mime: proof.mime,
    storageKey: stored.storageKey,
    proofData: stored.proofData || "",
    status: "menunggu_verifikasi",
    uploadedAt: new Date().toISOString(),
    decidedAt: "",
    decidedBy: "",
    rejectReason: "",
  };
  let next = writeLedger(state, booking.id, {
    settlementStatus: "menunggu_verifikasi",
    lastRejectReason: "",
    submissions: ledger.submissions.concat(submission),
  });
  next = pushInbox(next, {
    type: "payment",
    bookingId: booking.id,
    name: booking.name,
    message: `Bukti pelunasan ${amount} menunggu verifikasi.`,
    submissionId,
  });
  return syncBookingPaymentFields(next, booking.id);
}

export function reviewSubmission(state, bookingId, submissionId, action, reason, adminLabel = "admin") {
  const ledger = ledgerFor(paymentMap(state), bookingId);
  const index = ledger.submissions.findIndex((item) => item.id === submissionId);
  if (index < 0) throw Object.assign(new Error("Pengajuan pembayaran tidak ditemukan."), { status: 404 });
  const submission = ledger.submissions[index];
  if (submission.status !== "menunggu_verifikasi") {
    throw Object.assign(new Error("Pengajuan ini sudah diputuskan."), { status: 409 });
  }
  const submissions = ledger.submissions.slice();
  const now = new Date().toISOString();
  if (action === "tolak") {
    const rejectReason = String(reason || "").trim();
    if (!rejectReason) throw Object.assign(new Error("Alasan penolakan wajib diisi."), { status: 400 });
    submissions[index] = {
      ...submission,
      status: "ditolak",
      decidedAt: now,
      decidedBy: adminLabel,
      rejectReason,
    };
    const patch = {
      submissions,
      lastRejectReason: rejectReason,
    };
    if (submission.kind === "dp") patch.dpStatus = "ditolak";
    else patch.settlementStatus = "ditolak";
    let next = writeLedger(state, bookingId, patch);
    return syncBookingPaymentFields(next, bookingId);
  }
  if (action === "terima") {
    submissions[index] = {
      ...submission,
      status: "diterima",
      decidedAt: now,
      decidedBy: adminLabel,
      rejectReason: "",
    };
    const patch = { submissions, lastRejectReason: "" };
    if (submission.kind === "dp") {
      patch.dpStatus = "diterima";
      patch.dpAmountVerified = submission.amount;
      patch.dpPendingAmount = 0;
    } else {
      patch.settlementStatus = "lunas";
    }
    let next = writeLedger(state, bookingId, patch);
    return syncBookingPaymentFields(next, bookingId);
  }
  throw Object.assign(new Error("Keputusan tidak dikenali."), { status: 400 });
}

export function applyPaymentAutomation(state, now = new Date()) {
  let next = state;
  (state.bookings || []).forEach((booking) => {
    if (!booking?.date) return;
    const cutoff = h1CutoffWib(booking.date);
    if (!cutoff) return;
    const ledger = ledgerFor(paymentMap(next), booking.id);
    const paymentOverdue = now.getTime() >= cutoff.getTime() && ledger.settlementStatus !== "lunas";
    if (paymentOverdue && !ledger.paymentOverdue) {
      next = writeLedger(next, booking.id, { paymentOverdue: true });
      next = pushInbox(next, {
        type: "payment-overdue",
        bookingId: booking.id,
        name: booking.name,
        message: "Lewat H-1 (05.00 WIB) belum lunas. Kontak fotografer tetap terkunci.",
      });
    } else if (!paymentOverdue && ledger.paymentOverdue) {
      next = writeLedger(next, booking.id, { paymentOverdue: false });
    }
    if (now.getTime() >= cutoff.getTime() && ledger.dpStatus === "menunggu_verifikasi") {
      const pending = ledger.submissions.filter((item) => item.kind === "dp" && item.status === "menunggu_verifikasi");
      const last = pending[pending.length - 1];
      if (last) {
        next = reviewSubmission(next, booking.id, last.id, "terima", "", "otomatis-h1");
        const after = ledgerFor(paymentMap(next), booking.id);
        const subs = after.submissions.map((item) => (
          item.id === last.id ? { ...item, decidedBy: "otomatis-h1", autoApproved: true } : item
        ));
        next = writeLedger(next, booking.id, { submissions: subs });
      }
    }
  });
  return next;
}

export function clientPhotographerContact(state, booking) {
  const ledger = ledgerFor(paymentMap(state), booking.id);
  if (ledger.settlementStatus !== "lunas" && booking.paymentStatus !== "pelunasan") return null;
  const photographers = normalizePhotographers(state.photographers);
  const match = photographers.find((item) => item.id === booking.photographer);
  if (!match) return { name: "Fotografer", phone: "", locked: false };
  return { name: match.name, phone: match.phone, locked: false };
}

export function sanitizeBookingForClient(state, booking) {
  const ledger = ledgerFor(paymentMap(state), booking.id);
  const contact = clientPhotographerContact(state, booking);
  const cutoff = h1CutoffWib(booking.date);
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