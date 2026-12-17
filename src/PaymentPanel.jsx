import { useState } from "react";
import { rupiah } from "./booking";
import { MUA_DP, STANDARD_DP } from "./data";
import { QRIS_PAYEE_NAME } from "./payments";
import { fileToProof } from "./paymentProofs";

export const QRIS_SRC = "/assets/qris-seraye.jpeg";

export function PaymentPanel({
  booking,
  mode = "dp",
  fixedAmount,
  submitLabel = "Kirim bukti pembayaran",
  onSubmit,
}) {
  const includeMua = Boolean(booking.includeMua);
  const minDp = includeMua ? MUA_DP : STANDARD_DP;
  const totalPrice = Number(booking.totalPrice) || minDp;
  const maxDp = Math.max(minDp, Math.floor(totalPrice * 0.8));
  const settlement = mode === "settlement";
  const [choice, setChoice] = useState(Math.min(maxDp, Math.max(minDp, Number(booking.bookingFee) || minDp)));
  const [proof, setProof] = useState(null);
  const [proofError, setProofError] = useState("");
  const [qrisMissing, setQrisMissing] = useState(false);
  const [amountCopied, setAmountCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const fee = settlement
    ? Math.max(0, Number(fixedAmount) || 0)
    : Math.min(maxDp, Math.max(minDp, choice || minDp));
  const fill = maxDp <= minDp ? 100 : Math.round(((fee - minDp) / (maxDp - minDp)) * 100);
  const balance = Math.max(totalPrice - (settlement ? (Number(booking.bookingFee) || 0) : fee), 0);

  async function save(event) {
    event.preventDefault();
    if (!proof?.src) {
      setProofError("Upload bukti pembayaran.");
      return;
    }
    if (settlement && fee <= 0) {
      setError("Tidak ada sisa tagihan.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSubmit({ bookingFee: fee, amount: fee, proof });
    } catch (reason) {
      setError(reason.message || "Bukti pembayaran gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="payment-panel-form" onSubmit={save}>
      <div className="payment-panel-split">
        <div className="payment-panel-qris">
          {qrisMissing ? (
            <p className="hint">QRIS belum tersedia. Hubungi admin Seraye Moments.</p>
          ) : (
            <img src={QRIS_SRC} alt="QRIS Seraye Moments" onError={() => setQrisMissing(true)} />
          )}
          <p className="pay-payee">Penerima: <strong>{QRIS_PAYEE_NAME}</strong></p>
        </div>
        <div className="payment-panel-detail">
          <dl className="payment-price-rows">
            <div>
              <dt>Paket</dt>
              <dd>{booking.packageName}</dd>
            </div>
            <div>
              <dt>ID Pemesanan</dt>
              <dd>{booking.id}</dd>
            </div>
            <div>
              <dt>Total paket</dt>
              <dd>{rupiah(totalPrice)}</dd>
            </div>
          </dl>
          {!settlement ? (
            <label className="dp-range">
              Nominal DP (min. {rupiah(minDp)}, maks. 80%)
              <span className="dp-track" style={{ "--fill": `${fill}%` }}>
                <input
                  type="range"
                  min={minDp}
                  max={maxDp}
                  step={10000}
                  value={fee}
                  onChange={(event) => setChoice(Number(event.target.value))}
                />
              </span>
            </label>
          ) : null}
          <div className="pay-amount">
            <span>{settlement ? "Nominal pelunasan" : "Nominal DP"}</span>
            <strong>{rupiah(fee)}</strong>
            <button
              type="button"
              className={amountCopied ? "pay-copy is-copied" : "pay-copy"}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(String(fee));
                  setAmountCopied(true);
                } catch {
                  setAmountCopied(false);
                }
              }}
            >
              Salin nominal
            </button>
          </div>
          {!settlement ? <p className="hint">Ketik nominal di aplikasi bank/e-wallet sesuai angka di atas. Sisa setelah DP: {rupiah(balance)} (pelunasan di dashboard).</p> : (
            <p className="hint">Ketik nominal {rupiah(fee)} di aplikasi pembayaran (total − DP yang sudah dikonfirmasi).</p>
          )}
          <label className="pay-upload">
            Upload bukti (JPG/PNG/PDF, maks. 5 MB)
            <span className="pay-file">
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  setProofError("");
                  if (!file) return;
                  try {
                    setProof(await fileToProof(file));
                  } catch (reason) {
                    setProof(null);
                    setProofError(reason.message);
                  }
                }}
              />
              <span>{proof?.name || "Belum ada file"}</span>
            </span>
          </label>
          {proofError ? <p className="field-error">{proofError}</p> : null}
          {error ? <p className="field-error">{error}</p> : null}
          <button className="btn btn-forest payment-panel-submit" type="submit" disabled={saving}>
            {saving ? "Mengirim…" : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}