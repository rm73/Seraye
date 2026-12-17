import { MAX_REVISION_ROUNDS } from "./bookingMeta";

const KEY = "seraye-revisions";

export function emptyRevisionState() {
  return { used: 0, items: [] };
}

export function readRevisionMap() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function writeRevisionMap(map) {
  localStorage.setItem(KEY, JSON.stringify(map));
  return map;
}

export function revisionsFor(bookingId, serverMap) {
  const remote = serverMap?.[bookingId];
  if (remote && typeof remote === "object") return remote;
  return readRevisionMap()[bookingId] || emptyRevisionState();
}

export function syncRevisionMap(serverMap) {
  if (!serverMap || typeof serverMap !== "object") return;
  writeRevisionMap({ ...readRevisionMap(), ...serverMap });
}

export function hasUrgentRevision(bookingId, serverMap) {
  const data = revisionsFor(bookingId, serverMap);
  return data.items.some((item) => item.status === "open" && item.priority);
}

export function remainingRevisions(bookingId, serverMap) {
  const used = Number(revisionsFor(bookingId, serverMap).used) || 0;
  return Math.max(0, MAX_REVISION_ROUNDS - used);
}

export function sortRevisionItems(items) {
  return [...items].sort((a, b) => {
    if (Boolean(b.priority) !== Boolean(a.priority)) return Number(b.priority) - Number(a.priority);
    return (Number(a.order) || 0) - (Number(b.order) || 0);
  });
}