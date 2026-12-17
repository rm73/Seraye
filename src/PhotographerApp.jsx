import { useEffect, useMemo, useState } from "react";
import { loadPhotographerSchedule, photoToken, savePhotographerDrive, saveProgress, setPhotoToken } from "./api";
import { packages } from "./data";
import { stageFrom } from "./admin/store";
import { clearSession, readSession } from "./session";
import { Icon, Pager, formatLong, shiftDate, todayStamp, whatsAppLink } from "./admin/ui";

const NAV = [
  ["track", "Track Pengerjaan", "calendar"],
  ["upload", "Unggah Hasil Foto", "image"],
  ["queue", "Antrian", "clock"],
  ["history", "Data Booking", "users"],
];

const STAGE_LABELS = ["Sesi foto", "Foto diunggah", "Kurasi klien", "Retouch", "Final gdrive"];
const CHAT_KEY = "seraye-photo-chat";
const PAGE_SIZE = 5;

function readChat() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHAT_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function editedBase(booking) {
  const pack = packages.find((item) => item.id === booking.packageId);
  const point = pack?.points?.find((item) => /edited photo/i.test(item));
  const base = point ? Number(String(point).match(/\d+/)?.[0]) || 0 : 0;
  const extra = Number(booking.extraPhotos) || 0;
  return { base, extra, total: base + extra };
}

function photoLabel(booking) {
  const count = editedBase(booking);
  if (!count.total) return booking.extraPhotos ? `${booking.extraPhotos} add-on` : "Sesuai paket";
  if (!count.extra) return `${count.total} Foto`;
  return `${count.total} Foto (${count.base} Paket + ${count.extra} Add-on)`;
}

function deadlineStamp(booking) {
  return booking?.date ? shiftDate(booking.date, 7) : "";
}

