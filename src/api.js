import { readProgress, setStage } from "./admin/store";
import { matchClientBooking } from "./localSchedule";
import { publishedFeedback, readFeedback, saveFeedback, setFeatured, withFeatured } from "./feedback";
import * as localSchedule from "./localSchedule";

const TOKEN_KEY = "seraye-admin-token";
let localMode;

export function adminToken() {
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

export function setAdminToken(token) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

async function request(path, { method = "GET", body, auth = false, token = "" } = {}) {
  const headers = {};
  if (body) headers["content-type"] = "application/json";
  if (auth) headers.authorization = `Bearer ${token || adminToken()}`;
  const response = await fetch(path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && auth && !token) setAdminToken("");
  if (!response.ok) {
    const error = new Error(data.message || "Permintaan gagal.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function storageMissing(error) {
  return /penyimpanan server belum terhubung/i.test(error?.message || "");
}

async function usesLocalStore() {
  if (localMode !== undefined) return localMode;
  try {
    const data = await request("/api/availability");
    localMode = data.persistent === false;
  } catch (error) {
    localMode = storageMissing(error);
  }
  return localMode;
}

export async function loadAvailability() {
  if (await usesLocalStore()) return localSchedule.publicSchedule();
  return request("/api/availability");
}

export async function createClientBooking(booking) {
  if (await usesLocalStore()) return localSchedule.createClientBooking(booking);
  try {
    return await request("/api/bookings", { method: "POST", body: booking });
  } catch (error) {
    if (!storageMissing(error)) throw error;
    localMode = true;
    return localSchedule.createClientBooking(booking);
  }
}

export function loginAdmin(body) {
  return request("/api/auth", { method: "POST", body });
}

export async function loadAdminSchedule() {
  const data = await request("/api/admin/schedule", { auth: true });
  if (data.persistent !== false) {
    localMode = false;
    return data;
  }
  localMode = true;
  return { ...localSchedule.readState(), progress: readProgress(), persistent: true };
}

async function localOrServer(localCall, serverCall) {
  if (await usesLocalStore()) return localCall();
  try {
    return await serverCall();
  } catch (error) {
    if (!storageMissing(error)) throw error;
    localMode = true;
    return localCall();
  }
}

export function saveAdminBooking(booking, method) {
  return localOrServer(
    () => localSchedule.saveAdminBooking(booking, method),
    () => request("/api/admin/bookings", { method, body: booking, auth: true }),
  );
}

export function deleteAdminBooking(id) {
  return localOrServer(
    () => localSchedule.deleteAdminBooking(id),
    () => request(`/api/admin/bookings?id=${encodeURIComponent(id)}`, { method: "DELETE", auth: true }),
  );
}

export function createBlock(block) {
  return localOrServer(
    () => localSchedule.createBlock(block),
    () => request("/api/admin/blocks", { method: "POST", body: block, auth: true }),
  );
}

export function deleteBlock(id) {
  return localOrServer(
    () => localSchedule.deleteBlock(id),
    () => request(`/api/admin/blocks?id=${encodeURIComponent(id)}`, { method: "DELETE", auth: true }),
  );
}

export function saveAdminPhotographer(photographer, method) {
  return localOrServer(
    () => localSchedule.saveAdminPhotographer(photographer, method),
    () => request("/api/admin/photographers", { method, body: photographer, auth: true }),
  );
}

export function deleteAdminPhotographer(id) {
  return localOrServer(
    () => localSchedule.deleteAdminPhotographer(id),
    () => request(`/api/admin/photographers?id=${encodeURIComponent(id)}`, { method: "DELETE", auth: true }),
  );
}

export function saveAdminMock(mock, method) {
  return localOrServer(
    () => localSchedule.saveAdminMock(mock, method),
    () => request("/api/admin/mocks", { method, body: mock, auth: true }),
  );
}

export function deleteAdminMock(id) {
  return localOrServer(
    () => localSchedule.deleteAdminMock(id),
    () => request(`/api/admin/mocks?id=${encodeURIComponent(id)}`, { method: "DELETE", auth: true }),
  );
}

const PHOTO_KEY = "seraye-photo-token";

export function photoToken() {
  return sessionStorage.getItem(PHOTO_KEY) || "";
}

export function setPhotoToken(token) {
  if (token) sessionStorage.setItem(PHOTO_KEY, token);
  else sessionStorage.removeItem(PHOTO_KEY);
}

export function loginStaff(body) {
  return request("/api/staff/login", { method: "POST", body });
}

export async function loginClient({ phone, code }) {
  if (await usesLocalStore()) {
    const booking = matchClientBooking(phone, code);
    if (!booking) {
      const error = new Error("Nomor WhatsApp atau kode booking tidak cocok.");
      error.status = 401;
      throw error;
    }
    return { name: booking.name, bookingId: booking.id, local: true };
  }
  return request("/api/client/login", { method: "POST", body: { phone, code } });
}

export async function submitClientDp(session, body) {
  const saveLocal = () => {
    if (!session?.identity || !session?.gate) {
      throw new Error("Sesi klien berakhir. Masuk lagi.");
    }
    return localSchedule.recordClientDp(session.identity, session.gate, body);
  };
  if (await usesLocalStore()) return saveLocal();
  try {
    return await request("/api/client/dp", {
      method: "POST",
      body,
      auth: true,
      token: session.clientToken,
    });
  } catch (error) {
    if (storageMissing(error) || /tidak ditemukan/i.test(error?.message || "")) {
      localMode = true;
      return saveLocal();
    }
    throw error;
  }
}

export async function loadMyBooking(session) {
  if (!session?.bookingId) throw new Error("Sesi klien berakhir. Masuk lagi.");
  if (await usesLocalStore()) {
    const booking = matchClientBooking(session.identity, session.gate);
    if (!booking || booking.id !== session.bookingId) throw new Error("Sesi klien berakhir. Masuk lagi.");
    return { booking, stage: readProgress()[booking.id] || 1 };
  }
  return request("/api/client/booking", { auth: true, token: session.clientToken });
}

export function saveServerAccounts(accounts) {
  return request("/api/admin/accounts", { method: "PUT", body: { accounts }, auth: true });
}

export function loadPhotographerSchedule() {
  return request("/api/photographer/schedule", { auth: true, token: photoToken() });
}

export function savePhotographerDrive(id, driveUrl) {
  return request("/api/photographer/drive", { method: "POST", body: { id, driveUrl }, auth: true, token: photoToken() });
}

export async function saveProgress(id, stage, asPhotographer = false) {
  if (asPhotographer) {
    return request("/api/progress", { method: "POST", body: { id, stage }, auth: true, token: photoToken() });
  }
  return localOrServer(
    () => {
      setStage(id, stage);
      return { progress: readProgress() };
    },
    () => request("/api/progress", { method: "POST", body: { id, stage }, auth: true }),
  );
}

export function combineFeedback(serverItems) {
  const map = new Map();
  const remote = Array.isArray(serverItems) ? serverItems : [];
  [...remote, ...readFeedback()].forEach((item) => {
    if (item?.id) map.set(item.id, { ...(map.get(item.id) || {}), ...item });
  });
  return withFeatured([...map.values()]);
}

export async function featureFeedback(id, featured) {
  setFeatured(id, featured);
  if (await usesLocalStore()) return { local: true };
  try {
    return await request("/api/feedback", { method: "PUT", body: { id, featured }, auth: true });
  } catch (error) {
    if (storageMissing(error) || /tidak ditemukan/i.test(error?.message || "")) return { local: true };
    throw error;
  }
}

export async function loadPublicFeedback() {
  if (await usesLocalStore()) return publishedFeedback();
  try {
    const data = await request("/api/feedback");
    const remote = Array.isArray(data.feedback) ? data.feedback : [];
    const map = new Map();
    [...remote, ...publishedFeedback()].forEach((item) => {
      if (item?.id) map.set(item.id, { ...(map.get(item.id) || {}), ...item, featured: true });
    });
    return [...map.values()];
  } catch {
    return publishedFeedback();
  }
}

export async function submitFeedback(entry) {
  if (await usesLocalStore()) {
    saveFeedback(entry);
    return { local: true };
  }
  try {
    return await request("/api/feedback", { method: "POST", body: entry });
  } catch (error) {
    if (storageMissing(error) || /tidak ditemukan/i.test(error?.message || "")) {
      saveFeedback(entry);
      return { local: true };
    }
    throw error;
  }
}
