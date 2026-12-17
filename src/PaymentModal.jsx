import { useEffect } from "react";
import { PaymentPanel } from "./PaymentPanel";

export function PaymentModal({ open, booking, onClose, onSubmit }) {
  useEffect(() => {
    if (!open) return undefined;
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open || !booking) return null;

  return (
    <div className="popup payment-modal" role="dialog" aria-modal="true" aria-label="Pembayaran DP">
      <div className="popup-card payment-modal-card">
        <button className="payment-modal-cancel" type="button" aria-label="Batalkan pembayaran" onClick={onClose}>
          Batalkan
        </button>
        <div className="payment-modal-head">
          <p className="eyebrow">Pembayaran DP</p>
          <h2>Lakukan Pembayaran</h2>
          <p className="hint">Scan QRIS di kiri, atur nominal DP, lalu unggah bukti transfer.</p>
        </div>
        <PaymentPanel booking={booking} onSubmit={onSubmit} />
      </div>
    </div>
  );
}