function dayDiff(stamp) {
  if (!stamp) return 0;
  const end = new Date(`${stamp}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((end.getTime() - today.getTime()) / 86400000);
}

function deadlineText(booking) {
  const diff = dayDiff(deadlineStamp(booking));
  if (diff > 1) return `Deadline: ${diff} Hari Lagi`;
  if (diff === 1) return "Deadline: Besok";
  if (diff === 0) return "Deadline: Hari ini";
  return `Deadline: lewat ${Math.abs(diff)} hari`;
}

function monthCells(anchor) {
  const [year, month] = anchor.split("-").map(Number);
  const first = new Date(year, month - 1, 1);
  const pad = (first.getDay() + 6) % 7;
  const days = new Date(year, month, 0).getDate();
  const cells = [];
  for (let index = 0; index < pad; index += 1) {
    const date = new Date(year, month - 1, index - pad + 1);
    cells.push({ stamp: shiftDate(iso(new Date(year, month - 1, 1)), index - pad), outside: true, day: date.getDate() });
  }
  for (let day = 1; day <= days; day += 1) {
    cells.push({ stamp: iso(new Date(year, month - 1, day)), outside: false, day });
  }
  while (cells.length % 7 !== 0) {
    const last = cells[cells.length - 1].stamp;
    const next = shiftDate(last, 1);
    cells.push({ stamp: next, outside: true, day: Number(next.slice(8)) });
  }
  return cells;
}

function iso(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function shiftMonth(anchor, step) {
  const [year, month] = anchor.split("-").map(Number);
  return iso(new Date(year, month - 1 + step, 1));
}

function monthTitle(anchor) {
  const [year, month] = anchor.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
}

function clockRange(booking) {
  const start = String(booking.startTime || "").slice(0, 5).replace(":", ".");
  const end = String(booking.endTime || "").slice(0, 5).replace(":", ".");
  if (!start) return "—";
  return `${start}${end ? ` - ${end}` : ""} WIB`;
}

function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0] || "").join("").toUpperCase() || "SM";
}

function closedOn(blocks, stamp) {
  return (blocks || []).some((block) => stamp >= block.startDate && stamp <= block.endDate && !block.startTime && !block.endTime);
}

export default function PhotographerApp() {
  const [session] = useState(() => readSession());
  const [schedule, setSchedule] = useState({ bookings: [], blocks: [], progress: {}, photographerId: "" });
  const [page, setPage] = useState("track");
  const [anchor, setAnchor] = useState(`${todayStamp().slice(0, 7)}-01`);
  const [selected, setSelected] = useState(todayStamp());
  const [focusId, setFocusId] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [doneOnly, setDoneOnly] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [driveDraft, setDriveDraft] = useState("");
  const [edited, setEdited] = useState({});
  const [chat, setChat] = useState(readChat);
  const [draft, setDraft] = useState("");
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
      bookings: data.bookings || [],
      blocks: data.blocks || [],
      progress: data.progress || {},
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
          bookings: data.bookings || [],
          blocks: data.blocks || [],
          progress: data.progress || {},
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

  const mine = useMemo(
    () => schedule.bookings.filter((booking) => booking.photographer === schedule.photographerId),
    [schedule.bookings, schedule.photographerId],
  );
  const active = useMemo(
    () => mine.filter((booking) => stageFrom(schedule.progress, booking.id) < 5).sort((a, b) => deadlineStamp(a).localeCompare(deadlineStamp(b))),
    [mine, schedule.progress],
  );
  const focus = mine.find((booking) => booking.id === focusId) || active[0] || mine[0] || null;

  useEffect(() => {
    setDriveDraft(focus?.driveUrl || "");
  }, [focus?.id, focus?.driveUrl]);

  if (!session || session.role !== "photographer") return null;

  const cells = monthCells(anchor);
  const sessions = new Set(mine.map((booking) => booking.date));
  const deadlines = new Set(mine.map(deadlineStamp));
  const dayBookings = mine.filter((booking) => booking.date === selected);
  const dayDeadlines = mine.filter((booking) => deadlineStamp(booking) === selected);
  const dayDetail = dayBookings[0] || dayDeadlines[0] || null;
  const dayKind = dayBookings.length ? "Sesi Foto" : dayDeadlines.length ? "Deadline Edit" : closedOn(schedule.blocks, selected) ? "Libur / Ditutup" : "";

  async function advance(booking) {
    const stage = stageFrom(schedule.progress, booking.id);
    if (stage >= 4) return;
    setError("");
    setNotice("");
    try {
      await saveProgress(booking.id, stage + 1, true);
      await refresh();
      setNotice(`Tahap ${STAGE_LABELS[stage]} ditandai untuk ${booking.name}.`);
    } catch (reason) {
      setError(reason.message);
    }
  }

  async function saveDrive(booking) {
    setError("");
    setNotice("");
    try {
      await savePhotographerDrive(booking.id, driveDraft.trim());
      await refresh();
      setNotice("Tautan Drive tersimpan. Tahap final ditandai.");
      window.open(driveDraft.trim(), "_blank", "noopener");
    } catch (reason) {
      setError(reason.message);
    }
  }

  function sendChat(booking) {
    const text = draft.trim();
    if (!text) return;
    const next = {
      ...chat,
      [booking.id]: [...(chat[booking.id] || []), { id: `${Date.now()}`, from: "photo", text, at: new Date().toISOString() }],
    };
    localStorage.setItem(CHAT_KEY, JSON.stringify(next));
    setChat(next);
    setDraft("");
  }

  const months = [...new Set(mine.map((booking) => String(booking.date || "").slice(0, 7)).filter((item) => /^\d{4}-\d{2}$/.test(item)))].sort().reverse();
  const history = mine.filter((booking) => {
    const blob = `${booking.name} ${booking.location}`.toLowerCase();
    if (query.trim() && !blob.includes(query.trim().toLowerCase())) return false;
    if (monthFilter && !String(booking.date).startsWith(monthFilter)) return false;
    if (doneOnly && stageFrom(schedule.progress, booking.id) < 5) return false;
    return true;
  });
  const pages = Math.max(1, Math.ceil(history.length / PAGE_SIZE));
  const historyPageSafe = Math.min(historyPage, pages);
  const historyRows = history.slice((historyPageSafe - 1) * PAGE_SIZE, historyPageSafe * PAGE_SIZE);
  const photos = focus?.photos || [];
  const visiblePhotos = photos.filter((photo) => {
    if (filter === "picked") return Boolean(photo.note);
    if (filter === "edited") return Boolean(edited[`${focus?.id}:${photo.id}`]);
    return true;
  });
  const thread = focus ? [
    ...(focus.notes ? [{ id: "note", from: "client", text: focus.notes, at: focus.createdAt || "" }] : []),
    ...(chat[focus.id] || []),
  ] : [];

  return (
    <div className="v2-app is-photo">
      <aside className="v2-side">
        <p className="v2-brand">Seraye Moments</p>
        <small>Photographer portal</small>
        <nav aria-label="Menu fotografer">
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
          <div>
            <h1>{NAV.find(([id]) => id === page)?.[1]}</h1>
            {page === "track" ? <p className="v2-lead">Pantau kalender deadline, detail klien yang di-assign admin, dan progres 5 tahap pengerjaan.</p> : null}
            {page === "history" ? <p className="v2-lead">Riwayat sesi foto dan dokumentasi pengerjaan yang telah selesai.</p> : null}
          </div>
          <div className="v2-cal-nav">
            <a href="/">Lihat situs</a>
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
          </div>
        </header>
        {error ? <p className="v2-error">{error}</p> : null}
        {notice ? <p className="v2-notice">{notice}</p> : null}

        {page === "track" ? (
          <div className="v2-stack">
            <section className="v2-card photo-cal">
              <div className="v2-card-head">
                <div>
                  <h2>{monthTitle(anchor)}</h2>
                  <p>Pantau jadwal sesi pemotretan dan tenggat waktu pengeditan</p>
                </div>
                <div className="v2-cal-nav">
                  <button type="button" aria-label="Bulan sebelumnya" onClick={() => setAnchor(shiftMonth(anchor, -1))}>
                    <Icon name="left" />
                  </button>
                  <button type="button" onClick={() => { const today = todayStamp(); setAnchor(`${today.slice(0, 7)}-01`); setSelected(today); }}>Bulan Ini</button>
                  <button type="button" aria-label="Bulan berikutnya" onClick={() => setAnchor(shiftMonth(anchor, 1))}>
                    <Icon name="chevron" />
                  </button>
                </div>
              </div>
              <div className="v2-cal-layout">
                <div>
                  <div className="v2-cal-week">{["MIN", "SEN", "SEL", "RAB", "KAM", "JUM", "SAB"].map((day) => <span key={day}>{day}</span>)}</div>
                  <div className="v2-cal-grid">
                    {cells.map((cell) => {
                      const sessionDay = sessions.has(cell.stamp);
                      const dueDay = deadlines.has(cell.stamp);
                      const tone = [
                        cell.outside ? "is-out" : "",
                        cell.stamp === selected ? "is-selected" : "",
                        sessionDay ? "is-session" : "",
                        !sessionDay && dueDay ? "is-deadline" : "",
                        !sessionDay && !dueDay && closedOn(schedule.blocks, cell.stamp) ? "is-closed" : "",
                      ].filter(Boolean).join(" ");
                      return (
                        <button key={cell.stamp} type="button" className={tone} onClick={() => setSelected(cell.stamp)}>
                          {cell.day}
                        </button>
                      );
                    })}
                  </div>
                  <p className="photo-legend">
                    <span><i className="is-selected" /> Terpilih</span>
                    <span><i className="is-session" /> Sesi Foto</span>
                    <span><i className="is-deadline" /> Deadline Edit</span>
                    <span><i className="is-closed" /> Libur / Ditutup</span>
                  </p>
                </div>
                <aside className="photo-day">
                  <p>Tanggal terpilih · {formatLong(selected)}</p>
                  <h3>{dayKind || "Tidak ada jadwal"}</h3>
                  {dayDetail ? (
                    <>
                      <strong>{dayDetail.name}</strong>
                      <dl>
                        <div><dt>Nomor WhatsApp</dt><dd>{dayDetail.whatsapp || "—"}</dd></div>
                        <div><dt>Lokasi tikum</dt><dd>{dayDetail.location || "—"}</dd></div>
                        <div><dt>Paket layanan</dt><dd>{dayDetail.packageName}</dd></div>
                      </dl>
                    </>
                  ) : <p>Tidak ada sesi atau deadline pada tanggal ini.</p>}
                </aside>
              </div>
            </section>

            <section className="v2-stack">
              <div className="v2-card-head">
                <h2>Klien Aktif & Tahap Pengerjaan</h2>
                <span className="photo-count">{active.length} Tugas Aktif</span>
              </div>
              {active.length === 0 ? <p className="v2-empty">Belum ada klien aktif pada akun ini.</p> : null}
              {active.map((booking) => {
                const stage = stageFrom(schedule.progress, booking.id);
                return (
                  <article className="v2-card photo-job" key={booking.id}>
                    <header className="v2-card-head">
                      <div>
                        <h3>{booking.name}</h3>
                        <p className={dayDiff(deadlineStamp(booking)) <= 1 ? "is-soon" : ""}>{deadlineText(booking)}</p>
                      </div>
                      <button type="button" className="v2-btn v2-btn-forest" disabled={stage >= 4} onClick={() => advance(booking)}>Update Tahap</button>
                    </header>
                    <div className="photo-facts">
                      <div><span>Nomor WhatsApp</span><strong>{booking.whatsapp || "—"}</strong></div>
                      <div><span>Lokasi titik kumpul</span><strong>{booking.location || "—"}</strong></div>
                      <div><span>Paket layanan</span><strong>{booking.packageName}</strong></div>
                      <div><span>Jumlah foto diedit</span><strong>{photoLabel(booking)}</strong></div>
                    </div>
                    <div className="photo-stage-head">
                      <span>Progres 5 tahap pengerjaan</span>
                      <span>Tahap {stage} dari 5: {STAGE_LABELS[stage - 1]}</span>
                    </div>
                    <ol className="photo-stages">
                      {STAGE_LABELS.map((label, index) => {
                        const id = index + 1;
                        const state = id < stage ? "is-done" : id === stage ? "is-now" : "";
                        return <li key={label} className={state}>{id < stage ? "✓" : id}. {label}</li>;
                      })}
                    </ol>
                  </article>
                );
              })}
            </section>
          </div>
        ) : null}

        {page === "upload" && focus ? (
          <div className="v2-stack">
            <section className="v2-card photo-upload-bar">
              <label>
                Klien aktif
                <select value={focus.id} onChange={(event) => setFocusId(event.target.value)}>
                  {mine.map((booking) => (
                    <option key={booking.id} value={booking.id}>{booking.name} — {booking.packageName} ({photoLabel(booking)})</option>
                  ))}
                </select>
              </label>
              <label>
                Tautan Google Drive
                <input value={driveDraft} onChange={(event) => setDriveDraft(event.target.value)} placeholder="https://drive.google.com/..." />
              </label>
              <button type="button" className="v2-btn v2-btn-forest" onClick={() => saveDrive(focus)}>Simpan & Arahkan ke GDrive</button>
            </section>
            <div className="photo-filters" role="tablist" aria-label="Filter foto">
              <button type="button" className={filter === "all" ? "is-on" : ""} onClick={() => setFilter("all")}>Semua Foto ({photos.length})</button>
              <button type="button" className={filter === "picked" ? "is-on" : ""} onClick={() => setFilter("picked")}>Pilihan Kurasi Klien ({photos.filter((photo) => photo.note).length})</button>
              <button type="button" className={filter === "edited" ? "is-on" : ""} onClick={() => setFilter("edited")}>Sudah Diedit ({photos.filter((photo) => edited[`${focus.id}:${photo.id}`]).length})</button>
            </div>
            {visiblePhotos.length === 0 ? <p className="v2-empty">Belum ada foto kurasi untuk klien ini. Foto muncul setelah klien memilih dari hasil yang diunggah admin.</p> : null}
            <div className="photo-grid">
              {visiblePhotos.map((photo) => {
                const key = `${focus.id}:${photo.id}`;
                const file = edited[key];
                return (
                  <article key={photo.id}>
                    <img src={file?.url || photo.src} alt={photo.name || focus.name} />
                    <div>
                      <span className={file ? "is-done" : "is-due"}>{file ? "Selesai Edit" : "Perlu Retouch"}</span>
                      {photo.note ? <p>“{photo.note}”</p> : <p>{photo.name || "Tanpa catatan kurasi."}</p>}
                      <label className={file ? "v2-btn v2-btn-line" : "v2-btn v2-btn-forest"}>
                        {file ? "Ganti File Edit" : "Upload Hasil Edit"}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(event) => {
                            const next = event.target.files?.[0];
                            if (!next) return;
                            setEdited((current) => ({ ...current, [key]: { url: URL.createObjectURL(next), name: next.name } }));
                          }}
                        />
                      </label>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : null}
        {page === "upload" && !focus ? <p className="v2-empty">Belum ada booking yang ditugaskan ke akun ini.</p> : null}

        {page === "queue" ? (
          <div className="photo-queue">
            <div className="photo-queue-list">
              {active.length === 0 ? <p className="v2-empty">Antrian kosong.</p> : null}
              {active.map((booking) => {
                const stage = stageFrom(schedule.progress, booking.id);
                const soon = dayDiff(deadlineStamp(booking)) <= 1;
                const picked = (focus?.id || active[0]?.id) === booking.id;
                return (
                  <button key={booking.id} type="button" className={picked ? "is-on" : ""} onClick={() => setFocusId(booking.id)}>
                    <span className="photo-avatar">{initials(booking.name)}</span>
                    <span>
                      <strong>{booking.name}</strong>
                      <small>{booking.packageName} · {STAGE_LABELS[stage - 1]}</small>
                      <small>{booking.notes ? `“${booking.notes}”` : "Belum ada catatan klien."}</small>
                    </span>
                    <em className={soon ? "is-soon" : ""}>{deadlineText(booking).replace("Deadline: ", "Deadline: ")}</em>
                  </button>
                );
              })}
            </div>
            {focus ? (
              <section className="photo-thread">
                <header>
                  <div>
                    <h2>{focus.name}</h2>
                    <p>{focus.whatsapp || "—"} · {focus.packageName}</p>
                  </div>
                  <a className="v2-btn v2-btn-forest" href={whatsAppLink(focus.whatsapp)} target="_blank" rel="noreferrer">Chat via WhatsApp</a>
                </header>
                <p className="photo-thread-day">Hari ini · Sesi {STAGE_LABELS[stageFrom(schedule.progress, focus.id) - 1]}</p>
                <div className="photo-bubbles">
                  {thread.length === 0 ? <p className="v2-empty">Belum ada pesan. Catatan klien dan balasanmu di browser ini tampil di sini.</p> : null}
                  {thread.map((item) => (
                    <article key={item.id} className={item.from === "photo" ? "is-photo" : ""}>
                      <p>{item.text}</p>
                      <time>{item.at ? new Date(item.at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : ""} WIB</time>
                    </article>
                  ))}
                </div>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    sendChat(focus);
                  }}
                >
                  <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={`Tulis pesan untuk ${focus.name}...`} />
                  <button className="v2-btn v2-btn-forest" type="submit">Kirim</button>
                </form>
              </section>
            ) : null}
          </div>
        ) : null}

        {page === "history" ? (
          <section className="v2-stack">
            <div className="photo-history-tools">
              <label>
                <Icon name="search" />
                <input value={query} onChange={(event) => { setQuery(event.target.value); setHistoryPage(1); }} placeholder="Cari nama klien atau lokasi sesi..." />
              </label>
              <select value={monthFilter} onChange={(event) => { setMonthFilter(event.target.value); setHistoryPage(1); }} aria-label="Filter tanggal">
                <option value="">Semua Tanggal</option>
                {months.map((month) => <option key={month} value={month}>{monthTitle(`${month}-01`)}</option>)}
              </select>
              <div className="photo-filters">
                <button type="button" className={doneOnly ? "" : "is-on"} onClick={() => { setDoneOnly(false); setHistoryPage(1); }}>Semua</button>
                <button type="button" className={doneOnly ? "is-on" : ""} onClick={() => { setDoneOnly(true); setHistoryPage(1); }}>Selesai / Final GDrive</button>
              </div>
            </div>
            <div className="v2-table-wrap">
              <table className="v2-table">
                <thead>
                  <tr>
                    <th>Nama klien & no. WA</th>
                    <th>Tanggal sesi</th>
                    <th>Paket & lokasi</th>
                    <th>Jumlah foto edit</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((booking) => {
                    const done = stageFrom(schedule.progress, booking.id) >= 5 && booking.driveUrl;
                    return (
                      <tr key={booking.id}>
                        <td><strong>{booking.name}</strong><br />{booking.whatsapp || "—"}</td>
                        <td>{formatLong(booking.date)}<br />{clockRange(booking)}</td>
                        <td><strong>{booking.packageName}</strong><br />{booking.location || "—"}</td>
                        <td>{photoLabel(booking)}</td>
                        <td>
                          {done ? (
                            <a className="v2-btn v2-btn-forest" href={booking.driveUrl} target="_blank" rel="noreferrer">Lihat GDrive</a>
                          ) : (
                            <button type="button" className="v2-btn photo-gold" onClick={() => { setFocusId(booking.id); setPage("upload"); }}>Upload Hasil</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {historyRows.length === 0 ? <p className="v2-empty">Tidak ada riwayat yang cocok.</p> : null}
            </div>
            <div className="v2-list-foot">
              <p>Menampilkan {historyRows.length} dari {history.length} riwayat sesi selesai</p>
              <Pager page={historyPageSafe} pages={pages} onPage={setHistoryPage} />
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
