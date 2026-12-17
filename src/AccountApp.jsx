import { useCallback, useEffect, useRef, useState } from "react";
import { loadClientBookings, submitClientDp, submitClientRevision, submitClientSettlement, submitFeedback, submitClientCuration } from "./api";
import { MAX_REVISION_ROUNDS } from "./bookingMeta";
import { remainingRevisions, revisionsFor } from "./revisions";
import { buildWhatsAppUrl, rupiah } from "./booking";
import { markBookingSeen, seedSeenIfMissing, unreadBookingIds } from "./progressNotify";
import { PaymentPanel } from "./PaymentPanel";
import { downloadInvoice } from "./invoice";
import { downloadWindow, drivePhotoSrc, editLimit, historyOpen } from "./accountData";
import { daysUntilCutoff, formatDeadlineWib, isDpAccepted, isLunas } from "./payments";
import { galleryForBooking, roleStageHint, stageLabel } from "./orderFlow";
import { clientMayCurate, clientVisibleDrive, hydrateWorkflowFromServer, mergeServerProgress, normalizeStage } from "./workflow";
import { clearSession, displayName, readSession, writeSession } from "./session";

const logoSrc = "/assets/logo%20seraye%20moments%20-%20Gold%20(1).png";
const ACTIVE_KEY = "seraye-active-booking";
const PICKS_KEY = "seraye-photo-picks";
const DP_KEY = "seraye-dp-request";
const REVIEW_KEY = "seraye-account-review";
const REVIEW_DISMISS_KEY = "seraye-review-dismissed";
const nav = [
  ["/akun", "Dashboard"],
  ["/akun/foto", "Review Foto"],
  ["/akun/kelola", "Kelola Akun"],
];

