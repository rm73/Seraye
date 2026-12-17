import { PROOF_MAX_BYTES } from "./payments";

const KEY = "seraye-payment-proofs";

function readAll() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function readPaymentProof(id) {
  return readAll()[id] || null;
}

export function savePaymentProof(id, proof) {
  const all = readAll();
  all[id] = proof;
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function fileToProof(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("Pilih file bukti."));
      return;
    }
    if (file.size > PROOF_MAX_BYTES) {
      reject(new Error("Bukti maksimal 5 MB."));
      return;
    }
    const mime = file.type || "";
    const ok = mime.startsWith("image/") || mime === "application/pdf";
    if (!ok) {
      reject(new Error("Bukti harus JPG, PNG, atau PDF."));
      return;
    }
    if (mime === "application/pdf") {
      const reader = new FileReader();
      reader.onload = () => resolve({
        name: file.name,
        mime,
        src: String(reader.result),
        uploadedAt: new Date().toISOString(),
      });
      reader.onerror = () => reject(new Error("Bukti pembayaran tidak bisa dibaca."));
      reader.readAsDataURL(file);
      return;
    }
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const max = 1200;
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve({
        name: file.name,
        mime: "image/jpeg",
        src: canvas.toDataURL("image/jpeg", 0.72),
        uploadedAt: new Date().toISOString(),
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Bukti pembayaran tidak bisa dibaca."));
    };
    image.src = url;
  });
}