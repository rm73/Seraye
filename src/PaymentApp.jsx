import { useEffect, useState } from "react";
import { rupiah } from "./booking";
import { packages, PHOTO_ADDON, STANDARD_DP } from "./data";

// Tampilan halaman pembayaran sesuai desain Figma. Belum ada integrasi pembayaran:
// data pesanan di bawah adalah contoh dan gambar QR sengaja tidak bisa dipindai.

const selected = packages.find((item) => item.id === "sekejap");
const order = {
  name: "Bilqis Salsabila",
  schedule: "Kamis, 26 Nov 2026 08:00 WIB",
  location: "Danau Galau, Telkom Univ",
  addon: 3 * PHOTO_ADDON,
  fee: 1500,
  discount: 10500,
};
const total = selected.price + order.addon + order.fee - order.discount;
const TIME_LIMIT = 28 * 60 + 45;

const PENDING_NOTE = "Pembayaran online belum aktif. Hubungi admin lewat WhatsApp untuk menyelesaikan reservasi.";

function formatTime(seconds) {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function SampleQr() {
  const finder = (x, y) => (
    <g key={`${x}-${y}`}>
      <rect x={x} y={y} width="7" height="7" />
      <rect x={x + 1} y={y + 1} width="5" height="5" fill="white" />
      <rect x={x + 2} y={y + 2} width="3" height="3" />
    </g>
  );
  const dots = [];
  for (let y = 0; y < 21; y += 1) {
    for (let x = 0; x < 21; x += 1) {
      const inCorner = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
      if (!inCorner && (x * 7 + y * 3 + x * y) % 5 < 2) {
        dots.push(<rect key={`${x}.${y}`} x={x} y={y} width="1" height="1" />);
      }
    }
  }
  return (
    <svg className="pay-qr" viewBox="0 0 21 21" role="img" aria-label="Contoh kode QR, tidak bisa dipindai">
      {dots}
      {finder(0, 0)}
      {finder(14, 0)}
      {finder(0, 14)}
      <rect x="4" y="8.5" width="13" height="4" fill="white" />
      <text x="10.5" y="11.6" textAnchor="middle">CONTOH</text>
    </svg>
  );
}

export default function PaymentApp() {
  const [scheme, setScheme] = useState("full");
  const [seconds, setSeconds] = useState(TIME_LIMIT);
  const [note, setNote] = useState("");

  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const isFull = scheme === "full";
  const amount = isFull ? total : STANDARD_DP;
  const expired = seconds === 0;

  return (
    <main className="pay-page">
      <a className="pay-back" href="/">← Kembali ke Beranda</a>
      <div className="pay-wrap">
        <header className="pay-head">
          <h1>Selesaikan Pembayaran Reservasi</h1>
          <p>Scan kode QRIS di bawah ini melalui aplikasi e-wallet atau mobile banking Anda.</p>
        </header>

        <p className="pay-demo" role="alert">
          <strong>Halaman contoh.</strong> Pembayaran online belum aktif dan data di bawah bukan pesanan asli. Jangan lakukan transfer.
        </p>

        <section className="pay-card pay-timer">
          <div>
            <strong>Sisa waktu pembayaran</strong>
            <p>Selesaikan transfer sebelum batas waktu berakhir untuk menjaga reservasi Anda.</p>
          </div>
          <time>{expired ? "Waktu habis" : formatTime(seconds)}</time>
        </section>

        <div className="pay-grid">
          <section className="pay-card pay-method">
            <h2 className="pay-label">Pilih skema bayar</h2>
            <div className="pay-scheme" role="radiogroup" aria-label="Skema bayar">
              <button type="button" role="radio" aria-checked={!isFull} onClick={() => setScheme("dp")}>
                DP ({rupiah(STANDARD_DP)})
              </button>
              <button type="button" role="radio" aria-checked={isFull} onClick={() => setScheme("full")}>
                Lunas ({rupiah(total)})
              </button>
            </div>
            <div className="pay-qris-row">
              <strong>QRIS</strong>
              <span>NMID: CONTOH</span>
            </div>
            <SampleQr />
            <p className="pay-label pay-center">Total pembayaran</p>
            <p className="pay-amount">{rupiah(amount)}</p>
            <p className="pay-sub">{isFull ? "Pelunasan penuh" : "Sisa dibayar maksimal H-1"}</p>
            <button className="btn btn-forest pay-confirm" type="button" disabled={expired} onClick={() => setNote(PENDING_NOTE)}>
              Konfirmasi Pembayaran
            </button>
            <button className="pay-download" type="button" onClick={() => setNote("Kode QR asli belum tersedia untuk diunduh.")}>
              Unduh QR Code
            </button>
            {note ? <p className="pay-note" role="status">{note}</p> : null}
          </section>

          <div className="pay-side">
            <section className="pay-card">
              <h2>Rincian Pemesanan</h2>
              <dl>
                <div><dt>Nama Pemesan</dt><dd>{order.name}</dd></div>
                <div><dt>Paket Foto</dt><dd>Paket {selected.name} - {selected.groupLabel}</dd></div>
                <div><dt>Jadwal Foto</dt><dd>{order.schedule}</dd></div>
                <div><dt>Lokasi</dt><dd>{order.location}</dd></div>
              </dl>
              <dl className="pay-costs">
                <div><dt>Paket Utama (60 Menit)</dt><dd>{rupiah(selected.price)}</dd></div>
                <div><dt>Add-on Foto Retouch</dt><dd>{rupiah(order.addon)}</dd></div>
                <div><dt>Biaya Layanan &amp; QRIS</dt><dd>{rupiah(order.fee)}</dd></div>
                <div className="is-discount"><dt>Diskon Promo Spesial</dt><dd>-{rupiah(order.discount)}</dd></div>
              </dl>
              <div className="pay-total">
                <div>
                  <strong>Total Tagihan (Lunas)</strong>
                  <p>Termasuk seluruh fasilitas</p>
                </div>
                <b>{rupiah(total)}</b>
              </div>
            </section>
            <p className="pay-card pay-secure">Transaksi terenkripsi aman &amp; reservasi terkonfirmasi otomatis (berlaku setelah pembayaran aktif).</p>
          </div>
        </div>
      </div>
    </main>
  );
}
