import { normalizePhotographers } from "../src/schedule.js";

export const SERAYE_DEMO_PHOTOGRAPHER = {
  photographer: {
    id: "S",
    name: "seraye-fotographer",
    phone: "08123456789",
    notes: "Akun demo fotografer Seraye",
  },
  account: {
    id: "acc-seraye-fotographer",
    name: "seraye-fotographer",
    role: "photographer",
    phone: "08123456789",
    password: "foto-foto",
    lastLoginAt: "",
    online: false,
    locked: false,
    photographerId: "S",
  },
};

function phoneKey(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("62")) return digits;
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits ? `62${digits}` : "";
}

export function mergeSerayePhotographerAccount(state) {
  const key = phoneKey(SERAYE_DEMO_PHOTOGRAPHER.account.phone);
  const accounts = Array.isArray(state.accounts) ? state.accounts.slice() : [];
  const hasAccount = accounts.some((item) => phoneKey(item.phone) === key);
  if (hasAccount) return state;

  const photographers = normalizePhotographers(state.photographers);
  const { photographer, account } = SERAYE_DEMO_PHOTOGRAPHER;
  const hasPhotographer = photographers.some((item) => item.id === photographer.id);
  const nextPhotographers = hasPhotographer
    ? photographers.map((item) => (item.id === photographer.id ? { ...item, ...photographer } : item))
    : photographers.concat(photographer);

  return {
    ...state,
    photographers: nextPhotographers,
    accounts: accounts.concat(account),
  };
}