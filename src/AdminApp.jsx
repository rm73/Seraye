import { useEffect, useMemo, useRef, useState } from "react";
import {
  adminToken,
  createBlock,
  deleteAdminBooking,
  deleteAdminMock,
  deleteAdminPhotographer,
  deleteBlock,
  combineFeedback,
  featureFeedback,
  loadAdminSchedule,
  loginAdmin,
  saveAdminBooking,
  saveAdminMock,
  saveAdminPhotographer,
  saveProgress,
  saveServerAccounts,
  saveCentralDrive,
  loadAdminInbox,
  postWorkflowAction,
  reviewPayment,
  setAdminToken,
} from "./api";
import { hydrateWorkflowFromServer, mergeServerProgress } from "./workflow";
import { deleteTestimonial, readTestimonials, saveTestimonial } from "./testimonials";
import { normalizePhotographers } from "./schedule";
import { BookingsPage } from "./admin/bookings";
import { CatalogPage, CurationPage, FaqPage, NewsPage, PortfolioPage, UsersPage } from "./admin/content";
import { DashboardPage } from "./admin/dashboard";
import { OrdersPage } from "./admin/orders";
import { PaymentsPage } from "./admin/payments";
import { markAdminOnline, readAccounts, saveAccounts } from "./admin/store";
import { Icon } from "./admin/ui";

const NAV = [
  ["dashboard", "Dashboard & Jadwal", "calendar"],
  ["bookings", "Booking List", "list"],
  ["payments", "Verifikasi Pembayaran", "check"],
  ["orders", "Track Order", "truck"],
  ["users", "Kelola Akun Pengguna", "users"],
  ["catalog", "Kelola Katalog", "camera"],
  ["portfolio", "Kelola Portofolio", "image"],
  ["faq", "Kelola FAQ", "help"],
  ["curation", "Kurasi & Revisi Klien", "check"],
  ["news", "Kelola Berita / Artikel", "news"],
  ["testimonials", "Testimoni", "star"],
];

const TITLES = Object.fromEntries(NAV);

function TestimonialsPage({ reviews, onFeature }) {
  const [items, setItems] = useState(() => readTestimonials());
  const [draft, setDraft] = useState({ name: "", message: "" });

  function refresh(next) {
    setItems(next || readTestimonials());
  }

  return (
    <section className="v2-stack">
      <header className="v2-page-intro">
        <p>Testimoni dari klien masuk sebagai menunggu. Tekan Tayangkan supaya muncul di beranda.</p>
      </header>
      <form
        className="v2-card"
        onSubmit={(event) => {
          event.preventDefault();
          refresh(saveTestimonial({ ...draft, rating: 5, status: "published" }));
          setDraft({ name: "", message: "" });
        }}
      >
        <label>
          Nama
          <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required />
        </label>
        <label>
          Testimoni
          <textarea value={draft.message} onChange={(event) => setDraft({ ...draft, message: event.target.value })} rows={3} required />
        </label>
        <button className="v2-btn v2-btn-forest" type="submit">Tambah dan tayangkan</button>
      </form>
      <section className="v2-card">
        <header className="v2-card-head">
          <h2>Penilaian pelanggan</h2>
        </header>
        <p className="v2-hint">Pilih penilaian yang tampil sebagai kartu di atas Katalog Semarak.</p>
        {reviews.length === 0 ? <p className="v2-empty">Belum ada penilaian. Klien yang sudah masuk mengisi dari dashboard akun.</p> : null}
        <div className="v2-reviews">
          {reviews.map((item) => (
            <article key={item.id || item.createdAt}>
              <header>
                <strong>{item.name || "Pelanggan"}</strong>
                <em>{"★".repeat(Number(item.service) || 0)}{"☆".repeat(Math.max(0, 5 - (Number(item.service) || 0)))}</em>
              </header>
              <p>{item.message || "—"}</p>
              <button type="button" className="v2-btn v2-btn-line" onClick={() => onFeature(item)}>
                {item.featured ? "Sembunyikan dari beranda" : "Tampilkan di beranda"}
              </button>
            </article>
          ))}
        </div>
      </section>
      {items.length === 0 ? <p className="v2-empty">Belum ada testimoni.</p> : null}
      {items.map((item) => (
        <article className="v2-card" key={item.id}>
          <strong>{item.name}</strong>
          <p>{item.status === "published" ? "Tayang" : "Menunggu"}</p>
          <p>{item.message}</p>
          <div className="v2-card-actions">
            <button type="button" className="v2-btn v2-btn-line" onClick={() => refresh(saveTestimonial({ ...item, status: item.status === "published" ? "pending" : "published" }))}>
              {item.status === "published" ? "Sembunyikan" : "Tayangkan"}
            </button>
            <button type="button" className="v2-btn v2-btn-line" onClick={() => refresh(deleteTestimonial(item.id))}>Hapus</button>
          </div>
        </article>
      ))}
    </section>
  );
}

