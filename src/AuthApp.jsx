import { useState } from "react";
import { loginClient, loginStaff, setPhotoToken } from "./api";
import { findAccount } from "./admin/store";
import { isClientLoginCode } from "./booking";
import { displayName, formatPhone, isPhone, writeSession } from "./session";

// Halaman akun klien. Backend akun belum ada.
// Konfirmasi admin untuk ganti kata sandi disimpan untuk development berikutnya:
// form ini hanya meminta kata sandi baru, lalu menyuruh klien menghubungi admin.

const logoSrc = "/assets/logo%20seraye%20moments%20-%20Gold%20(1).png";
const PENDING_NOTE =
  "Akun klien dibuat otomatis setelah pembayaran DP pertama. Masuk dengan nomor WhatsApp dan ID Pemesanan dari invoice.";
const RESET_NOTE =
  "Kata sandi fotografer diganti oleh admin di kelola akun. Form ini tidak menyimpan sandi baru.";

function Asset({ name, width, height }) {
  return <img src={`/assets/auth/${name}.svg`} alt="" width={width} height={height} />;
}

function PasswordField({ id, label, value, onChange, placeholder, invalid, autoComplete, aside, starClass }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-field">
      <div className="auth-label-row">
        <label htmlFor={id}>
          {label} <span className={starClass} aria-hidden="true">*</span>
        </label>
        {aside}
      </div>
      <div className={invalid ? "auth-input is-invalid" : "auth-input"}>
        <Asset name="lock" width="13.3333" height="17.5" />
        <input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          className="auth-eye"
          aria-label={visible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
          onClick={() => setVisible((current) => !current)}
        >
          <Asset name="eye" width="18.3333" height="12.5" />
        </button>
      </div>
    </div>
  );
}

function AuthShell({ title, lead, titleClass, children, footer }) {
  return (
    <main className="auth-page">
      <a className="auth-back" href="/">
        <Asset name="back" width="12" height="12" />
        Kembali ke Beranda
      </a>
      <section className="auth-card">
        <div className="auth-head">
          <img className="auth-logo" src={logoSrc} alt="Seraye Moments" />
          <h1 className={titleClass}>{title}</h1>
          {lead ? <p className="auth-lead">{lead}</p> : null}
        </div>
        {children}
        <div className="auth-foot">{footer}</div>
      </section>
    </main>
  );
}

const FAIL_KEY = "seraye-login-fails";

function loginLocked() {
  try {
    const data = JSON.parse(sessionStorage.getItem(FAIL_KEY) || "{}");
    return Number(data.until) > Date.now();
  } catch {
    return false;
  }
}

function noteLoginFail() {
  const data = JSON.parse(sessionStorage.getItem(FAIL_KEY) || "{\"n\":0,\"until\":0}");
  data.n = Number(data.n) || 0;
  data.n += 1;
  if (data.n >= 5) {
    data.until = Date.now() + 10 * 60 * 1000;
    data.n = 0;
  }
  sessionStorage.setItem(FAIL_KEY, JSON.stringify(data));
}

function clearLoginFail() {
  sessionStorage.removeItem(FAIL_KEY);
}

