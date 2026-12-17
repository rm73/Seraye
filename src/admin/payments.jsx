import { useMemo, useState } from "react";
import { rupiah } from "../booking";
import { adminToken } from "../api";
import { ledgerFor } from "../payments";
import { formatLong } from "./ui";

export function PaymentsPage({ schedule, onReview }) {
  const [reason, setReason] = useState({});
  const [error, setError] = useState("");
  const ledger = schedule.paymentLedger || {};
  const pending = useMemo(() => {
    const rows = [];
    (schedule.bookings || []).forEach((booking) => {
      const entry = ledgerFor(ledger, booking.id);
      entry.submissions.forEach((submission) => {
        if (submission.status !== "menunggu_verifikasi") return;
        rows.push({ booking, submission });
      });
    });
    return rows.sort((a, b) => String(b.submission.uploadedAt).localeCompare(String(a.submission.uploadedAt)));
  }, [schedule.bookings, ledger]);

  const overdue = (schedule.bookings || []).filter((booking) => ledgerFor(ledger, booking.id).paymentOverdue);

  return (
    <div className="v2-stack">
      <header className="v2-page-intro">
        <p>Verifikasi bukti DP dan pelunasan. Status lunas hanya dari tombol Terima di sini (atau otomatis H-1 untuk DP yang belum diputus).</p>
      </header>
      {error ? <p className="v2-error">{error}</p> : null}
      {overdue.length ? (
        <section className="v2-card">
          <h2>Lewat H-1 belum lunas</h2>
          <ul>
            {overdue.map((booking) => (
              <li key={booking.id}>{booking.name} · {booking.id} · {formatLong(booking.date)}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {pending.length === 0 ? <p className="v2-empty">Tidak ada pembayaran menunggu verifikasi.</p> : null}
      {pending.map(({ booking, submission }) => {
        const proofHref = `/api/payment-proof?bookingId=${encodeURIComponent(booking.id)}&submissionId=${encodeURIComponent(submission.id)}`;
        return (
          <article className="v2-card" key={submission.id}>
            <h3>{booking.name} · {submission.kind === "dp" ? "DP" : "Pelunasan"}</h3>
            <p>ID {booking.id} · {rupiah(submission.amount)} · unggah {new Date(submission.uploadedAt).toLocaleString("id-ID")}</p>
            <p className="v2-hint">{submission.fileName} ({submission.mime})</p>
            {String(submission.mime || "").startsWith("image/") && submission.proofData ? (
              <img src={submission.proofData} alt="Bukti" style={{ maxWidth: 280, borderRadius: 12 }} />
            ) : null}
            <div className="v2-card-actions">
              <a
                className="v2-btn v2-btn-line"
                href={proofHref}
                onClick={(event) => {
                  event.preventDefault();
                  fetch(proofHref, { headers: { authorization: `Bearer ${adminToken()}` } })
                    .then((response) => response.blob())
                    .then((blob) => {
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement("a");
                      link.href = url;
                      link.download = submission.fileName || "bukti";
                      link.click();
                      URL.revokeObjectURL(url);
                    })
                    .catch(() => setError("Gagal mengunduh bukti."));
                }}
              >
                Unduh bukti
              </a>
              <button
                type="button"
                className="v2-btn v2-btn-forest"
                onClick={async () => {
                  setError("");
                  const ok = await onReview?.({ bookingId: booking.id, submissionId: submission.id, action: "terima" });
                  if (!ok) setError("Gagal menerima pembayaran.");
                }}
              >
                Terima
              </button>
              <label>
                Alasan tolak
                <input
                  value={reason[submission.id] || ""}
                  onChange={(event) => setReason((current) => ({ ...current, [submission.id]: event.target.value }))}
                />
              </label>
              <button
                type="button"
                className="v2-btn v2-btn-line"
                onClick={async () => {
                  setError("");
                  const text = (reason[submission.id] || "").trim();
                  if (!text) {
                    setError("Alasan penolakan wajib diisi.");
                    return;
                  }
                  const ok = await onReview?.({
                    bookingId: booking.id,
                    submissionId: submission.id,
                    action: "tolak",
                    reason: text,
                  });
                  if (!ok) setError("Gagal menolak pembayaran.");
                }}
              >
                Tolak
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}