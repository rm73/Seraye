import { formatWhatsapp, phoneKey } from "./booking";

const KEY = "seraye-client";

export const phoneDigits = phoneKey;

export function formatPhone(value) {
  return formatWhatsapp(value);
}

export function isPhone(value) {
  return /^628\d{8,12}$/.test(phoneDigits(value));
}

export function displayName() {
  return "Klien Seraye";
}

export function readSession() {
  try {
    const raw = sessionStorage.getItem(KEY) || localStorage.getItem(KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!isPhone(session?.identity)) return null;
    return {
      ...session,
      identity: formatPhone(session.identity),
      role: session.role || "client",
      photographerId: session.photographerId || "",
    };
  } catch {
    return null;
  }
}

export function writeSession(session) {
  const raw = JSON.stringify(session);
  if (session.remember) {
    localStorage.setItem(KEY, raw);
    sessionStorage.removeItem(KEY);
    return;
  }
  sessionStorage.setItem(KEY, raw);
  localStorage.removeItem(KEY);
}

export function clearSession() {
  localStorage.removeItem(KEY);
  sessionStorage.removeItem(KEY);
}
