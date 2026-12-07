const KEY = "seraye-gallery-uploads";

function empty() {
  return { wisuda: [], prewisuda: [] };
}

export function readGalleryUploads() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!parsed || typeof parsed !== "object") return empty();
    return {
      wisuda: Array.isArray(parsed.wisuda) ? parsed.wisuda : [],
      prewisuda: Array.isArray(parsed.prewisuda) ? parsed.prewisuda : [],
    };
  } catch {
    return empty();
  }
}

function write(next) {
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function addGalleryPhotos(group, photos) {
  const current = readGalleryUploads();
  const bucket = group === "prewisuda" ? "prewisuda" : "wisuda";
  current[bucket] = [...photos, ...current[bucket]];
  return write(current);
}

export function removeGalleryPhoto(group, id) {
  const current = readGalleryUploads();
  const bucket = group === "prewisuda" ? "prewisuda" : "wisuda";
  current[bucket] = current[bucket].filter((item) => item.id !== id);
  return write(current);
}

export function fileToPhoto(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const max = 1400;
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve({
        id: `up${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        src: canvas.toDataURL("image/jpeg", 0.82),
        alt: file.name.replace(/\.[^.]+$/, ""),
        width: canvas.width,
        height: canvas.height,
        createdAt: new Date().toISOString(),
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Foto tidak bisa dibaca."));
    };
    image.src = url;
  });
}
