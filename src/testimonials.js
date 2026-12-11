const KEY = "seraye-testimonials";

function readAll() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(items) {
  localStorage.setItem(KEY, JSON.stringify(items));
  return items;
}

export function readTestimonials() {
  return readAll().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function publishedTestimonials() {
  return readTestimonials().filter((item) => item.status === "published");
}

export function submitTestimonial({ name, message, rating }) {
  const entry = {
    id: `tm${Date.now().toString(36)}`,
    name: String(name || "").trim().slice(0, 80),
    message: String(message || "").trim().slice(0, 500),
    rating: Math.min(5, Math.max(1, Number(rating) || 5)),
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  if (entry.name.length < 2 || entry.message.length < 8) {
    throw new Error("Nama dan testimoni perlu diisi.");
  }
  return writeAll([entry, ...readAll()]);
}

export function saveTestimonial(entry) {
  const items = readAll();
  const next = {
    id: entry.id || `tm${Date.now().toString(36)}`,
    name: String(entry.name || "").trim().slice(0, 80),
    message: String(entry.message || "").trim().slice(0, 500),
    rating: Math.min(5, Math.max(1, Number(entry.rating) || 5)),
    status: entry.status === "published" ? "published" : "pending",
    createdAt: entry.createdAt || new Date().toISOString(),
  };
  const index = items.findIndex((item) => item.id === next.id);
  if (index >= 0) items[index] = next;
  else items.unshift(next);
  return writeAll(items);
}

export function deleteTestimonial(id) {
  return writeAll(readAll().filter((item) => item.id !== id));
}
