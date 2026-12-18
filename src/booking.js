import { SERAYE_WHATSAPP } from "./config.js";
import { MUA_DP, STANDARD_DP } from "./data.js";

export function rupiah(amount) {
  return `Rp${Number(amount).toLocaleString("id-ID")}`;
}

export function clampBookingFee(totalPrice, includesMua, requested) {
  const min = includesMua ? MUA_DP : STANDARD_DP;
  const max = Math.max(min, Math.floor(Number(totalPrice) * 0.8) || min);
  const raw = Number(requested);
  const stepped = Math.round((Number.isFinite(raw) ? raw : min) / 10000) * 10000;
  return Math.min(max, Math.max(min, stepped));
}

export function makeAccessCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  return Array.from(bytes, (value) => alphabet[value % alphabet.length]).join("");
}

export function sameCode(left, right) {
  const a = String(left || "").trim().toUpperCase();
  const b = String(right || "").trim().toUpperCase();
  const length = Math.max(a.length, b.length);
  let diff = a.length === b.length ? 0 : 1;
  for (let index = 0; index < length; index += 1) {
    diff |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return diff === 0 && a.length >= 6;
}

export function normalizeBookingId(value) {
  return String(value || "").trim().toUpperCase();
}

export function isBookingId(value) {
  const id = normalizeBookingId(value);
  return id.length >= 12 && /^[0-9A-Z]+$/.test(id);
}

export function buildBookingId({ date, startTime, code }) {
  const [year, month, day] = date.split("-");
  const start = startTime.slice(0, 5).replace(":", "");
  return `${day}${month}${year}${start}${code}`;
}

export function buildMockId({ date, startTime, packageName }) {
  const [year, month, day] = String(date || "").split("-");
  const start = String(startTime || "").slice(0, 5).replace(":", "");
  const name = String(packageName || "").replace(/\s+/g, "");
  if (!day || !month || !year || start.length < 4 || !name) return "";
  return `M${day}${month}${year}${start}${name}`.slice(0, 40);
}

export function isGoogleMapsLink(value) {
  return /https?:\/\/(?:maps\.app\.goo\.gl\/\S*|goo\.gl\/maps\S*|(?:www\.)?google\.(?:com|co\.id)\/maps\S*|maps\.google\.(?:com|co\.id)\S*)/i.test(String(value || "").trim());
}

export function buildWhatsAppMessage({
  name,
  bookingId,
  location,
  notes,
  packageName,
  includeMua,
  extraPhotos,
  extraPhotoFee,
  makeupDate,
  makeupTime,
  hairStyle,
  muaAddress,
  muaMap,
  total,
  dp,
}) {
  const hasMua = Boolean(includeMua || makeupDate || makeupTime || hairStyle || muaAddress || muaMap);
  const lines = [
    `Halo Min, saya sudah booking atas nama ${name.trim()} dengan detail pemesanan seperti berikut.`,
    "",
    `ID Pemesanan: ${bookingId}`,
    packageName ? `Paket: ${packageName}` : "",
    includeMua ? "Include Paket MUA" : "",
    extraPhotos ? `Add-on edit foto: ${extraPhotos} foto (${rupiah(extraPhotoFee)})` : "",
    `Titik Lokasi: ${location.trim() || "-"}`,
  ];
  if (hasMua) {
    lines.push(
      "",
      "Info MUA-----------------------------------------------------------------",
      makeupDate ? `Tanggal make up: ${makeupDate}` : "",
      makeupTime ? `Jam make up: ${makeupTime}` : "",
      hairStyle ? `Hijabdo/Hairdo: ${hairStyle}` : "",
      muaAddress ? `Alamat lengkap MUA: ${muaAddress}` : "",
      muaMap ? `Google Maps: ${muaMap}` : "",
      "---------------------------------------------------------------------------",
    );
  }
  lines.push(
    `Pesan: ${notes.trim() || "-"}`,
    total ? `Total: ${rupiah(total)}` : "",
    dp ? `DP: ${rupiah(dp)}` : "",
    "",
    "Jika ada kendala dalam pembokingan bisa menghubungi admin.",
    "Ditunggu konfirmasi lebih lanjutnya, Min.",
  );
  return lines.filter((line) => line !== "").join("\n");
}

export function buildWhatsAppUrl(message, phone = SERAYE_WHATSAPP) {
  let digits = String(phone || SERAYE_WHATSAPP).replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  const text = encodeURIComponent(message);
  if (!digits) return `https://api.whatsapp.com/send?text=${text}`;
  return `https://wa.me/${digits}?text=${text}`;
}

export function phoneKey(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("62")) return digits;
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits ? `62${digits}` : "";
}

export function formatWhatsapp(value) {
  const digits = phoneKey(value);
  return digits.startsWith("62") ? `0${digits.slice(2)}` : "";
}

export function isClientLoginCode(value) {
  const code = normalizeBookingId(value);
  if (isBookingId(code)) return true;
  return /^[A-Z2-9]{6,10}$/.test(code);
}

export function isActiveWhatsApp(value) {
  const digits = value.replace(/\D/g, "");
  return /^(08\d{8,12}|628\d{8,12})$/.test(digits);
}

export function todayStamp() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function shiftStamp(stamp, days) {
  const [year, month, day] = stamp.split("-").map(Number);
  const date = new Date(year, month - 1, day + days);
  const nextMonth = String(date.getMonth() + 1).padStart(2, "0");
  const nextDay = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${nextMonth}-${nextDay}`;
}
