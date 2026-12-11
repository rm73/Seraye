import { useEffect, useState } from "react";
import { loadPhotographerSchedule, photoToken, saveProgress, setPhotoToken } from "./api";
import { DayLanes } from "./admin/lanes";
import { STAGES, stageFrom } from "./admin/store";
import { formatLong, shiftDate, todayStamp } from "./admin/ui";
import { buildWhatsAppUrl } from "./booking";
import { clearSession, readSession } from "./session";

const PHOTO_STAGES = STAGES.filter((item) => item.id >= 3);

function workDeadline(date) {
  if (!date) return "Deadline: —";
  const end = new Date(`${date}T00:00:00`);
  end.setDate(end.getDate() + 7);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((end.getTime() - today.getTime()) / 86400000);
  const when = end.toLocaleDateString("id-ID", { day: "numeric", month: "long" });
  const remain = diff > 1 ? `${diff} hari lagi` : diff === 1 ? "1 hari lagi" : diff === 0 ? "hari ini" : `lewat ${Math.abs(diff)} hari`;
  return `Deadline: ${remain} (${when})`;
}

function monthKey(booking) {
  return String(booking.createdAt || booking.date || "").slice(0, 7);
}

export default function PhotographerApp() {
  const [session] = useState(() => readSession());
  const [schedule, setSchedule] = useState({ photographers: [], bookings: [], progress: {}, edits: {}, photographerId: "" });
  const [date, setDate] = useState(todayStamp());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!session || session.role !== "photographer" || !photoToken()) {
      window.location.replace("/masuk");
    }
  }, [session]);

  async function refresh() {
    const data = await loadPhotographerSchedule();
    setSchedule({
      photographers: data.photographers || [],
      bookings: data.bookings || [],
      progress: data.progress || {},
      edits: data.edits || {},
      photographerId: data.photographerId || session?.photographerId || "",
    });
  }

  useEffect(() => {
    if (!session || session.role !== "photographer") return undefined;
    let ignore = false;
    loadPhotographerSchedule()
      .then((data) => {
        if (ignore) return;
        setSchedule({
          photographers: data.photographers || [],
          bookings: data.bookings || [],
          progress: data.progress || {},
          edits: data.edits || {},
          photographerId: data.photographerId || session.photographerId || "",
        });
      })
      .catch((reason) => {
        if (!ignore) setError(reason.message);
      });
    return () => {
      ignore = true;
    };
  }, [session]);

  if (!session || session.role !== "photographer") return null;

  const mine = schedule.bookings.filter((booking) => booking.photographer === schedule.photographerId);
  const active = mine
    .filter((booking) => stageFrom(schedule.progress, booking.id) < 5)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const history = mine
    .filter((booking) => stageFrom(schedule.progress, booking.id) >= 5)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const months = new Map();
  mine.forEach((booking) => {
    const key = monthKey(booking);
    if (/^\d{4}-\d{2}$/.test(key)) months.set(key, (months.get(key) || 0) + 1);
  });

  async function mark(booking, stage) {
    setError("");
    setNotice("");
    const used = Number(schedule.edits?.[booking.id]) || 0;
    if (stage === 4 && used >= 3) {
      setError("Hasil edit untuk klien ini sudah mencapai 3 kali.");
      return;
    }
    try {
      await saveProgress(booking.id, stage, true);
      await refresh();
      setNotice(stage === 4 ? `Hasil edit tersimpan. Sisa ${Math.max(0, 2 - used)} kali.` : "Kurasi ditandai.");
    } catch (reason) {
      setError(reason.message);
    }
  }

  return (
    <div className="v2-app is-photo">
      <main className="v2-main">
        <header className="v2-top">
          <div>
            <p className="v2-kicker">Seraye Moments</p>
            <h1>Jadwal {session.name}</h1>
          </div>
          <button
            type="button"
            className="v2-btn v2-btn-line"
            onClick={() => {
              clearSession();
              setPhotoToken("");
              window.location.assign("/masuk");
            }}
          >
            Keluar
          </button>
        </header>
        {error ? <p className="v2-error">{error}</p> : null}
        {notice ? <p className="v2-notice">{notice}</p> : null}
        <DayLanes
          date={date}
          photographers={schedule.photographers}
          bookings={schedule.bookings}
          highlightId={schedule.photographerId}
          onShift={(step) => setDate(shiftDate(date, step))}
        />
        <section className="v2-stack">
          <p className="v2-kicker">Klien aktif</p>
          {active.length === 0 ? <p className="v2-empty">Belum ada klien aktif pada akun ini.</p> : null}
          {active.map((booking) => {
            const stage = Math.max(stageFrom(schedule.progress, booking.id), 3);
            const used = Number(schedule.edits?.[booking.id]) || 0;
            const adminChat = buildWhatsAppUrl(
              `Halo admin Seraye, saya ${session.name}. Mohon cek pengerjaan ${booking.name}, jam temu ${booking.startTime}–${booking.endTime || "—"} pada ${formatLong(booking.date)}.`,
            );
            return (
              <article className="v2-card v2-order" key={booking.id}>
                <h3>{formatLong(booking.date)} – {booking.name}</h3>
                <p>Jam temu {booking.startTime}–{booking.endTime || "—"} · {booking.packageName} · {booking.location || "—"}</p>
                <p className="v2-deadline">{workDeadline(booking.date)}</p>
                <ol className="v2-stages">
                  {PHOTO_STAGES.map((item) => (
                    <li key={item.id} className={item.id <= stage ? "is-on" : ""}>{item.id}. {item.label}</li>
                  ))}
                </ol>
                <p className="v2-hint">Pengerjaan fotografer mulai dari tahap 3. Edit paling urgent ada di urutan atas. Sisa simpan edit: {Math.max(0, 3 - used)} dari 3.</p>
                <div className="v2-photo-actions">
                  <button type="button" className="v2-btn v2-btn-forest" onClick={() => mark(booking, 3)}>Tandai kurasi</button>
                  <button type="button" className="v2-btn v2-btn-line" disabled={used >= 3} onClick={() => mark(booking, 4)}>Simpan hasil edit</button>
                  <a className="v2-btn v2-btn-line" href={adminChat} target="_blank" rel="noreferrer">Chat admin</a>
                </div>
              </article>
            );
          })}
        </section>
        <section className="v2-stack">
          <p className="v2-kicker">Histori pengerjaan</p>
          <div className="month-totals">
            {[...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, count]) => (
              <p key={key}><strong>{count}</strong> booking · {key}</p>
            ))}
          </div>
          {history.length === 0 ? <p className="v2-empty">Belum ada pengerjaan yang selesai.</p> : null}
          {history.map((booking) => (
            <article className="v2-card" key={booking.id}>
              <h3>{formatLong(booking.date)} – {booking.name}</h3>
              <p>Jam temu {booking.startTime}–{booking.endTime || "—"} · {booking.packageName}</p>
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
