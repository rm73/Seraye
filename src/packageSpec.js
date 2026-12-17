function fromPoints(points, pattern) {
  const point = (points || []).find((line) => pattern.test(String(line)));
  const match = point?.match(/(\d+)/);
  return match ? Number(match[1]) : 0;
}

export function parsePackageSpec(pkg) {
  const points = pkg?.points || [];
  const graduates = Number(pkg?.graduates) || fromPoints(points, /graduate/i);
  const sessionMinutes = Number(pkg?.sessionMinutes) || fromPoints(points, /minutes/i) || 60;
  const editedPhotos = Number(pkg?.editedPhotos) || fromPoints(points, /edited photo/i) || 25;
  return { graduates, sessionMinutes, editedPhotos };
}

export function corePointLines({ graduates, sessionMinutes, editedPhotos }) {
  const g = Math.max(1, Number(graduates) || 1);
  const minutes = Math.max(15, Number(sessionMinutes) || 60);
  const edited = Math.max(1, Number(editedPhotos) || 1);
  return [
    g === 1 ? "1 Graduate" : `${g} Graduate`,
    `${minutes} Minutes`,
    edited === 1 ? "1 Edited Photo" : `${edited} Edited Photo`,
  ];
}

export function extraPointLines(points) {
  const core = /(graduate|minutes|edited photo)/i;
  return (points || []).filter((line) => line && !core.test(String(line)));
}

export function mergePackagePoints(spec, extraLines = []) {
  const extra = extraLines.map((line) => String(line).trim()).filter(Boolean);
  return [...corePointLines(spec), ...extra];
}

export function packageSessionMinutes(pkg) {
  return parsePackageSpec(pkg).sessionMinutes;
}

export function packageEditedPhotos(pkg) {
  return parsePackageSpec(pkg).editedPhotos;
}

export function enrichPackage(pkg) {
  const spec = parsePackageSpec(pkg);
  return { ...pkg, ...spec };
}