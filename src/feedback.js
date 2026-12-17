const KEY = "seraye-feedback";
const PICK_KEY = "seraye-feedback-picks";

export function featuredIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PICK_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function withFeatured(items) {
  const picks = new Set(featuredIds());
  return items.map((item) => ({ ...item, featured: Boolean(item.featured) || picks.has(item.id) }));
}

export function readFeedback() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveFeedback(entry) {
  const next = [{ ...entry, id: entry.id || `fb${Date.now().toString(36)}`, featured: false, createdAt: new Date().toISOString() }, ...readFeedback()];
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function setFeatured(id, featured) {
  const picks = new Set(featuredIds());
  if (featured) picks.add(id);
  else picks.delete(id);
  localStorage.setItem(PICK_KEY, JSON.stringify([...picks]));
  const next = readFeedback().map((item) => (item.id === id ? { ...item, featured } : item));
  localStorage.setItem(KEY, JSON.stringify(next));
  return withFeatured(next);
}

export function publishedFeedback(items = readFeedback()) {
  return withFeatured(items).filter((item) => item.featured && (Number(item.service) > 0 || String(item.message || "").trim()));
}

export function maskClientName(name) {
  const text = String(name || "").trim();
  if (!text) return "";
  return `${Array.from(text)[0]}***`;
}

export function averageRating(items, key) {
  if (!items.length) return 0;
  const total = items.reduce((sum, item) => sum + Number(item[key] || 0), 0);
  return Math.round((total / items.length) * 10) / 10;
}