function Login({ onSuccess }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await loginAdmin({ password });
      setAdminToken(result.token);
      onSuccess();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="v2-login">
      <form onSubmit={submit}>
        <p className="v2-kicker">Seraye Moments</p>
        <h1>Masuk admin</h1>
        <p>Halaman ini tidak ada di menu situs. Hanya pengelola yang punya kata sandi yang bisa masuk.</p>
        <label>
          Kata sandi
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
        </label>
        {error ? <p className="v2-error">{error}</p> : null}
        <button className="v2-btn v2-btn-forest" type="submit" disabled={busy}>{busy ? "Memeriksa…" : "Masuk"}</button>
      </form>
    </main>
  );
}

export default function AdminApp() {
  const [authed, setAuthed] = useState(Boolean(adminToken()));
  const [schedule, setSchedule] = useState({
    bookings: [],
    blocks: [],
    photographers: [],
    mocks: [],
    progress: {},
    workflow: {},
    paymentLedger: {},
    centralDriveUrl: "",
    feedback: [],
  });
  const [page, setPage] = useState("dashboard");
  const [pickStamp, setPickStamp] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [blockForm, setBlockForm] = useState({ startDate: "", endDate: "", startTime: "", endTime: "", reason: "" });
  const [editRequest, setEditRequest] = useState(null);
  const [inboxCount, setInboxCount] = useState(0);
  const [accountStamp, setAccountStamp] = useState(0);
  const hydrated = useRef(false);
  const lastError = useRef("");

  async function refresh() {
    const data = await loadAdminSchedule();
    if (data.workflow) hydrateWorkflowFromServer(data.workflow);
    if (data.progress) mergeServerProgress(data.progress);
    setSchedule({
      bookings: data.bookings || [],
      blocks: data.blocks || [],
      photographers: normalizePhotographers(data.photographers),
      mocks: Array.isArray(data.mocks) ? data.mocks : [],
      progress: data.progress && typeof data.progress === "object" ? data.progress : {},
      workflow: data.workflow && typeof data.workflow === "object" ? data.workflow : {},
      paymentLedger: data.paymentLedger && typeof data.paymentLedger === "object" ? data.paymentLedger : {},
      centralDriveUrl: data.centralDriveUrl || "",
      feedback: Array.isArray(data.feedback) ? data.feedback : undefined,
    });
    if (!hydrated.current) {
      if (Array.isArray(data.accounts) && data.accounts.length) {
        saveAccounts(data.accounts);
        setAccountStamp((value) => value + 1);
      } else {
        const local = readAccounts();
        if (local.length) await saveServerAccounts(local);
      }
      hydrated.current = true;
    }
    setAuthed(true);
    return data;
  }

  useEffect(() => {
    const key = new URLSearchParams(window.location.search).get("key");
    if (!key) return undefined;
    let ignore = false;
    loginAdmin({ key })
      .then((result) => {
        if (ignore) return;
        setAdminToken(result.token);
        window.history.replaceState({}, "", "/admin");
        setAuthed(true);
      })
      .catch((reason) => {
        if (!ignore) setError(reason.message);
      });
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    if (!authed) return undefined;
    let ignore = false;
    refresh().catch((reason) => {
      if (ignore) return;
      setAuthed(Boolean(adminToken()));
      setError(reason.message);
    });
    markAdminOnline(true);
    return () => {
      ignore = true;
      markAdminOnline(false);
    };
  }, [authed]);

  async function run(action, success) {
    setError("");
    setNotice("");
    lastError.current = "";
    try {
      const result = await action();
      await refresh();
      if (success) setNotice(success);
      return result ?? true;
    } catch (reason) {
      lastError.current = reason.message || "Permintaan gagal.";
      setError(lastError.current);
      if (!adminToken()) setAuthed(false);
      return null;
    }
  }

  async function persistPhotographer(payload, method) {
    let savedId = payload.id || "";
    const result = await run(async () => {
      const saved = await saveAdminPhotographer(payload, method);
      const list = saved?.photographers || [];
      const match = list.find((item) => payload.id && item.id === payload.id)
        || [...list].reverse().find((item) => item.phone === payload.phone && item.name === payload.name);
      savedId = saved?.photographer?.id || match?.id || payload.id || "";
      if (!savedId) throw new Error("Fotografer tersimpan, tetapi ID dari database tidak terbaca.");
      return savedId;
    }, "Fotografer disimpan.");
    if (!result) throw new Error(lastError.current || "Fotografer belum tersimpan ke database.");
    return savedId;
  }

  useEffect(() => {
    if (!authed) return undefined;
    let ignore = false;
    loadAdminInbox()
      .then((data) => {
        if (!ignore) setInboxCount((data.inbox || []).length);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [authed, notice, page]);

  if (!authed) return <Login onSuccess={() => setAuthed(true)} />;

  const reviews = useMemo(
    () => combineFeedback(schedule.feedback),
    [schedule.feedback, pickStamp],
  );

  return (
    <div className="v2-app">
      <aside className="v2-side">
        <p className="v2-brand">Seraye Moments</p>
        <small>Admin portal</small>
        <nav aria-label="Menu admin">
          {NAV.map(([id, label, icon]) => (
            <button key={id} type="button" className={page === id ? "is-on" : ""} onClick={() => setPage(id)}>
              <Icon name={icon} />
              {label}
            </button>
          ))}
        </nav>
      </aside>
      <main className="v2-main">
        <header className="v2-top">
          <h1>{TITLES[page]}</h1>
          <a href="/">Lihat situs</a>
        </header>
        {error ? <p className="v2-error">{error}</p> : null}
        {notice ? <p className="v2-notice">{notice}</p> : null}
        {inboxCount ? (
          <p className="v2-notice">
            {inboxCount} notifikasi baru (retouch / edit klien). Cek menu Kurasi & Revisi Klien.
          </p>
        ) : null}
        {page === "dashboard" ? (
          <DashboardPage
            schedule={schedule}
            blockForm={blockForm}
            setBlockForm={setBlockForm}
            onSaveBlock={() => run(async () => {
              await createBlock(blockForm);
              setBlockForm({ startDate: "", endDate: "", startTime: "", endTime: "", reason: "" });
            }, "Blokir tersimpan.")}
            onDeleteBlock={(id) => run(() => deleteBlock(id), "Blokir dihapus.")}
            onSavePhotographer={persistPhotographer}
            onDeletePhotographer={(id) => run(() => deleteAdminPhotographer(id), "Fotografer dihapus.")}
            onEditBooking={(booking) => {
              setEditRequest(booking);
              setPage("bookings");
            }}
            onSaveCentralDrive={(url) => run(() => saveCentralDrive(url), "Google Drive terpusat disimpan.")}
          />
        ) : null}
        {page === "bookings" ? (
          <BookingsPage
            schedule={schedule}
            editRequest={editRequest}
            onConsumeEdit={() => setEditRequest(null)}
            onSave={(draft) => run(() => saveAdminBooking({ ...draft, source: "admin" }, draft.id ? "PUT" : "POST"), "Booking diperbarui.")}
            onDelete={(id) => run(() => deleteAdminBooking(id), "Booking dihapus.")}
            onSaveMock={(mock) => run(() => saveAdminMock(mock, mock.id ? "PUT" : "POST"), "Mock customer disimpan.")}
            onDeleteMock={(id) => run(() => deleteAdminMock(id), "Mock customer dihapus.")}
            onAssign={(booking, photographer) => run(() => saveAdminBooking({ ...booking, photographer }, "PUT"), "Fotografer diperbarui.")}
            onPayment={(booking, paymentStatus) => run(() => saveAdminBooking({ ...booking, paymentStatus }, "PUT"), "Status pembayaran diperbarui.")}
            onStage={(id, stage) => run(() => saveProgress(id, stage), "Progres diperbarui.")}
          />
        ) : null}
        {page === "payments" ? (
          <PaymentsPage
            schedule={schedule}
            onReview={(body) => run(() => reviewPayment(body), body.action === "terima" ? "Pembayaran diterima." : "Pembayaran ditolak.")}
          />
        ) : null}
        {page === "orders" ? (
          <OrdersPage
            schedule={schedule}
            onStage={(id, stage) => run(() => saveProgress(id, stage), "Progres diperbarui.")}
            onDeleteMonth={(key) => run(async () => {
              const ids = schedule.bookings
                .filter((booking) => key === "__all__" || String(booking.createdAt || booking.date || "").startsWith(key))
                .map((booking) => booking.id);
              for (const id of ids) {
                await deleteAdminBooking(id);
              }
            }, key === "__all__" ? "Semua booking dihapus." : "Riwayat bulan dihapus.")}
          />
        ) : null}
        {page === "users" ? (
          <UsersPage
            key={accountStamp}
            onCreatePhotographer={persistPhotographer}
            onSync={async (accounts) => {
              const saved = await run(() => saveServerAccounts(accounts), "Akun tersimpan.");
              if (!saved) throw new Error(lastError.current || "Akun belum tersimpan ke database.");
            }}
          />
        ) : null}
        {page === "catalog" ? <CatalogPage /> : null}
        {page === "portfolio" ? <PortfolioPage /> : null}
        {page === "faq" ? <FaqPage /> : null}
        {page === "curation" ? (
          <CurationPage
            schedule={schedule}
            onStage={(id, stage) => run(() => saveProgress(id, stage), "Progres diperbarui.")}
            onWorkflow={(body) => run(() => postWorkflowAction(body), "Kurasi diperbarui.")}
          />
        ) : null}
        {page === "news" ? <NewsPage /> : null}
        {page === "testimonials" ? <TestimonialsPage reviews={reviews} onFeature={(item) => run(async () => {
          await featureFeedback(item.id, !item.featured);
          setPickStamp((value) => value + 1);
        }, item.featured ? "Penilaian disembunyikan dari beranda." : "Penilaian ditampilkan di atas Katalog Semarak.")} /> : null}
      </main>
    </div>
  );
}
