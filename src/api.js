import { readProgress, setStage } from "./admin/store";
import { normalizeBookingId } from "./booking";
import { matchClientBooking } from "./localSchedule";
import { phoneDigits, readSession } from "./session";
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
  const raw = await response.text();
  let data = {};
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = {};
    }
  }
  if (response.status === 401 && auth && !token) setAdminToken("");
  if (!response.ok) {
    const plain = raw && !raw.trim().startsWith("<") ? raw.trim().slice(0, 180) : "";
    const error = new Error(data.message || plain || "Permintaan gagal.");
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
  const state = localSchedule.readState();
  const progress = Object.keys(state.progress || {}).length ? state.progress : readProgress();
  return { ...state, progress, persistent: true };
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

function clientLoginError() {
  const error = new Error("Nomor WhatsApp atau ID Pemesanan tidak cocok.");
  error.status = 401;
  return error;
}

function localClientLogin(phone, bookingIdOrCode) {
  const booking = matchClientBooking(phone, bookingIdOrCode);
  if (!booking) return null;
  return { name: booking.name, bookingId: booking.id, local: true };
}

export async function loginClient({ phone, bookingId }) {
  const body = { phone: phoneDigits(phone), bookingId: normalizeBookingId(bookingId) };
  if (await usesLocalStore()) {
    const local = localClientLogin(body.phone, body.bookingId);
    if (local) return local;
    try {
      return await request("/api/client/login", { method: "POST", body });
    } catch (error) {
      throw error.status === 401 ? clientLoginError() : error;
    }
  }
  try {
    return await request("/api/client/login", { method: "POST", body });
  } catch (error) {
    if (error.status === 401) {
      const local = localClientLogin(body.phone, body.bookingId);
      if (local) return local;
      throw clientLoginError();
    }
    throw error;
  }
}

export async function submitClientDp(session, body) {
  const payload = {
    bookingId: body.bookingId || session.bookingId,
    bookingFee: body.bookingFee,
    proofName: body.proof?.name || body.paymentProofName || "",
    proofMime: body.proof?.mime || "",
    proofData: body.proof?.src || body.proofData || "",
  };
  if (await usesLocalStore()) {
    return localSchedule.submitLocalDp(session.identity, payload);
  }
  return request("/api/client/dp", { method: "POST", body: payload, auth: true, token: session.clientToken });
}

export async function submitClientSettlement(session, body) {
  const payload = {
    bookingId: body.bookingId || session.bookingId,
    amount: body.amount,
    proofName: body.proof?.name || "",
    proofMime: body.proof?.mime || "",
    proofData: body.proof?.src || "",
  };
  if (await usesLocalStore()) {
    return localSchedule.submitLocalSettlement(session.identity, payload);
  }
  return request("/api/client/settlement", { method: "POST", body: payload, auth: true, token: session.clientToken });
}

export async function reviewPayment(body) {
  if (await usesLocalStore()) return localSchedule.reviewLocalPayment(body);
  return request("/api/admin/payment-review", { method: "POST", body, auth: true });
}

export function paymentProofUrl(bookingId, submissionId) {
  return `/api/payment-proof?bookingId=${encodeURIComponent(bookingId)}&submissionId=${encodeURIComponent(submissionId)}`;
}

export async function loadMyBooking(session) {
  if (!session?.bookingId) throw new Error("Sesi klien berakhir. Masuk lagi.");
  if (await usesLocalStore()) {
    const booking = matchClientBooking(session.identity, session.bookingId);
    if (!booking || booking.id !== session.bookingId) throw new Error("Sesi klien berakhir. Masuk lagi.");
    return { booking, stage: readProgress()[booking.id] || 1 };
  }
  return request("/api/client/booking", { auth: true, token: session.clientToken });
}

export async function loadClientBookings(session) {
  if (!session?.bookingId || !session?.identity) throw new Error("Sesi klien berakhir. Masuk lagi.");
  if (await usesLocalStore()) {
    return localSchedule.listClientBookingPayloads(session.identity, session.bookingId);
  }
  return request("/api/client/bookings", { auth: true, token: session.clientToken });
}

export async function postWorkflowAction(body, { photographer = false } = {}) {
  if (await usesLocalStore()) {
    const session = readSession();
    return localSchedule.postWorkflow({
      bookingId: body.bookingId || body.id,
      action: body.action,
      photoId: body.photoId,
      photographerId: photographer ? session?.photographerId : "",
    });
  }
  return request("/api/workflow", {
    method: "POST",
    body,
    auth: true,
    token: photographer ? photoToken() : adminToken(),
  });
}

export async function submitClientCuration(session, body) {
  if (await usesLocalStore()) {
    return localSchedule.submitClientCuration(session.identity, body);
  }
  return request("/api/client/curation", { method: "POST", body, auth: true, token: session.clientToken });
}

export function saveServerAccounts(accounts) {
  return request("/api/admin/accounts", { method: "POST", body: { accounts }, auth: true });
}

export async function loadPhotographerSchedule() {
  if (await usesLocalStore()) {
    const state = localSchedule.readState();
    const session = readSession();
    const photographerId = session?.photographerId || "";
    const progress = Object.keys(state.progress || {}).length ? state.progress : readProgress();
    return {
      photographerId,
      photographers: state.photographers,
      bookings: state.bookings
        .filter((booking) => booking.photographer === photographerId)
        .map((booking) => {
          const { whatsapp, ...rest } = booking;
          return rest;
        }),
      blocks: state.blocks,
      progress,
      revisions: state.revisions || {},
      bookingArchives: state.bookingArchives || {},
      centralDriveUrl: state.centralDriveUrl || "",
      workflow: state.workflow || {},
    };
  }
  return request("/api/photographer/schedule", { auth: true, token: photoToken() });
}

export function savePhotographerDrive(id, driveUrl) {
  return request("/api/photographer/drive", { method: "POST", body: { id, driveUrl }, auth: true, token: photoToken() });
}

export async function submitPhotographerRetouch(id, note = "") {
  if (await usesLocalStore()) {
    const session = readSession();
    return localSchedule.submitPhotographerRetouch(session?.photographerId || "S", id);
  }
  return request("/api/photographer/retouch-submit", {
    method: "POST",
    body: { id, note },
    auth: true,
    token: photoToken(),
  });
}

export async function submitClientRevision(session, body) {
  if (await usesLocalStore()) {
    return localSchedule.submitClientRevision(session.identity, body);
  }
  return request("/api/client/revisions", { method: "POST", body, auth: true, token: session.clientToken });
}

export async function loadGalleryAccess(code) {
  if (await usesLocalStore()) {
    const state = localSchedule.readState();
    const key = String(code || "").trim().toUpperCase();
    const booking = state.bookings.find((item) => String(item.accessCode || "").toUpperCase() === key);
    if (!booking) throw new Error("Kode akses tidak dikenali.");
    const progress = readProgress();
    const stage = Number(progress[booking.id]) || 1;
    const photos = Array.isArray(booking.photos) ? booking.photos : [];
    return {
      name: booking.name,
      packageName: booking.packageName,
      location: booking.location,
      dateLabel: new Date(`${booking.date}T00:00:00`).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
      driveUrl: stage >= 9 ? (booking.driveUrl || state.centralDriveUrl) : "",
      photos,
    };
  }
  return request(`/api/gallery/access?code=${encodeURIComponent(code)}`);
}

export async function saveCentralDrive(centralDriveUrl) {
  if (await usesLocalStore()) return localSchedule.saveCentralDrive(centralDriveUrl);
  return request("/api/admin/central-drive", { method: "POST", body: { centralDriveUrl }, auth: true });
}

export async function loadAdminInbox() {
  if (await usesLocalStore()) return localSchedule.readAdminInbox();
  return request("/api/admin/inbox", { auth: true });
}

export function clearAdminInbox() {
  return request("/api/admin/inbox", { method: "DELETE", auth: true });
}

export async function saveProgress(id, stage, asPhotographer = false) {
  if (asPhotographer) {
    return request("/api/progress", { method: "POST", body: { id, stage }, auth: true, token: photoToken() });
  }
  return localOrServer(
    () => {
      const progress = localSchedule.setUnifiedProgress(id, stage, {
        by: asPhotographer ? "photographer" : "admin",
      });
      return { progress };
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
