import { rupiah } from "./booking";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

export function formatSessionDate(value) {
  const stamp = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stamp)) return stamp || "—";
  return new Date(`${stamp}T00:00:00`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatIssued(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return formatSessionDate(value);
  return date.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

function clock(value) {
  return String(value || "").slice(0, 5).replace(":", ".") || "—";
}

export function invoiceLines(receipt) {
  const total = Number(receipt.totalPrice) || 0;
  const dp = Number(receipt.bookingFee) || 0;
  const balance = Math.max(total - dp, 0);
  return [
    ["Invoice", receipt.id],
    ["Tanggal invoice", formatIssued(receipt.createdAt)],
    ["Nama", receipt.name],
    ["WhatsApp", receipt.whatsapp],
    ["Paket", receipt.packageName],
    ["Tanggal sesi", formatSessionDate(receipt.date)],
    ["Jam mulai", clock(receipt.startTime)],
    ["Lokasi", receipt.location],
    ["Total paket", rupiah(total)],
    ["DP", rupiah(dp)],
    ["Pelunasan", rupiah(balance)],
  ];
}

export function invoiceDocument(receipt) {
  const rows = invoiceLines(receipt)
    .map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`)
    .join("");
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Invoice ${escapeHtml(receipt.id)} — Seraye Moments</title>
  <style>
    body { margin: 0; background: #f6f1e4; color: #243024; font-family: Georgia, "Times New Roman", serif; }
    main { max-width: 720px; margin: 32px auto; background: #fff; border-radius: 20px; padding: 32px; }
    p { margin: 0; }
    h1 { margin: 8px 0 0; font-size: 36px; color: #2c421f; }
    .brand { letter-spacing: 0.08em; text-transform: uppercase; font-family: Arial, sans-serif; font-size: 12px; color: #2c421f; }
    table { width: 100%; border-collapse: collapse; margin-top: 22px; font-family: Arial, sans-serif; font-size: 14px; }
    th, td { text-align: left; padding: 8px 0; border-bottom: 1px solid #e6e1d6; vertical-align: top; }
    th { width: 38%; color: #6d7368; font-weight: 600; }
    .code { margin-top: 22px; padding: 16px; border-radius: 14px; background: #e7efe4; color: #2c421f; }
    .code b { display: block; margin: 6px 0; font-family: Arial, sans-serif; font-size: 28px; letter-spacing: 0.16em; }
    .code p, .note { font-family: Arial, sans-serif; font-size: 13px; line-height: 1.5; }
    .note { margin-top: 16px; color: #4d564c; }
  </style>
</head>
<body>
  <main>
    <p class="brand">Seraye Moments</p>
    <h1>Invoice DP</h1>
    <table>${rows}</table>
    <section class="code">
      <p>Kode booking</p>
      <b>${escapeHtml(receipt.code)}</b>
      <p>Masuk di halaman Masuk dengan nomor WhatsApp dan kode ini. Kode hanya membuka booking ini.</p>
    </section>
    <p class="note">Masuk dengan nomor WhatsApp dan kode booking untuk membayar DP. Foto serta tautan drive akan tersedia di akun setelah hasil sesi siap.</p>
  </main>
</body>
</html>`;
}

export function downloadInvoice(receipt) {
  const blob = new Blob([invoiceDocument(receipt)], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Invoice-Seraye-${receipt.id}.html`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
