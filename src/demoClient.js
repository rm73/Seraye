import { phoneKey } from "./booking";

/** Kredensial demo — masuk klien: nomor WA + ID Pemesanan (kata sandi fotografer dikosongkan). */
export const SERAYE_DEMO_CLIENT = {
  phone: "081800012345",
  bookingId: "181220261200SKJP",
  accessCode: "SERAYEDEMO",
};

export function buildSerayeDemoClientBooking() {
  const { phone, bookingId, accessCode } = SERAYE_DEMO_CLIENT;
  return {
    id: bookingId,
    name: "Demo Klien Seraye",
    whatsapp: phone,
    date: "2026-12-20",
    startTime: "12:00",
    endTime: "13:00",
    packageId: "sekejap",
    packageName: "Sekejap",
    packageCode: "SKJP",
    minutes: 60,
    editedPhotos: 7,
    location: "Titik demo — Kampus Seraye",
    notes: "Akun contoh untuk meninjau halaman klien.",
    extraPhotos: 0,
    includeMua: false,
    makeupDate: "",
    makeupTime: "",
    hairStyle: "",
    muaAddress: "",
    muaMap: "",
    totalPrice: 329000,
    bookingFee: 100000,
    paymentStatus: "dp",
    accessCode,
    driveUrl: "",
    photographer: "A",
    sortOrder: 1,
    source: "admin",
    createdAt: "2026-12-18T10:00:00.000Z",
  };
}

export function isSerayeDemoClientPhone(value) {
  return phoneKey(value) === phoneKey(SERAYE_DEMO_CLIENT.phone);
}

export function mergeSerayeDemoClientBooking(state) {
  const demo = buildSerayeDemoClientBooking();
  const bookings = Array.isArray(state.bookings) ? state.bookings.slice() : [];
  if (bookings.some((item) => item.id === demo.id)) return state;
  const progress = { ...(state.progress || {}), [demo.id]: 5 };
  return { ...state, bookings: bookings.concat(demo), progress };
}