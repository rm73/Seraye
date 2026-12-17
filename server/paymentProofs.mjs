import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

function proofsRoot() {
  return process.env.PAYMENT_PROOFS_PATH || path.join(process.cwd(), "data", "payment-proofs");
}

export async function saveProofFile(bookingId, submissionId, buffer, ext) {
  const dir = path.join(proofsRoot(), bookingId);
  await mkdir(dir, { recursive: true });
  const safeExt = ext.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin";
  const file = path.join(dir, `${submissionId}.${safeExt}`);
  await writeFile(file, buffer);
  return { storageKey: `${bookingId}/${submissionId}.${safeExt}` };
}

export async function readProofFile(storageKey) {
  const safe = String(storageKey || "").replace(/\.\./g, "");
  const file = path.join(proofsRoot(), safe);
  return readFile(file);
}

export function mimeFromName(name) {
  const lower = String(name || "").toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}