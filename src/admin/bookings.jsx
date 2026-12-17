import { useEffect, useMemo, useState } from "react";
import { isActiveWhatsApp, rupiah, buildWhatsAppUrl } from "../booking";
import { PHOTO_ADDON } from "../data";
import { readPaymentProof } from "../paymentProofs";
import { addMinutes, packageMinutes, takenPhotographers } from "../schedule";
import { readCatalogPackages, stageFrom } from "./store";
import { drivePhotoSrc } from "../accountData";
import { ConfirmDialog, formatLong, Icon, Modal, whatsAppLink } from "./ui";

function packageOptions() {
  const live = readCatalogPackages();
  return live.length ? live : [];
}

export function BookingsPage({ schedule, onSave, onDelete, onSaveMock, onDeleteMock, onAssign, onPayment, onStage, editRequest, onConsumeEdit }) {
  const [filterDate, setFilterDate] = useState("");
  const [query, setQuery] = useState("");
  const [packageFilter, setPackageFilter] = useState("");
  const [draft, setDraft] = useState(null);
  const [origin, setOrigin] = useState(null);
  const [mockDraft, setMockDraft] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [error, setError] = useState("");
  const options = packageOptions();
  const names = ["", ...new Set(options.map((item) => item.name))];

  const dates = useMemo(() => {
    const stamps = new Set([
      ...schedule.bookings.map((booking) => booking.date),
      ...schedule.mocks.map((mock) => mock.date),
    ].filter(Boolean));
    return [...stamps].sort().reverse();
  }, [schedule]);

  function matches(item) {
    const haystack = `${item.name} ${item.whatsapp}`.toLowerCase();
    if (query && !haystack.includes(query.trim().toLowerCase())) return false;
    if (packageFilter && (item.packageName || item.packageId) !== packageFilter && item.packageId !== packageFilter) return false;
    return true;
  }

  const visibleDates = dates.filter((date) => !filterDate || date === filterDate);

  function openBooking(booking) {
    setError("");
    setOrigin(booking);
    setDraft({ ...booking });
  }

  useEffect(() => {
    if (!editRequest) return;
    openBooking(editRequest);
    onConsumeEdit?.();
  }, [editRequest]);

  return (
    <div className="v2-stack">
      <div className="v2-toolbar">
        <label>
          Tanggal
          <input type="date" value={filterDate} onChange={(event) => setFilterDate(event.target.value)} />
        </label>
        <button type="button" className="v2-btn v2-btn-line" onClick={() => setFilterDate("")}>Lihat semua</button>
        <button type="button" className="v2-btn v2-btn-line" onClick={() => { setError(""); setMockDraft({ name: "", whatsapp: "", packageId: options[0]?.id || "sekejap", location: "", notes: "", date: "", startTime: "", extraPhotos: 0, includeMua: false, makeupDate: "", makeupTime: "", hairStyle: "", muaAddress: "", muaMap: "" }); }}>
          Tambah mock customer
        </button>
      </div>
      <div className="v2-searchbar">
        <Icon name="search" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari berdasarkan nama, nomor WA..." />
        <div className="v2-chips">
          {names.map((name) => (
            <button key={name || "all"} type="button" className={packageFilter === name ? "is-on" : ""} onClick={() => setPackageFilter(name)}>
              {name || "Semua"}
            </button>
          ))}
        </div>
      </div>

      {visibleDates.length === 0 ? <p className="v2-empty">Tidak ada booking pada filter ini.</p> : null}
      {visibleDates.map((date) => {
        const dayBookings = schedule.bookings
          .filter((booking) => booking.date === date && matches(booking))
          .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
        const duplicateFlags = duplicateFlagsFor(dayBookings);
        const dayMocks = schedule.mocks.filter((mock) => mock.date === date && matches(mock));
        if (!dayBookings.length && !dayMocks.length && (query || packageFilter)) return null;
        return (
          <section className="v2-card" key={date}>
            <header className="v2-card-head">
              <h2>{formatLong(date).replace(/(\d+)/, (value) => value.padStart(2, "0"))}</h2>
              <span>{dayBookings.length} booking · {dayMocks.length} mock</span>
            </header>
            {dayBookings.map((booking) => (
              <BookingCard
                key={booking.id}
                booking={booking}
                photographers={schedule.photographers}
                bookings={schedule.bookings}
                duplicateFlag={duplicateFlags.get(booking.id) || ""}
                onEdit={() => openBooking(booking)}
                onDelete={() => setPendingDelete({ kind: "booking", item: booking })}
                onAssign={onAssign}
                onPayment={onPayment}
                onStage={onStage}
                stage={stageFrom(schedule.progress, booking.id)}
              />
            ))}
            {dayMocks.map((mock) => (
              <article className="v2-booking is-mock" key={mock.id}>
                <div className="v2-sheet">
                  <Field label="Mock booking" value={mock.id} />
                  <Field label="Nama" value={mock.name} />
                  <Field label="Add-on" value={`${Number(mock.extraPhotos) || 0} foto`} />
                  <Field label="Paket" value={mock.packageName || mock.packageId} />
                  <Field label="Nomor WA" value={<a href={whatsAppLink(mock.whatsapp)}>{mock.whatsapp}</a>} />
                  <Field label="Lokasi" value={mock.location || "—"} />
                  <Field label="Catatan" value={mock.notes || "—"} wide />
                  <Field label="Tanggal" value={formatLong(mock.date)} />
                </div>
                <div className="v2-card-actions">
                  <button type="button" className="v2-btn v2-btn-line" onClick={() => { setError(""); setMockDraft(mock); }}>Ubah</button>
                  <button type="button" className="v2-btn v2-btn-line" onClick={() => setPendingDelete({ kind: "mock", item: mock })}>Hapus</button>
                </div>
              </article>
            ))}
          </section>
        );
      })}

      {draft ? (
        <BookingEditor
          draft={draft}
          origin={origin}
          bookings={schedule.bookings}
          photographers={schedule.photographers}
          options={options}
          error={error}
          onChange={(field, value) => setDraft((current) => ({ ...current, [field]: value }))}
          onClose={() => setDraft(null)}
          onReset={() => { setDraft({ ...origin }); setError(""); }}
          onSubmit={async () => {
            if (draft.name.trim().length < 3 || !isActiveWhatsApp(draft.whatsapp)) {
              setError("Nama minimal 3 karakter dan nomor WhatsApp harus valid.");
              return;
            }
            const ok = await onSave(draft);
            if (ok) setDraft(null);
          }}
        />
      ) : null}

      {mockDraft ? (
        <Modal
          title={mockDraft.id ? "Ubah mock customer" : "Mock customer baru"}
          onClose={() => setMockDraft(null)}
          footer={
            <>
              <button type="button" className="v2-btn v2-btn-line" onClick={() => setMockDraft(null)}>Batal</button>
              <button type="button" className="v2-btn v2-btn-forest" onClick={async () => {
                if (mockDraft.name.trim().length < 3 || !isActiveWhatsApp(mockDraft.whatsapp)) {
                  setError("Nama minimal 3 karakter dan nomor WhatsApp harus valid.");
                  return;
                }
                const ok = await onSaveMock(mockDraft);
                if (ok) setMockDraft(null);
              }}
              >
                Simpan
              </button>
            </>
          }
        >
          <div className="v2-form-grid">
            <label>Nama<input value={mockDraft.name} onChange={(event) => setMockDraft({ ...mockDraft, name: event.target.value })} /></label>
            <label>WhatsApp<input value={mockDraft.whatsapp} onChange={(event) => setMockDraft({ ...mockDraft, whatsapp: event.target.value })} /></label>
            <label>Tanggal<input type="date" value={mockDraft.date || ""} onChange={(event) => setMockDraft({ ...mockDraft, date: event.target.value })} /></label>
            <label>Jam<input type="time" value={mockDraft.startTime || ""} onChange={(event) => setMockDraft({ ...mockDraft, startTime: event.target.value })} /></label>
            <label>
              Paket
              <select value={mockDraft.packageId} onChange={(event) => setMockDraft({ ...mockDraft, packageId: event.target.value })}>
                {options.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label>Add-on foto<input type="number" min="0" value={Number(mockDraft.extraPhotos) || 0} onChange={(event) => setMockDraft({ ...mockDraft, extraPhotos: Number(event.target.value) || 0 })} /></label>
            <label className="is-wide">Titik lokasi fotografer<input value={mockDraft.location} onChange={(event) => setMockDraft({ ...mockDraft, location: event.target.value })} placeholder="Gerbang kampus / outdoor" /></label>
            {(() => {
              const pack = options.find((item) => item.id === mockDraft.packageId);
              const showMua = pack?.includesMua || pack?.muaAddon || mockDraft.packageId === "sempurna";
              if (!showMua) return null;
              return (
                <div className="v2-role-split is-wide">
                  <p className="v2-kicker">Info MUA (satu ID pemesanan dengan fotografer)</p>
                  <label>Tanggal makeup<input type="date" value={mockDraft.makeupDate || ""} onChange={(event) => setMockDraft({ ...mockDraft, makeupDate: event.target.value })} /></label>
                  <label>Estimasi jam makeup<input type="time" value={mockDraft.makeupTime || ""} onChange={(event) => setMockDraft({ ...mockDraft, makeupTime: event.target.value })} /></label>
                  <label>Hijabdo/Hairdo<input value={mockDraft.hairStyle || ""} onChange={(event) => setMockDraft({ ...mockDraft, hairStyle: event.target.value })} /></label>
                  <label className="is-wide">Alamat lengkap MUA<input value={mockDraft.muaAddress || ""} onChange={(event) => setMockDraft({ ...mockDraft, muaAddress: event.target.value })} /></label>
                  <label className="is-wide">Google Maps MUA<input value={mockDraft.muaMap || ""} onChange={(event) => setMockDraft({ ...mockDraft, muaMap: event.target.value })} placeholder="https://maps.app.goo.gl/..." /></label>
                </div>
              );
            })()}
            <label className="is-wide">Catatan<textarea rows={3} value={mockDraft.notes} onChange={(event) => setMockDraft({ ...mockDraft, notes: event.target.value })} /></label>
          </div>
          {error ? <p className="v2-error">{error}</p> : null}
        </Modal>
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={pendingDelete.kind === "mock" ? "Hapus mock customer?" : "Hapus Booking?"}
          onClose={() => setPendingDelete(null)}
          onConfirm={async () => {
            const target = pendingDelete;
            setPendingDelete(null);
            if (target.kind === "mock") await onDeleteMock(target.item.id);
            else await onDelete(target.item.id);
          }}
        >
          Apakah kamu yakin ingin menghapus data {pendingDelete.kind === "mock" ? "mock" : "booking"} <strong>{pendingDelete.item.name}</strong>? Tindakan ini tidak dapat dibatalkan.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function Field({ label, value, wide = false }) {
  return (
    <div className={wide ? "v2-field is-wide" : "v2-field"}>
      <span>{label}</span>
      <strong>{value || "—"}</strong>
    </div>
  );
}

function duplicateFlagsFor(items) {
  const groups = new Map();
  items.forEach((booking) => {
    const key = `${String(booking.whatsapp || "").replace(/\D/g, "")}|${booking.date}|${booking.startTime}|${booking.packageId}`;
    groups.set(key, [...(groups.get(key) || []), booking]);
  });
  const flags = new Map();
  groups.forEach((list) => {
    if (list.length < 2) return;
    const sorted = [...list].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    sorted.forEach((item, index) => flags.set(item.id, index === 0 ? "latest" : "older"));
  });
  return flags;
}

function BookingCard({ booking, photographers, bookings, duplicateFlag = "", stage = 1, onEdit, onDelete, onAssign, onPayment, onStage }) {
  const taken = takenPhotographers(bookings, booking.date, booking.startTime, booking.endTime, booking.id);
  const photographer = photographers.find((item) => item.id === booking.photographer);
  const mua = booking.packageId === "sempurna" || booking.includeMua ? booking : null;
  const mapHref = booking.muaMap || (booking.location ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(booking.location)}` : "");
  const proof = readPaymentProof(booking.id);
  const payStatus = booking.paymentStatus === "pelunasan" ? "pelunasan" : proof || booking.paymentStatus === "dp" ? "dp" : "belum";
  const photoChat = buildWhatsAppUrl(
    `Halo, lokasi fotografer untuk ${booking.name}: ${booking.location || "-"}, jam ${booking.startTime || "-"}.`,
  );
  const muaChat = buildWhatsAppUrl(
    `Halo, lokasi makeup untuk ${booking.name}: ${booking.muaAddress || "-"}, estimasi jam makeup ${booking.makeupTime || "-"}.`,
  );
  const previews = Array.isArray(booking.photos) ? booking.photos.filter((photo) => photo?.src || photo?.id).slice(0, 6) : [];

  return (
    <article className="v2-booking">
      {duplicateFlag === "latest" ? <p className="admin-dup is-latest">Data terbaru — duplikat lain bisa dihapus manual</p> : null}
      {duplicateFlag === "older" ? <p className="admin-dup">Duplikat lebih lama</p> : null}
      <div className="v2-sheet">
        <Field label="ID Booking" value={booking.id} />
        <Field label="Nama" value={booking.name} />
        <Field label="Add-on" value={`${Number(booking.extraPhotos) || 0} foto`} />
        <Field label="Paket" value={booking.packageName} />
        <Field label="Nomor WA" value={<a href={whatsAppLink(booking.whatsapp)} target="_blank" rel="noreferrer">{booking.whatsapp}</a>} />
        <Field label="Lokasi" value={booking.location} />
        <Field label="Catatan" value={booking.notes?.trim() || "—"} />
        <Field label="Jam" value={booking.startTime ? `${booking.startTime}${booking.endTime ? `–${booking.endTime}` : ""}` : "—"} />
        <Field label="Tanggal" value={formatLong(booking.date)} />
        <div className="v2-role-split">
          <div className="v2-mua">
            <strong>Fotografer</strong>
            <p>Nama: {photographer?.name || "Belum ditugaskan"}</p>
            <p>WhatsApp: {photographer?.phone || "—"}</p>
            <p>Tanggal: {formatLong(booking.date)}</p>
            <p>Jam: {booking.startTime ? `${booking.startTime}${booking.endTime ? `–${booking.endTime}` : ""}` : "—"}</p>
            <p>Lokasi: {booking.location || "—"}</p>
            <p><a href={photoChat} target="_blank" rel="noreferrer">Template chat lokasi fotografer</a></p>
          </div>
          {mua ? (
            <div className="v2-mua">
              <strong>MUA</strong>
              <p>Tanggal make up: {mua.makeupDate || "—"}</p>
              <p>Estimasi jam makeup: {mua.makeupTime || "—"}</p>
              <p>Hijabdo/Hairdo: {mua.hairStyle || "—"}</p>
              <p>Lokasi: {mua.muaAddress || "—"}</p>
              <p>Google Maps: {mua.muaMap ? <a href={mapHref} target="_blank" rel="noreferrer">Buka peta</a> : "—"}</p>
              <p><a href={muaChat} target="_blank" rel="noreferrer">Template chat lokasi & jam makeup</a></p>
            </div>
          ) : null}
        </div>
      </div>
      {previews.length ? (
        <div className="v2-booking-previews" aria-label="Pratinjau foto terunggah">
          {previews.map((photo) => (
            <a key={photo.id} href={photo.src || drivePhotoSrc(photo.id, 1600)} target="_blank" rel="noreferrer">
              <img src={photo.src || drivePhotoSrc(photo.id, 320)} alt={photo.name || booking.name} loading="lazy" />
            </a>
          ))}
        </div>
      ) : null}
      <div className="v2-card-actions">
        <label>
          Status bayar
          <select value={payStatus} onChange={(event) => onPayment(booking, event.target.value)}>
            <option value="belum">Belum bayar</option>
            <option value="dp">DP</option>
            <option value="pelunasan">Pelunasan</option>
            <option value="cancel">Cancel</option>
          </select>
        </label>
        {proof ? <p className="v2-hint">Status DP mengikuti bukti pembayaran yang sudah diunggah.</p> : null}
        <button type="button" className="v2-btn v2-btn-forest" disabled={!onStage || stage >= 9} onClick={() => onStage?.(booking.id, Math.min(9, stage + 1))}>
          Update progres
        </button>
        <label>
          Fotografer
          <select value={booking.photographer || ""} onChange={(event) => onAssign(booking, event.target.value)}>
            <option value="">Belum ditugaskan</option>
            {photographers.map((item) => (
              <option key={item.id} value={item.id} disabled={taken.has(item.id)}>{item.name}</option>
            ))}
          </select>
        </label>
        <button type="button" className="v2-btn v2-btn-line" onClick={onEdit}>Ubah</button>
        <button type="button" className="v2-btn v2-btn-line" onClick={onDelete}>Hapus</button>
      </div>
    </article>
  );
}

function BookingEditor({ draft, bookings, photographers, options, error, onChange, onClose, onReset, onSubmit }) {
  const selected = options.find((item) => item.id === draft.packageId) || options[0];
  const end = draft.startTime && selected ? addMinutes(draft.startTime, packageMinutes(selected)) : "";
  const taken = draft.date && draft.startTime && end
    ? takenPhotographers(bookings, draft.date, draft.startTime, end, draft.id)
    : new Set();
  return (
    <Modal
      title="Ubah Data Booking"
      lead="Perbarui jadwal, paket, atau fotografer yang ditugaskan"
      aside={<span className="v2-id-pill">#{draft.id}</span>}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="v2-btn v2-btn-ghost" onClick={onReset}>Kembalikan Data Asli</button>
          <span className="v2-foot-gap" />
          <button type="button" className="v2-btn v2-btn-line" onClick={onClose}>Batal</button>
          <button type="button" className="v2-btn v2-btn-forest" onClick={onSubmit}>Simpan Perubahan</button>
        </>
      }
    >
      <div className="v2-form-grid">
        <label>
          Nama Lengkap Klien
          <input value={draft.name} onChange={(event) => onChange("name", event.target.value)} />
        </label>
        <label>
          Nomor WhatsApp
          <input value={draft.whatsapp} onChange={(event) => onChange("whatsapp", event.target.value)} />
        </label>
        <label>
          Pilihan Paket Wisuda
          <select value={draft.packageId} onChange={(event) => onChange("packageId", event.target.value)}>
            {options.map((item) => <option key={item.id} value={item.id}>{item.name} ({rupiah(item.price)})</option>)}
          </select>
        </label>
        <label>
          Lokasi Outdoor
          <input value={draft.location} onChange={(event) => onChange("location", event.target.value)} />
        </label>
        <label>
          Tanggal Sesi
          <input type="date" value={draft.date} onChange={(event) => onChange("date", event.target.value)} />
        </label>
        <label>
          Jam Mulai
          <input type="time" value={draft.startTime} onChange={(event) => onChange("startTime", event.target.value)} />
        </label>
        <label>
          Add-on Edit Foto
          <span className="v2-stepper">
            <button type="button" onClick={() => onChange("extraPhotos", Math.max(0, (Number(draft.extraPhotos) || 0) - 1))} aria-label="Kurangi">−</button>
            <b>{Number(draft.extraPhotos) || 0}</b>
            <button type="button" onClick={() => onChange("extraPhotos", (Number(draft.extraPhotos) || 0) + 1)} aria-label="Tambah">+</button>
          </span>
          <small>{rupiah(PHOTO_ADDON)} / foto</small>
        </label>
        <label>
          Status Pembayaran
          <select value={draft.paymentStatus || "belum"} onChange={(event) => onChange("paymentStatus", event.target.value)}>
            <option value="belum">Belum bayar</option>
            <option value="dp">DP (Uang Muka Diterima)</option>
            <option value="pelunasan">Pelunasan</option>
            <option value="cancel">Cancel</option>
          </select>
        </label>
        <label>
          Status riwayat bulanan
          <select value={draft.ledgerStatus || ""} onChange={(event) => onChange("ledgerStatus", event.target.value)}>
            <option value="">Otomatis (DP/Lunas/Selesai)</option>
            <option value="cancel">Cancel (edit manual)</option>
          </select>
        </label>
        <label>
          Fotografer yang Bertugas
          <select value={draft.photographer || ""} onChange={(event) => onChange("photographer", event.target.value)}>
            <option value="">Belum ditugaskan</option>
            {photographers.map((item) => (
              <option key={item.id} value={item.id} disabled={taken.has(item.id)}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="is-wide">
          Tautan Google Drive (hasil final klien)
          <input value={draft.driveUrl || ""} onChange={(event) => onChange("driveUrl", event.target.value)} placeholder="Hanya admin yang menempelkan tautan Drive" />
        </label>
        <label className="is-wide">
          Kode akses galeri klien
          <input value={draft.accessCode || ""} readOnly />
          <small>
            Bagikan ke klien: <a href={`/akses?kode=${encodeURIComponent(draft.accessCode || "")}`} target="_blank" rel="noreferrer">/akses?kode={draft.accessCode}</a>
          </small>
        </label>
        <label className="is-wide">
          Catatan Khusus Klien
          <textarea rows={3} value={draft.notes || ""} onChange={(event) => onChange("notes", event.target.value)} />
        </label>
      </div>
      {error ? <p className="v2-error">{error}</p> : null}
    </Modal>
  );
}