function readJson(key, fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "");
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function toView(item, workflowMap = {}) {
  const booking = item.booking || item;
  const stage = Number(item.stage) || 1;
  const payment = item.payment || {};
  const normalized = normalizeStage(stage);
  const phase = clientVisibleDrive(normalized) ? "done" : isDpAccepted(payment) || booking.paymentStatus === "dp" || booking.paymentStatus === "pelunasan" ? (normalized >= 3 ? "photos" : "ready") : "dp";
  return {
    id: booking.id,
    packageName: booking.packageName,
    dateISO: booking.date,
    dateLabel: new Date(`${booking.date}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }),
    timeLabel: String(booking.startTime || "").replace(":", "."),
    location: booking.location || "—",
    photographer: item.photographerContact?.name || "Fotografer",
    photographerContact: item.photographerContact || null,
    photographerLocked: Boolean(item.photographerLocked),
    editedPhotos: Number(booking.editedPhotos) || 25,
    addons: Number(booking.extraPhotos) || 0,
    dp: Number(payment.dpAmountVerified) || Number(booking.bookingFee) || 0,
    totalPrice: Number(booking.totalPrice) || 0,
    createdAt: booking.createdAt || "",
    phase,
    photos: galleryForBooking(booking, workflowMap, normalized),
    driveUrl: clientVisibleDrive(normalized) ? booking.driveUrl || "" : "",
    finalDriveISO: clientVisibleDrive(normalized) ? booking.date : "",
    paymentStatus: booking.paymentStatus || "belum",
    payment,
    includeMua: Boolean(booking.includeMua),
    stage: normalized,
  };
}

function paymentBanner(booking) {
  const payment = booking.payment || {};
  if (payment.settlementStatus === "ditolak" || payment.dpStatus === "ditolak") {
    return { tone: "alert", text: `Pembayaran ditolak: ${payment.lastRejectReason || "Hubungi admin."} Unggah ulang bukti dari dashboard.` };
  }
  if (payment.settlementStatus === "menunggu_verifikasi" || payment.dpStatus === "menunggu_verifikasi") {
    return { tone: "wait", text: "Bukti diterima dan sedang diverifikasi admin. Kontak fotografer tetap terkunci sampai pelunasan disetujui." };
  }
  if (isLunas(payment, { paymentStatus: booking.paymentStatus })) {
    return { tone: "ready", text: "Pembayaran disetujui. Kontak fotografer sudah terbuka." };
  }
  if (isDpAccepted(payment) && payment.settlementStatus !== "lunas") {
    const days = daysUntilCutoff(booking.dateISO);
    if (payment.paymentOverdue) {
      return { tone: "alert", text: "Lewat batas pelunasan H-1 (05.00 WIB). Kontak fotografer terkunci sampai admin mengonfirmasi pelunasan. Booking tidak dibatalkan otomatis." };
    }
    if (days !== null && days <= 3) {
      return {
        tone: "wait",
        text: `Pengingat pelunasan: bayar sisa sebelum ${formatDeadlineWib(booking.dateISO)}. Jika belum lunas, kontak fotografer tetap terkunci.`,
      };
    }
  }
  return null;
}

function pickWindowOpen(booking) {
  if (!booking?.dateISO) return false;
  const end = new Date(`${booking.dateISO}T00:00:00`);
  end.setDate(end.getDate() + 7);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today.getTime() <= end.getTime();
}

function warningFor(booking, dpAsked) {
  if (booking.paymentStatus === "dp" || booking.paymentStatus === "pelunasan") {
    if (booking.phase !== "dp") return null;
    return {
      tone: "ready",
      text: "DP sudah tercatat. Admin akan mengonfirmasi pembayaran.",
    };
  }
  if (booking.phase === "dp" && dpAsked) {
    return {
      tone: "wait",
      text: "Permintaan pembayaran DP sudah dikirim. Admin akan mengonfirmasi sebelum jadwal terkunci.",
    };
  }
  if (booking.phase === "dp") {
    return {
      tone: "alert",
      text: `DP ${rupiah(booking.dp)} belum dibayar. Jadwal belum terkunci sampai pembayaran dikonfirmasi admin.`,
    };
  }
  if (booking.phase === "photos") {
    return {
      tone: "ready",
      text: "Hasil foto sudah diunggah. Pilih foto yang ingin diedit, lalu tambahkan catatan untuk fotografer.",
    };
  }
  return {
    tone: "done",
    text: "Booking ini sudah selesai. Terima kasih sudah merayakan momen ini bersama Seraye Moments.",
  };
}

function BookingSwitch({ bookings, activeId, onChange }) {
  if (bookings.length < 2) return null;
  return (
    <div className="account-switch">
      <p>Kamu punya {bookings.length} booking. Pilih booking yang ingin dilihat.</p>
      <div role="tablist" aria-label="Booking">
        {bookings.map((booking) => (
          <button
            key={booking.id}
            type="button"
            role="tab"
            aria-selected={booking.id === activeId}
            className={booking.id === activeId ? "is-active" : ""}
            onClick={() => onChange(booking.id)}
          >
            <strong>{booking.packageName}</strong>
            <span>{booking.dateLabel}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const MILESTONES = ["1. Kurasi Foto", "2. Final Google Drive"];

function milestoneIndex(booking) {
  const stage = normalizeStage(booking.stage);
  if (stage >= 9) return MILESTONES.length;
  if (stage >= 6) return 1;
  return -1;
}

function downloadAllPhotos(booking) {
  const photos = booking.photos || [];
  if (booking.driveUrl) {
    window.open(booking.driveUrl, "_blank", "noopener");
    return;
  }
  photos.forEach((photo, index) => {
    const link = document.createElement("a");
    link.href = photo.src || drivePhotoSrc(photo.id, 2400);
    link.download = photo.name || `foto-${index + 1}.jpg`;
    link.target = "_blank";
    link.rel = "noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
  });
}

function RevisionPanel({ session, booking, serverRevisions, onSubmitted }) {
  const [note, setNote] = useState("");
  const [priority, setPriority] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const bucket = revisionsFor(booking.id, serverRevisions);
  const left = remainingRevisions(booking.id, serverRevisions);

  async function submit(event) {
    event.preventDefault();
    if (!note.trim()) return;
    setSaving(true);
    setError("");
    try {
      await submitClientRevision(session, { bookingId: booking.id, note: note.trim(), priority, order: Date.now() });
      setNote("");
      setPriority(false);
      onSubmitted?.();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  }

  if (normalizeStage(booking.stage) < 9) return null;

  return (
    <section className="account-card revision-panel">
      <h2>Edit tambahan (maks. {MAX_REVISION_ROUNDS}×)</h2>
      <p className="account-muted">Sisa kuota: {left}. Centang prioritas jika urgent — edit prioritas diusahakan selesai dalam 7 hari.</p>
      <div className="revision-legend" aria-label="Legenda prioritas">
        <span><i className="is-priority" /> Prioritas: target 7 hari</span>
        <span><i className="is-normal" /> Normal: mengikuti antrian</span>
      </div>
      {bucket.items.length ? (
        <ol className="revision-list">
          {bucket.items.map((item, index) => (
            <li key={item.id}>
              <strong>#{index + 1}</strong>
              {item.priority ? <em className="is-priority">Prioritas</em> : null}
              <span>{item.note}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <form onSubmit={submit}>
        <label>
          Catatan edit
          <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} disabled={left <= 0 || saving} placeholder="Contoh: foto #12 minta tone lebih hangat" />
        </label>
        <label className="revision-priority">
          <input type="checkbox" checked={priority} onChange={(event) => setPriority(event.target.checked)} disabled={left <= 0 || saving} />
          Jadikan prioritas (selesai diusahakan 7 hari)
        </label>
        {error ? <p className="account-alert is-alert" role="status">{error}</p> : null}
        <button className="btn btn-forest" type="submit" disabled={left <= 0 || saving || !note.trim()}>
          {left <= 0 ? "Kuota edit habis" : saving ? "Mengirim…" : "Ajukan edit tambahan"}
        </button>
      </form>
    </section>
  );
}

function deadlineCopy(booking) {
  const start = new Date(`${booking.dateISO}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((end.getTime() - today.getTime()) / 86400000);
  const when = end.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  let remain = "Sudah selesai";
  if (booking.phase !== "done") {
    if (diff > 1) remain = `Sisa ${diff} Hari Lagi`;
    else if (diff === 1) remain = "Sisa 1 Hari Lagi";
    else if (diff === 0) remain = "Hari ini";
    else remain = `Lewat ${Math.abs(diff)} Hari`;
  }
  return { when: `${when} (H+7)`, remain };
}

function DpPanel({ booking, session, onPaid }) {
  return (
    <div className="pay-guide payment-panel-account">
      <PaymentPanel
        booking={{
          id: booking.id,
          packageName: booking.packageName,
          totalPrice: booking.totalPrice,
          bookingFee: booking.dp,
          includeMua: booking.includeMua,
        }}
        submitLabel="Kirim bukti DP"
        onSubmit={async ({ bookingFee, proof }) => {
          const saved = await submitClientDp(session, { bookingId: booking.id, bookingFee, proof });
          onPaid(saved);
        }}
      />
      <p className="pay-thanks">Kami ucapkan terima kasih telah memilih kami.</p>
    </div>
  );
}

function SettlementPanel({ booking, session, onPaid }) {
  const due = Number(booking.payment?.settlementDue) || Math.max(0, booking.totalPrice - booking.dp);
  return (
    <div className="pay-guide payment-panel-account">
      <PaymentPanel
        mode="settlement"
        fixedAmount={due}
        booking={{
          id: booking.id,
          packageName: booking.packageName,
          totalPrice: booking.totalPrice,
          bookingFee: booking.dp,
          includeMua: booking.includeMua,
        }}
        submitLabel="Bayar Pelunasan"
        onSubmit={async ({ amount, proof }) => {
          const saved = await submitClientSettlement(session, { bookingId: booking.id, amount, proof });
          onPaid(saved);
        }}
      />
    </div>
  );
}

function FinanceCard({ booking, onSettle }) {
  const payment = booking.payment || {};
  const due = Number(payment.settlementDue) || Math.max(0, booking.totalPrice - booking.dp);
  const lunas = isLunas(payment, { paymentStatus: booking.paymentStatus });
  return (
    <section className="account-card finance-card">
      <h2>Ringkasan pembayaran</h2>
      <dl className="finance-rows">
        <div><dt>Total harga</dt><dd>{rupiah(booking.totalPrice)}</dd></div>
        <div><dt>DP dikonfirmasi</dt><dd>{rupiah(booking.dp)}</dd></div>
        <div><dt>Sisa tagihan</dt><dd>{rupiah(lunas ? 0 : due)}</dd></div>
        <div><dt>Batas pelunasan</dt><dd>{formatDeadlineWib(booking.dateISO)} (H-1 pukul 05.00 WIB)</dd></div>
        <div><dt>Status</dt><dd>{payment.settlementStatus || payment.dpStatus || booking.paymentStatus}</dd></div>
      </dl>
      <div className="session-actions">
        <button
          className="session-invoice"
          type="button"
          onClick={() => downloadInvoice({
            id: booking.id,
            name: booking.packageName,
            whatsapp: "",
            date: booking.dateISO,
            startTime: booking.timeLabel,
            location: booking.location,
            packageName: booking.packageName,
            totalPrice: booking.totalPrice,
            bookingFee: booking.dp,
            createdAt: booking.createdAt,
          })}
        >
          Unduh invoice
        </button>
        {!lunas && isDpAccepted(payment) && payment.settlementStatus !== "menunggu_verifikasi" ? (
          <button className="session-update" type="button" onClick={onSettle}>Bayar Pelunasan</button>
        ) : null}
      </div>
    </section>
  );
}

function navNeedsNotify(href, unreadIds, bookingList) {
  if (!unreadIds.size) return false;
  if (href === "/akun") return true;
  if (href === "/akun/foto") {
    return [...unreadIds].some((id) => normalizeStage(bookingList.find((item) => item.id === id)?.stage) >= 6);
  }
  return false;
}

function Dashboard({ session, booking, bookings, dpAsked, onPay, onChoose, onPaid, serverRevisions, onRevision }) {
  const [showSettlement, setShowSettlement] = useState(false);
  const warning = warningFor(booking, dpAsked);
  const payNote = paymentBanner(booking);
  const current = milestoneIndex(booking);
  const deadline = deadlineCopy(booking);
  const download = downloadWindow(booking);
  const contact = booking.photographerContact;
  const discuss = contact?.phone
    ? buildWhatsAppUrl(
      `Halo, saya ${session.name} ingin berdiskusi dengan fotografer ${contact.name} untuk booking ${booking.id} paket ${booking.packageName}.`,
      contact.phone,
    )
    : "";
  const sessionDate = new Date(`${booking.dateISO}T00:00:00`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const needsDp = !isDpAccepted(booking.payment) && booking.payment?.dpStatus !== "menunggu_verifikasi";
  const dpWaiting = booking.payment?.dpStatus === "menunggu_verifikasi";

  function updateProgress() {
    if (needsDp) onPay();
    else if (!isLunas(booking.payment, booking)) setShowSettlement(true);
    else if (booking.phase === "photos" || booking.phase === "ready") window.location.assign("/akun/foto");
    else window.location.assign("/akun/ulasan");
  }

  return (
    <>
      <header className="account-intro">
        <h1>Dashboard</h1>
        <p className="account-muted">{roleStageHint("client", booking.stage)} Tahap saat ini: {stageLabel(booking.stage)}.</p>
      </header>
      <BookingSwitch bookings={bookings} activeId={booking.id} onChange={onChoose} />
      {payNote ? <p className={`account-alert is-${payNote.tone}`} role="status">{payNote.text}</p> : null}
      {needsDp ? (
        <DpPanel booking={booking} session={session} onPaid={onPaid} />
      ) : dpWaiting ? (
        <p className="account-alert is-wait" role="status">Bukti DP menunggu verifikasi admin. Jika belum diputus sampai H-1 05.00 WIB, DP akan otomatis diterima.</p>
      ) : warning && booking.phase === "dp" ? <p className={`account-alert is-${warning.tone}`} role="status">{warning.text}</p> : null}
      {showSettlement || booking.payment?.settlementStatus === "ditolak" ? (
        <SettlementPanel booking={booking} session={session} onPaid={(saved) => { setShowSettlement(false); onPaid(saved); }} />
      ) : null}
      {isDpAccepted(booking.payment) ? (
        <FinanceCard booking={booking} onSettle={() => setShowSettlement(true)} />
      ) : null}
      {download ? <p className="account-alert is-wait" role="status">{download.text}</p> : null}
      <article className="session-card">
        <h2>{sessionDate} - {session.name}</h2>
        <div className="session-facts">
          <div>
            <p>Paket sesi</p>
            <strong>Paket {booking.packageName} ({editLimit(booking)} Foto)</strong>
          </div>
          <div>
            <p>WhatsApp</p>
            <strong>{session.identity}</strong>
          </div>
          <div>
            <p>ID Pemesanan</p>
            <strong>{booking.id}</strong>
          </div>
          <div>
            <p>Waktu & lokasi</p>
            <span>{booking.timeLabel} • {booking.location}</span>
          </div>
          <div>
            <p>Fotografer</p>
            {contact?.phone ? (
              <a href={discuss} target="_blank" rel="noreferrer">{contact.name} · {contact.phone}</a>
            ) : (
              <>
                <strong>Terkunci sampai pelunasan disetujui</strong>
                <button type="button" className="session-update" onClick={() => setShowSettlement(true)}>Bayar Pelunasan</button>
              </>
            )}
          </div>
          <div className="is-deadline">
            <p>
              <img src="/assets/account/deadline.svg" alt="" width="10.8333" height="10.8333" />
              Deadline selesai
            </p>
            <strong>{deadline.when}</strong>
            <em>{deadline.remain}</em>
          </div>
        </div>
        <ol className="session-steps" aria-label="Milestone booking">
          {MILESTONES.map((label, index) => {
            const state = current < 0
              ? ""
              : index < current
                ? "is-done"
                : index === current && current < MILESTONES.length
                  ? "is-current"
                  : "";
            return <li key={label} className={state}>{label}</li>;
          })}
        </ol>
        <div className="session-actions">
          {booking.photos?.length || booking.driveUrl ? (
            <button className="session-invoice" type="button" onClick={() => downloadAllPhotos(booking)}>
              Unduh semua hasil foto
            </button>
          ) : null}
          <button
            className="session-invoice"
            type="button"
            onClick={() => downloadInvoice({
              id: booking.id,
              name: session.name,
              whatsapp: session.identity,
              date: booking.dateISO,
              startTime: booking.timeLabel,
              location: booking.location,
              packageName: booking.packageName,
              totalPrice: booking.totalPrice,
              bookingFee: booking.dp,
              createdAt: booking.createdAt,
            })}
          >
            Unduh invoice
          </button>
          <button className="session-update" type="button" onClick={updateProgress}>Update Progress</button>
        </div>
      </article>
      <RevisionPanel session={session} booking={booking} serverRevisions={serverRevisions} onSubmitted={onRevision} />
      <section className="account-card purchase-history">
        <h2>Riwayat pembelian</h2>
        <p className="account-muted">Riwayat yang sudah sampai Final G-Drive tetap bisa dibuka selama 3 minggu untuk mengunduh hasilnya.</p>
        <ul>
          {bookings.map((item) => {
            const windowInfo = downloadWindow(item);
            return (
              <li key={item.id}>
                <button type="button" className={item.id === booking.id ? "is-active" : ""} onClick={() => onChoose(item.id)}>
                  <strong>{item.packageName}</strong>
                  <span>{item.dateLabel}</span>
                </button>
                {windowInfo ? <p>{windowInfo.text}{item.driveUrl ? <> <a href={item.driveUrl} target="_blank" rel="noreferrer">Unduh dari Drive</a></> : null}</p> : null}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

function PhotoReview({ session, booking, picks, onToggle, onNote, onSelectMany, onSubmitCuration }) {
  const [drafts, setDrafts] = useState({});
  const [noteId, setNoteId] = useState("");
  const [showTop, setShowTop] = useState(false);
  const [preview, setPreview] = useState(null);
  const limit = editLimit(booking);
  const pickCount = Object.keys(picks).length;
  const download = downloadWindow(booking);
  const canPick = pickWindowOpen(booking) && clientMayCurate(booking.stage);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    function onScroll() {
      setShowTop(window.scrollY > 480);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function noteFor(photoId) {
    return picks[photoId] ?? drafts[photoId] ?? "";
  }

  function changeNote(photoId, value) {
    if (picks[photoId] !== undefined) onNote(booking.id, photoId, value);
    else setDrafts((current) => ({ ...current, [photoId]: value }));
  }

  return (
    <>
      <header className="account-intro">
        <h1>Review Foto</h1>
        <p>Centang foto yang ingin diproses. Catatan untuk fotografer boleh dikosongkan.</p>
      </header>
      {download ? <p className="account-alert is-wait" role="status">{download.text}</p> : null}
      <section className="account-card">
        <div className="account-review-head">
          <h2>Image Diunggah</h2>
          <p>
            Dipilih {pickCount} dari {limit}
            <span> ({booking.editedPhotos} edited photo + {booking.addons} add-on)</span>
          </p>
          <button
            type="button"
            className="btn btn-line"
            disabled={!canPick || pickCount >= limit}
            onClick={() => onSelectMany(booking.id, booking.photos.map((photo) => photo.id).slice(0, limit))}
          >
            Pilih semua
          </button>
        </div>
        {!canPick ? <p className="account-alert is-alert" role="status">Batas memilih foto untuk diedit adalah 7 hari setelah tanggal sesi.</p> : null}
        {canPick ? (
          <div className="account-review-submit">
            <p className="account-muted">Setelah pilih foto, kirim ke fotografer. Tahap akan pindah ke retouching.</p>
            {submitError ? <p className="account-alert is-alert" role="status">{submitError}</p> : null}
            <button
              className="btn btn-forest"
              type="button"
              disabled={submitting || pickCount === 0}
              onClick={async () => {
                setSubmitting(true);
                setSubmitError("");
                try {
                  await submitClientCuration(session, { bookingId: booking.id, picks });
                  onSubmitCuration?.();
                } catch (reason) {
                  setSubmitError(reason.message);
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              {submitting ? "Mengirim…" : "Kirim pilihan ke fotografer"}
            </button>
          </div>
        ) : null}
        {booking.photos.length ? (
          <>
            <p className="account-muted">
              {booking.photos.length} foto untuk dipilih.
              {booking.driveUrl ? <> <a href={booking.driveUrl} target="_blank" rel="noreferrer">Unduh dari Drive</a></> : null}
            </p>
            <div className="account-masonry">
              {booking.photos.map((photo) => {
                const picked = picks[photo.id] !== undefined;
                const atLimit = pickCount >= limit && !picked;
                return (
                  <article key={photo.id} className={picked ? "photo-tile is-picked" : "photo-tile"}>
                    <div className="photo-frame">
                      <button type="button" className="photo-open" onClick={() => setPreview(photo)}>
                        <img src={photo.src || drivePhotoSrc(photo.id, 800)} alt={photo.name} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                      </button>
                      <span className="photo-shade" />
                      {picked ? (
                        <button
                          className="photo-x"
                          type="button"
                          aria-label={`Hapus pilihan ${photo.name}`}
                          onClick={() => onToggle(booking.id, photo.id, noteFor(photo.id))}
                        >
                          ×
                        </button>
                      ) : (
                        <button
                          className="photo-check"
                          type="button"
                          aria-label={`Pilih ${photo.name} untuk diedit`}
                          disabled={atLimit || !canPick}
                          onClick={() => onToggle(booking.id, photo.id, noteFor(photo.id))}
                        />
                      )}
                    </div>
                    <button className="photo-note" type="button" onClick={() => setNoteId((current) => current === photo.id ? "" : photo.id)}>
                      <img src="/assets/account/chat.svg" alt="" width="16" height="16" />
                      Catatan
                    </button>
                    {noteId === photo.id ? (
                      <label>
                        Catatan untuk fotografer, opsional
                        <textarea
                          value={noteFor(photo.id)}
                          onChange={(event) => changeNote(photo.id, event.target.value)}
                          rows={3}
                          placeholder="Kosongkan jika tidak ada pesan"
                        />
                      </label>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </>
        ) : (
          <p className="account-muted">Fotografer belum mengunggah hasil foto untuk booking ini.</p>
        )}
      </section>
      {preview ? (
        <div className="photo-preview" role="dialog" aria-modal="true" aria-label="Pratinjau foto">
          <button type="button" onClick={() => setPreview(null)}>Tutup</button>
          <img src={preview.src || drivePhotoSrc(preview.id, 1600)} alt={preview.name || "Pratinjau foto"} />
        </div>
      ) : null}
      {showTop ? (
        <button className="account-top" type="button" aria-label="Kembali ke atas" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
          <img src="/assets/arrow-down-svgrepo-com.svg" alt="" />
        </button>
      ) : null}
    </>
  );
}

const SERVICE_CARDS = [
  "Bagaimana pengalamanmu memakai jasa Seraye Moments?",
  "Apakah hasil foto sesuai dengan yang kamu harapkan?",
  "Apakah proses pemesanan terasa jelas dari awal sampai selesai?",
];

function reviewDismissed(bookingId) {
  const saved = readJson(REVIEW_KEY, null);
  if (saved?.bookingId === bookingId) return true;
  const closed = readJson(REVIEW_DISMISS_KEY, []);
  return Array.isArray(closed) && closed.includes(bookingId);
}

function ReviewPopup({ booking, clientName, onClose }) {
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % SERVICE_CARDS.length), 5000);
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  async function submit(event) {
    event.preventDefault();
    if (!score) return;
    localStorage.setItem(REVIEW_KEY, JSON.stringify({ bookingId: booking.id, score, comment, card: SERVICE_CARDS[index] }));
    try {
      await submitFeedback({
        message: comment.trim(),
        service: score,
        website: score,
        name: clientName,
        packageName: booking.packageName,
      });
    } catch {
      // Nilai tetap tersimpan di perangkat ini.
    }
    setSaved(true);
  }

  return (
    <div className="review-popup" role="presentation" onMouseDown={onClose}>
      <form className="account-card account-review" role="dialog" aria-modal="true" aria-labelledby="review-popup-title" onMouseDown={(event) => event.stopPropagation()} onSubmit={submit}>
        <button className="review-close" type="button" aria-label="Tutup penilaian" onClick={onClose}>×</button>
        <header>
          <h2 id="review-popup-title">Penilaian</h2>
          <p>Progres booking sudah selesai. Nilai jasa Seraye Moments jika kamu mau.</p>
        </header>
        <article className="review-slider" aria-live="polite">
          <p>{SERVICE_CARDS[index]}</p>
          <div className="account-stars" role="radiogroup" aria-label="Nilai jasa Seraye Moments">
            {[1, 2, 3, 4, 5].map((value) => (
              <button key={value} type="button" className={value <= score ? "is-on" : ""} onClick={() => { setScore(value); setSaved(false); }}>★</button>
            ))}
          </div>
        </article>
        <label>
          Komentar
          <textarea value={comment} onChange={(event) => setComment(event.target.value)} rows={3} placeholder="Ceritakan pengalamanmu dengan jasa Seraye Moments" />
        </label>
        {saved ? <p className="account-alert is-ready" role="status">Ulasan jasa Seraye sudah terkirim. Terima kasih.</p> : null}
        <button className="btn btn-forest" type="submit" disabled={!score || saved}>{saved ? "Terkirim" : "Kirim ulasan"}</button>
      </form>
    </div>
  );
}

function AccountSettings({ session, onSession }) {
  const [name, setName] = useState(session.name);
  const [saved, setSaved] = useState(false);

  function submit(event) {
    event.preventDefault();
    const next = { ...session, name: name.trim() || displayName(session.identity) };
    writeSession(next);
    onSession(next);
    setName(next.name);
    setSaved(true);
  }

  return (
    <>
      <header className="account-intro">
        <h1>Kelola Akun</h1>
        <p>Perbarui nama yang tampil di halaman akunmu.</p>
      </header>
      <form className="account-settings" onSubmit={submit}>
        <label>
          Nama
          <input value={name} onChange={(event) => { setName(event.target.value); setSaved(false); }} />
        </label>
        <label>
          Nomor WhatsApp
          <input value={session.identity} readOnly />
        </label>
        {saved ? <p className="account-alert is-ready" role="status">Perubahan nama tersimpan.</p> : null}
        <div className="account-actions">
          <button className="btn btn-forest" type="submit">Simpan</button>
          <button
            className="btn btn-line"
            type="button"
            onClick={() => {
              clearSession();
              window.location.assign("/");
            }}
          >
            Keluar
          </button>
        </div>
      </form>
    </>
  );
}

export default function AccountApp() {
  const path = window.location.pathname.replace(/\/$/, "") || "/";
  const [session, setSession] = useState(() => readSession());
  const [bookingList, setBookingList] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [activeId, setActiveId] = useState("");
  const [picks, setPicks] = useState(() => readJson(PICKS_KEY, {}));
  const [dpAsked, setDpAsked] = useState(() => readJson(DP_KEY, {}));
  const [unreadIds, setUnreadIds] = useState(() => new Set());
  const [serverRevisions, setServerRevisions] = useState({});
  const [workflowMap, setWorkflowMap] = useState({});
  const bookingListRef = useRef(bookingList);
  const activeIdRef = useRef(activeId);
  bookingListRef.current = bookingList;
  activeIdRef.current = activeId;

  const syncBookings = useCallback((views, activeFromServer, workflow = {}) => {
    seedSeenIfMissing(views);
    setUnreadIds(unreadBookingIds(views));
    setBookingList(views);
    setWorkflowMap(workflow);
    const preferred = sessionStorage.getItem(ACTIVE_KEY) || activeFromServer || views[0]?.id || "";
    const nextActive = views.some((item) => item.id === preferred) ? preferred : views[0]?.id || "";
    setActiveId((prev) => prev || nextActive);
  }, []);

  useEffect(() => {
    if (!session) window.location.replace("/masuk");
    else if (session.role === "photographer") window.location.replace("/fotografer");
    else if (!session.bookingId) window.location.replace("/masuk");
  }, [session]);

  useEffect(() => {
    const wa = sessionStorage.getItem("seraye-post-pay-wa");
    if (!wa) return;
    sessionStorage.removeItem("seraye-post-pay-wa");
    window.open(buildWhatsAppUrl(wa), "_blank", "noopener");
  }, []);

  useEffect(() => {
    if (!session || session.role !== "client" || !session.bookingId) return undefined;
    let ignore = false;
    function pull() {
      loadClientBookings(session)
        .then((data) => {
          if (ignore) return;
          if (data.workflow) hydrateWorkflowFromServer(data.workflow);
          if (data.progress) mergeServerProgress(data.progress);
          if (data.revisions) setServerRevisions(data.revisions);
          const views = (data.bookings || []).map((item) => toView(item, data.workflow || {}));
          syncBookings(views, data.activeId, data.workflow || {});
          setLoadError("");
        })
        .catch((reason) => {
          if (!ignore) setLoadError(reason.message);
        });
    }
    pull();
    window.addEventListener("focus", pull);
    const timer = window.setInterval(pull, 60000);
    return () => {
      ignore = true;
      window.removeEventListener("focus", pull);
      window.clearInterval(timer);
    };
  }, [session, syncBookings]);

  useEffect(() => {
    if (!session || path === "/akun/kelola") return;
    const open = bookingListRef.current.filter((item) => historyOpen(item));
    const current = open.find((item) => item.id === activeIdRef.current) || open[0];
    if (!current) return;
    markBookingSeen(current);
    setUnreadIds((ids) => {
      if (!ids.has(current.id)) return ids;
      const next = new Set(ids);
      next.delete(current.id);
      return next;
    });
  }, [path, session]);

  if (!session) return null;

  const bookings = bookingList.filter((item) => historyOpen(item));
  const booking = bookings.find((item) => item.id === activeId) || bookings[0];
  const bookingPicks = booking ? picks[booking.id] || {} : {};
  const pickCount = Object.keys(bookingPicks).length;
  const hasProgressNotify = unreadIds.size > 0;

  function chooseBooking(id) {
    sessionStorage.setItem(ACTIVE_KEY, id);
    setActiveId(id);
  }

  function togglePick(bookingId, photoId, note) {
    setPicks((current) => {
      const group = { ...(current[bookingId] || {}) };
      if (group[photoId] !== undefined) delete group[photoId];
      else {
        const bookingItem = bookings.find((item) => item.id === bookingId) || booking;
        if (Object.keys(group).length >= editLimit(bookingItem)) return current;
        group[photoId] = note;
      }
      const next = { ...current, [bookingId]: group };
      localStorage.setItem(PICKS_KEY, JSON.stringify(next));
      return next;
    });
  }

  function selectMany(bookingId, photoIds) {
    setPicks((current) => {
      const bookingItem = bookings.find((item) => item.id === bookingId) || booking;
      const group = {};
      photoIds.slice(0, editLimit(bookingItem)).forEach((photoId) => {
        group[photoId] = current[bookingId]?.[photoId] || "";
      });
      const next = { ...current, [bookingId]: group };
      localStorage.setItem(PICKS_KEY, JSON.stringify(next));
      return next;
    });
  }

  function updateNote(bookingId, photoId, note) {
    setPicks((current) => {
      if (current[bookingId]?.[photoId] === undefined) return current;
      const next = { ...current, [bookingId]: { ...current[bookingId], [photoId]: note } };
      localStorage.setItem(PICKS_KEY, JSON.stringify(next));
      return next;
    });
  }

  function payDp() {
    const url = buildWhatsAppUrl(
      `Halo admin Seraye Moments, saya ${session.name} ingin membayar DP ${rupiah(booking.dp)} untuk booking ${booking.id} paket ${booking.packageName}.`,
    );
    const next = { ...dpAsked, [booking.id]: true };
    localStorage.setItem(DP_KEY, JSON.stringify(next));
    setDpAsked(next);
    window.open(url, "_blank", "noopener");
  }

  return (
    <div className={hasProgressNotify ? "account-shell has-progress-notify" : "account-shell"}>
      <aside className="account-side">
        <a className="brand" href="/" aria-label="Seraye Moments">
          <img src={logoSrc} alt="Seraye Moments" />
        </a>
        <nav aria-label="Menu akun">
          {nav.map(([href, label]) => {
            const notify = navNeedsNotify(href, unreadIds, bookingList);
            return (
              <a
                key={href}
                href={href}
                className={notify ? "has-notify" : undefined}
                aria-current={path === href ? "page" : undefined}
              >
                {label}
              </a>
            );
          })}
        </nav>
        <a className="account-home" href="/">Balik ke Halaman</a>
      </aside>
      <main className="account-main">
        {path === "/akun" || path === "/akun/kelola" || !booking ? null : (
          <BookingSwitch bookings={bookings} activeId={booking.id} onChange={chooseBooking} />
        )}
        {loadError ? <p className="account-alert is-alert" role="status">{loadError}</p> : null}
        {!booking ? (
          <p className="account-alert is-alert" role="status">{bookingList.length ? "Riwayat pembelian sudah lewat 3 minggu setelah Final G-Drive, jadi tidak bisa diakses lagi." : "Membuka booking milikmu."}</p>
        ) : path === "/akun/foto" || path === "/akun/ulasan" ? (
          <PhotoReview
            session={session}
            booking={booking}
            picks={bookingPicks}
            onToggle={togglePick}
            onNote={updateNote}
            onSelectMany={selectMany}
            onSubmitCuration={() => {
              loadClientBookings(session).then((data) => {
                if (data.workflow) hydrateWorkflowFromServer(data.workflow);
                if (data.progress) mergeServerProgress(data.progress);
                const views = (data.bookings || []).map((item) => toView(item, data.workflow || {}));
                syncBookings(views, data.activeId, data.workflow || {});
              }).catch(() => {});
            }}
          />
        ) : path === "/akun/kelola" ? (
          <AccountSettings session={session} onSession={setSession} />
        ) : (
          <Dashboard
            session={session}
            booking={booking}
            bookings={bookings}
            dpAsked={Boolean(dpAsked[booking.id])}
            onPay={payDp}
            onChoose={chooseBooking}
            serverRevisions={serverRevisions}
            onRevision={() => {
              loadClientBookings(session).then((data) => {
                if (data.workflow) hydrateWorkflowFromServer(data.workflow);
                if (data.progress) mergeServerProgress(data.progress);
                if (data.revisions) setServerRevisions(data.revisions);
                const views = (data.bookings || []).map((item) => toView(item, data.workflow || {}));
                syncBookings(views, data.activeId, data.workflow || {});
              }).catch(() => {});
            }}
            onPaid={(record) => {
              const view = toView(record);
              setBookingList((current) => current.map((item) => (item.id === view.id ? view : item)));
            }}
          />
        )}
      </main>
      {booking ? <ChatBubbles session={session} booking={booking} /> : null}
    </div>
  );
}

function ChatBubbles({ session, booking }) {
  const adminHref = buildWhatsAppUrl(
    `Halo admin Seraye Moments, saya ${session.name} (${session.identity}) ingin bertanya tentang booking ${booking.id} paket ${booking.packageName}.`,
  );
  const contact = booking.photographerContact;
  if (!contact?.phone) {
    return (
      <div className="wa-bubbles">
        <a className="is-admin" href={adminHref} target="_blank" rel="noreferrer">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.7-1.2A9 9 0 1 0 12 3zm4.8 12.6c-.2.6-1.2 1.1-1.7 1.1-.4 0-.9.2-3.1-.7-2.6-1-4.2-3.6-4.3-3.8-.1-.2-1-1.3-1-2.5s.6-1.8.9-2c.2-.2.5-.3.7-.3h.5c.2 0 .4 0 .6.5.2.6.8 2 .8 2.1.1.1 0 .3-.1.5l-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.1.5.1.6-.1l.6-.7c.2-.2.3-.2.6-.1.2.1 1.6.8 1.9.9.3.1.4.2.5.3.1.3 0 .8-.2 1.2z" />
          </svg>
          Admin
        </a>
      </div>
    );
  }
  const photographerHref = buildWhatsAppUrl(
    `Halo, saya ${session.name} (${session.identity}) ingin berdiskusi dengan fotografer ${contact.name} untuk booking ${booking.id} paket ${booking.packageName}.`,
    contact.phone,
  );
  return (
    <div className="wa-bubbles">
      <a className="is-photo" href={photographerHref} target="_blank" rel="noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.7-1.2A9 9 0 1 0 12 3zm4.8 12.6c-.2.6-1.2 1.1-1.7 1.1-.4 0-.9.2-3.1-.7-2.6-1-4.2-3.6-4.3-3.8-.1-.2-1-1.3-1-2.5s.6-1.8.9-2c.2-.2.5-.3.7-.3h.5c.2 0 .4 0 .6.5.2.6.8 2 .8 2.1.1.1 0 .3-.1.5l-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.1.5.1.6-.1l.6-.7c.2-.2.3-.2.6-.1.2.1 1.6.8 1.9.9.3.1.4.2.5.3.1.3 0 .8-.2 1.2z" />
        </svg>
        Fotografer
      </a>
      <a className="is-admin" href={adminHref} target="_blank" rel="noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.7-1.2A9 9 0 1 0 12 3zm4.8 12.6c-.2.6-1.2 1.1-1.7 1.1-.4 0-.9.2-3.1-.7-2.6-1-4.2-3.6-4.3-3.8-.1-.2-1-1.3-1-2.5s.6-1.8.9-2c.2-.2.5-.3.7-.3h.5c.2 0 .4 0 .6.5.2.6.8 2 .8 2.1.1.1 0 .3-.1.5l-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.1.5.1.6-.1l.6-.7c.2-.2.3-.2.6-.1.2.1 1.6.8 1.9.9.3.1.4.2.5.3.1.3 0 .8-.2 1.2z" />
        </svg>
        Admin
      </a>
    </div>
  );
}