export function LoginApp() {
  const [phone, setPhone] = useState("");
  const [bookingId, setBookingId] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const phoneOk = isPhone(phone);
  const bookingIdOk = isClientLoginCode(bookingId);
  const photographerLogin = password.length > 0;
  const passwordOk = password.length >= 8;

  async function submit(event) {
    event.preventDefault();
    setAttempted(true);
    setError("");
    if (loginLocked()) {
      setError("Terlalu banyak percobaan. Coba lagi beberapa menit lagi.");
      return;
    }
    if (!phoneOk || (photographerLogin ? !passwordOk : !bookingIdOk)) return;
    setBusy(true);
    try {
      if (photographerLogin) {
        const result = await loginStaff({ phone, password });
        if (result.role !== "photographer") {
          setError("Masuk klien memakai nomor WhatsApp dan ID Pemesanan, bukan kata sandi.");
          setBusy(false);
          return;
        }
        clearLoginFail();
        setPhotoToken(result.token);
        writeSession({
          identity: formatPhone(phone),
          name: result.name,
          remember,
          role: "photographer",
          photographerId: result.photographerId,
        });
        window.location.assign("/fotografer");
        return;
      }
      const result = await loginClient({ phone, bookingId });
      clearLoginFail();
      writeSession({
        identity: formatPhone(phone),
        name: result.name || displayName(),
        remember,
        role: "client",
        bookingId: result.bookingId,
        clientToken: result.token || "",
      });
      window.location.assign("/akun");
    } catch (reason) {
      const local = findAccount(phone);
      if (photographerLogin && reason.status === 404 && local?.role === "photographer") {
        setError("Akun fotografer belum aktif di server. Buka portal admin sekali, lalu masuk lagi.");
        setBusy(false);
        return;
      }
      noteLoginFail();
      setError(reason.message || "Nomor WhatsApp atau ID Pemesanan tidak cocok.");
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Masuk Klien"
      titleClass="is-login"
      lead="Klien masuk dengan nomor WhatsApp dan ID Pemesanan. Satu nomor bisa melihat semua booking yang pernah dipesan. Fotografer memakai kata sandi admin."
      footer={
        <>
          Belum punya akun? <a href="/daftar">Daftar di sini <Asset name="arrow-gold" width="9.33333" height="9.33333" /></a>
        </>
      }
    >
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="auth-field">
          <label htmlFor="auth-phone">
            Nomor WhatsApp <span className="is-alert" aria-hidden="true">*</span>
          </label>
          <div className={attempted && !phoneOk ? "auth-input is-invalid" : "auth-input"}>
            <Asset name="user" width="16.6667" height="16.6667" />
            <input
              id="auth-phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="Contoh: 081234567890"
              autoComplete="tel"
              inputMode="tel"
            />
          </div>
          {attempted && !phoneOk ? <p className="auth-error">Masukkan nomor WhatsApp yang aktif.</p> : null}
        </div>
        <div className="auth-field">
          <label htmlFor="auth-booking-id">
            ID Pemesanan <span className="is-alert" aria-hidden="true">*</span>
          </label>
          <div className={attempted && !photographerLogin && !bookingIdOk ? "auth-input is-invalid" : "auth-input"}>
            <Asset name="lock" width="13.3333" height="17.5" />
            <input
              id="auth-booking-id"
              value={bookingId}
              onChange={(event) => setBookingId(event.target.value.toUpperCase())}
              placeholder="Contoh: 291120260241SKJP"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          {attempted && !photographerLogin && !bookingIdOk ? (
            <p className="auth-error">Masukkan ID Pemesanan (dari invoice) atau kode akses galeri yang valid.</p>
          ) : null}
        </div>
        <PasswordField
          id="auth-password"
          label="Kata sandi fotografer"
          value={password}
          onChange={setPassword}
          placeholder="Kosongkan jika kamu klien"
          invalid={attempted && photographerLogin && !passwordOk}
          autoComplete="current-password"
          starClass="is-alert"
        />
        {attempted && photographerLogin && !passwordOk ? <p className="auth-error">Kata sandi fotografer minimal 8 karakter. Ganti sandi lewat admin.</p> : null}
        {error ? <p className="auth-error">{error}</p> : null}
        <label className="auth-check">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          Ingat saya di perangkat ini
        </label>
        <button className="auth-submit" type="submit" disabled={busy}>
          {busy ? "Memeriksa…" : "Masuk ke Akun"}
          <Asset name="arrow" width="12" height="12" />
        </button>
      </form>
    </AuthShell>
  );
}

export function RegisterApp() {
  const [note, setNote] = useState("");

  function submit(event) {
    event.preventDefault();
    setNote(PENDING_NOTE);
  }

  return (
    <AuthShell
      title="Daftar Akun"
      footer={
        <>
          Sudah punya akun? <a className="is-dark" href="/masuk">Masuk di sini <Asset name="arrow-dark" width="8" height="8" /></a>
        </>
      }
    >
      <form className="auth-form" onSubmit={submit}>
        <button className="auth-submit is-register" type="submit">
          Daftar Akun
          <Asset name="arrow-light" width="12" height="12" />
        </button>
        {note ? <p className="auth-note" role="status">{note}</p> : null}
      </form>
    </AuthShell>
  );
}

export function ResetPasswordApp() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [note, setNote] = useState("");

  const passwordOk = password.length >= 8;
  const confirmOk = confirm.length > 0 && confirm === password;

  function submit(event) {
    event.preventDefault();
    setAttempted(true);
    setNote(passwordOk && confirmOk ? RESET_NOTE : "");
  }

  return (
    <AuthShell
      title="Ganti Kata Sandi"
      titleClass="is-login"
      footer={
        <>
          Ingat kata sandi? <a href="/masuk">Masuk di sini <Asset name="arrow-gold" width="9.33333" height="9.33333" /></a>
        </>
      }
    >
      <form className="auth-form" onSubmit={submit} noValidate>
        <PasswordField
          id="auth-new-password"
          label="Kata Sandi Baru"
          value={password}
          onChange={setPassword}
          placeholder="Minimal 8 karakter"
          invalid={attempted && !passwordOk}
          autoComplete="new-password"
        />
        {attempted && !passwordOk ? <p className="auth-error">Kata sandi minimal 8 karakter.</p> : null}
        <PasswordField
          id="auth-confirm-password"
          label="Ulangi Kata Sandi"
          value={confirm}
          onChange={setConfirm}
          placeholder="Tulis ulang kata sandi"
          invalid={attempted && !confirmOk}
          autoComplete="new-password"
        />
        {attempted && passwordOk && !confirmOk ? <p className="auth-error">Kata sandi tidak sama.</p> : null}
        <button className="auth-submit" type="submit">
          Simpan kata sandi
          <Asset name="arrow" width="12" height="12" />
        </button>
        {note ? <p className="auth-note" role="status">{note}</p> : null}
      </form>
    </AuthShell>
  );
}
