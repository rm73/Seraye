import { useEffect, useMemo, useState } from "react";
import { loadPhotographerSchedule, photoToken, postWorkflowAction, saveProgress, setPhotoToken, submitPhotographerRetouch } from "./api";
import { packageEditedPhotos } from "./packageSpec";
import { stageFrom, STAGES } from "./admin/store";
import {
  centralDriveUrl,
  formatWorkDeadline,
  PHOTOGRAPHER_STAGES,
  photographerStepState,
  workDeadlineStamp,
} from "./bookingMeta";
import { hasUrgentRevision, revisionsFor, syncRevisionMap } from "./revisions";
import { drivePhotoSrc, drivePhotos } from "./accountData";
import { roleStageHint, stageLabel, workflowEntry } from "./orderFlow";
import { hydrateWorkflowFromServer, mergeServerProgress, MAX_STAGE, saveWorkflow } from "./workflow";
import { clearSession, displayName, readSession } from "./session";
import { Icon, Pager, formatLong, shiftDate, todayStamp } from "./admin/ui";

const NAV = [
  ["track", "Track Pengerjaan", "calendar"],
  ["upload", "Unggah Hasil Foto", "image"],
  ["history", "Histori Pengerjaan", "users"],
  ["account", "Kelola Akun", "users"],
];

const PAGE_SIZE = 5;

function editedBase(booking) {
  const base = Number(booking.editedPhotos) || packageEditedPhotos(booking);
  const extra = Number(booking.extraPhotos) || 0;
  return { base, extra, total: base + extra };
}

function photoLabel(booking) {
  const count = editedBase(booking);
  if (!count.total) return booking.extraPhotos ? `${booking.extraPhotos} add-on` : "Sesuai paket";
  if (!count.extra) return `${count.total} Foto`;
  return `${count.total} Foto (${count.base} Paket + ${count.extra} Add-on)`;
}

function dayDiff(stamp) {
  if (!stamp) return 0;
  const end = new Date(`${stamp}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((end.getTime() - today.getTime()) / 86400000);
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

function closedOn(blocks, stamp) {
  return (blocks || []).some((block) => stamp >= block.startDate && stamp <= block.endDate && !block.startTime && !block.endTime);
}

export default function PhotographerApp() {
  const [session] = useState(() => readSession());
  const [schedule, setSchedule] = useState({
    bookings: [],
    blocks: [],
    progress: {},
    photographerId: "",
    revisions: {},
    bookingArchives: {},
    centralDriveUrl: "",
  });
  const [page, setPage] = useState("track");
  const [anchor, setAnchor] = useState(`${todayStamp().slice(0, 7)}-01`);
  const [selected, setSelected] = useState(todayStamp());
  const [focusId, setFocusId] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [doneOnly, setDoneOnly] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [edited, setEdited] = useState({});
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [markTick, setMarkTick] = useState(0);
  void markTick;

  useEffect(() => {
    if (!session || session.role !== "photographer" || !photoToken()) {
      window.location.replace("/masuk");
    }
  }, [session]);

  async function refresh() {
    const data = await loadPhotographerSchedule();
    syncRevisionMap(data.revisions);
    if (data.workflow) hydrateWorkflowFromServer(data.workflow);
    if (data.progress) mergeServerProgress(data.progress);
    setSchedule({
      bookings: data.bookings || [],
      blocks: data.blocks || [],
      progress: data.progress || {},
      photographerId: data.photographerId || session?.photographerId || "",
      revisions: data.revisions || {},
      bookingArchives: data.bookingArchives || {},
      centralDriveUrl: data.centralDriveUrl || "",
    });
  }

  useEffect(() => {
    if (!session || session.role !== "photographer") return undefined;
    let ignore = false;
    loadPhotographerSchedule()
      .then((data) => {
        if (ignore) return;
        syncRevisionMap(data.revisions);
        if (data.workflow) hydrateWorkflowFromServer(data.workflow);
        if (data.progress) mergeServerProgress(data.progress);
        setSchedule({
          bookings: data.bookings || [],
          blocks: data.blocks || [],
          progress: data.progress || {},
          photographerId: data.photographerId || session.photographerId || "",
          revisions: data.revisions || {},
          bookingArchives: data.bookingArchives || {},
          centralDriveUrl: data.centralDriveUrl || "",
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
    () => mine
      .filter((booking) => stageFrom(schedule.progress, booking.id) < MAX_STAGE)
      .sort((a, b) => {
        const ua = hasUrgentRevision(a.id, schedule.revisions) ? 1 : 0;
        const ub = hasUrgentRevision(b.id, schedule.revisions) ? 1 : 0;
        if (ub !== ua) return ub - ua;
        const orderA = Number(a.sortOrder) || 0;
        const orderB = Number(b.sortOrder) || 0;
        if (orderA !== orderB) return orderA - orderB;
        return workDeadlineStamp(a).localeCompare(workDeadlineStamp(b));
      }),
    [mine, schedule.progress, schedule.revisions],
  );
  const focus = mine.find((booking) => booking.id === focusId) || active[0] || mine[0] || null;

  if (!session || session.role !== "photographer") return null;

  const sharedDrive = centralDriveUrl(schedule);
  const cells = monthCells(anchor);
  const sessions = new Set(mine.map((booking) => booking.date));
  const deadlines = new Set(mine.map(workDeadlineStamp));
  const dayBookings = mine.filter((booking) => booking.date === selected);
  const dayDeadlines = mine.filter((booking) => workDeadlineStamp(booking) === selected);
  const dayDetail = dayBookings[0] || dayDeadlines[0] || null;
  const dayKind = dayBookings.length ? "Sesi Foto" : dayDeadlines.length ? "Deadline Edit" : closedOn(schedule.blocks, selected) ? "Libur / Ditutup" : "";

  async function advance(booking, targetStage) {
    const stage = stageFrom(schedule.progress, booking.id);
    const next = targetStage || (stage === 2 ? 3 : stage === 3 ? 4 : stage === 7 ? 7 : Math.min(7, stage + 1));
    if (next <= stage || next > 7) return;
    setError("");
    setNotice("");
    try {
      await saveProgress(booking.id, next, true);
      await refresh();
      setNotice(`Tahap ${STAGES[next - 1]?.label || next} ditandai untuk ${booking.name}.`);
    } catch (reason) {
      setError(reason.message);
    }
  }

  async function sendMarksToAdmin(booking) {
    const stage = stageFrom(schedule.progress, booking.id);
    if (stage !== 4) return;
    setError("");
    setNotice("");
    try {
      await postWorkflowAction({ bookingId: booking.id, action: "submit-marks" }, { photographer: true });
      await refresh();
      setNotice("Tanda kurasi dikirim ke admin. Tahap kini verifikasi admin.");
    } catch (reason) {
      setError(reason.message);
    }
  }

  async function finishRetouch(booking) {
    setError("");
    setNotice("");
    try {
      await submitPhotographerRetouch(booking.id, `Retouch selesai untuk ${booking.name}. Menunggu acc admin.`);
      saveWorkflow(booking.id, { retouchDoneAt: new Date().toISOString() });
      await refresh();
      setNotice("Retouch dikirim ke admin. Notifikasi chat admin terkirim.");
    } catch (reason) {
      setError(reason.message);
    }
  }

  const months = [...new Set(mine.map((booking) => String(booking.date || "").slice(0, 7)).filter((item) => /^\d{4}-\d{2}$/.test(item)))].sort().reverse();
  const history = mine.filter((booking) => {
    const blob = `${booking.name} ${booking.location}`.toLowerCase();
    if (query.trim() && !blob.includes(query.trim().toLowerCase())) return false;
    if (monthFilter && !String(booking.date).startsWith(monthFilter)) return false;
    if (doneOnly && stageFrom(schedule.progress, booking.id) < MAX_STAGE) return false;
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
            {page === "track" ? <p className="v2-lead">Pantau kalender deadline, detail klien yang di-assign admin, dan progres terhubung dengan admin & klien.</p> : null}
            {page === "history" ? <p className="v2-lead">Riwayat sesi, arsip perubahan booking dari admin, dan pekerjaan final.</p> : null}
            {page === "account" ? <p className="v2-lead">Kelola sesi masuk. Kata sandi hanya diubah oleh admin.</p> : null}
          </div>
          <div className="v2-cal-nav">
            <a href="/">Lihat situs</a>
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
                        <div><dt>Jam temu</dt><dd>{clockRange(dayDetail)}</dd></div>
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
                const urgent = hasUrgentRevision(booking.id, schedule.revisions);
                const openRevisions = revisionsFor(booking.id, schedule.revisions).items.filter((item) => item.status === "open");
                return (
                  <article className={`v2-card photo-job${urgent ? " is-urgent" : ""}`} key={booking.id}>
                    <header className="v2-card-head">
                      <div>
                        <h3>{booking.name}</h3>
                        <p className={dayDiff(workDeadlineStamp(booking)) <= 1 ? "is-soon" : ""}>{formatWorkDeadline(booking)}</p>
                        <p className="v2-hint">{roleStageHint("photographer", stage)} · {stageLabel(stage)}</p>
                        {urgent ? <p className="photo-urgent">Prioritas edit — target selesai 7 hari</p> : null}
                      </div>
                      {stage === 7 ? (
                        <button type="button" className="v2-btn v2-btn-forest" onClick={() => finishRetouch(booking)}>
                          Submit retouch ke admin
                        </button>
                      ) : (
                        <button type="button" className="v2-btn v2-btn-forest" disabled={stage >= 7 || stage === 4 || stage === 5 || stage === 6} onClick={() => advance(booking)}>
                          {stage === 2 ? "Selesai sesi" : stage === 3 ? "Raw sudah di Drive" : "Update tahap"}
                        </button>
                      )}
                    </header>
                    <div className="photo-facts">
                      <div><span>Jam temu</span><strong>{clockRange(booking)}</strong></div>
                      <div><span>Lokasi titik kumpul</span><strong>{booking.location || "—"}</strong></div>
                      <div><span>Paket layanan</span><strong>{booking.packageName}</strong></div>
                      <div><span>Jumlah foto diedit</span><strong>{photoLabel(booking)}</strong></div>
                    </div>
                    {openRevisions.length ? (
                      <div className="photo-revision-notes">
                        <strong>Catatan edit tambahan klien</strong>
                        <ul>
                          {openRevisions.map((item) => (
                            <li key={item.id}>
                              {item.priority ? <em className="is-priority">Prioritas</em> : null}
                              {item.note}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <div className="photo-stage-head">
                      <span>Progres pengerjaan fotografer</span>
                      <span>{STAGES[stage - 1]?.label}</span>
                    </div>
                    <ol className="photo-stages">
                      {PHOTOGRAPHER_STAGES.map((item) => (
                        <li key={item.label} className={photographerStepState(stage, item.stage)}>
                          {photographerStepState(stage, item.stage) === "is-done" ? "✓" : "•"} {item.label}
                        </li>
                      ))}
                    </ol>
                  </article>
                );
              })}
            </section>
          </div>
        ) : null}

        {page === "upload" && focus ? (
          <div className="v2-stack">
            {stageFrom(schedule.progress, focus.id) >= 3 ? (
              <section className="v2-card v2-curation">
                <header className="v2-card-head">
                  <h2>Kurasi image — tandai foto untuk klien</h2>
                  <button type="button" className="v2-btn v2-btn-forest" onClick={() => sendMarksToAdmin(focus)} disabled={stageFrom(schedule.progress, focus.id) !== 4}>
                    Kirim ke admin
                  </button>
                </header>
                <p className="v2-hint">Foto bertanda akan diverifikasi admin sebelum klien bisa memilih. Data tanda tidak hilang saat rollback tahap.</p>
                <div className="v2-folio-grid is-compact">
                  {(focus.photos?.length ? focus.photos : drivePhotos).map((photo) => {
                    const marked = Boolean(workflowEntry(schedule.workflow, focus.id).marks[photo.id]);
                    return (
                      <button
                        key={photo.id}
                        type="button"
                        className={marked ? "is-on" : ""}
                        onClick={async () => {
                          await postWorkflowAction({
                            bookingId: focus.id,
                            action: "toggle-mark",
                            photoId: photo.id,
                          }, { photographer: true });
                          await refresh();
                          setMarkTick((value) => value + 1);
                        }}
                      >
                        <img src={photo.src || drivePhotoSrc(photo.id, 400)} alt={photo.name || focus.name} />
                        <i>{marked ? "✓" : ""}</i>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}
            <section className="v2-card photo-upload-bar">
              <label>
                Klien aktif
                <select value={focus.id} onChange={(event) => setFocusId(event.target.value)}>
                  {mine.map((booking) => (
                    <option key={booking.id} value={booking.id}>{booking.name} — {booking.packageName} ({photoLabel(booking)})</option>
                  ))}
                </select>
              </label>
              <p className="v2-hint">Google Drive terpusat diatur admin. Fotografer mengunggah ke folder ini, bukan mengubah tautan.</p>
              <a className="v2-btn v2-btn-forest" href={focus.driveUrl || sharedDrive} target="_blank" rel="noreferrer">Buka Google Drive</a>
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
                    <button type="button" className="photo-thumb-open" onClick={() => setPreview({ src: file?.url || photo.src, name: photo.name })}>
                      <img src={file?.url || photo.src || drivePhotoSrc(photo.id, 480)} alt={photo.name || focus.name} />
                    </button>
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
                    <th>Nama klien & jam temu</th>
                    <th>Tanggal sesi</th>
                    <th>Paket & lokasi</th>
                    <th>Jumlah foto edit</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((booking) => {
                    const done = stageFrom(schedule.progress, booking.id) >= MAX_STAGE && booking.driveUrl;
                    return (
                      <tr key={booking.id}>
                        <td><strong>{booking.name}</strong><br />{clockRange(booking)}</td>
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
            {(schedule.bookingArchives && Object.keys(schedule.bookingArchives).length) ? (
              <section className="v2-card">
                <h2>Arsip perubahan booking (admin)</h2>
                <p className="v2-hint">Setiap kali admin mengubah jadwal atau detail booking, versi lama tersimpan otomatis.</p>
                <ul className="photo-archive-list">
                  {mine.flatMap((booking) => (schedule.bookingArchives[booking.id] || []).map((entry) => (
                    <li key={`${booking.id}-${entry.at}`}>
                      <strong>{booking.name}</strong> · {new Date(entry.at).toLocaleString("id-ID")}
                      <span>{entry.booking?.date} {entry.booking?.startTime} → fotografer {entry.booking?.photographer || "—"}</span>
                    </li>
                  )))}
                </ul>
              </section>
            ) : null}
          </section>
        ) : null}

        {page === "account" ? (
          <section className="v2-card v2-stack">
            <h2>{displayName(session.identity) || session.name}</h2>
            <p>Nomor masuk: <strong>{session.identity}</strong></p>
            <p className="v2-hint">Untuk mengganti kata sandi, hubungi admin Seraye Moments. Admin mengatur sandi dari menu Kelola Akun Pengguna.</p>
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
          </section>
        ) : null}
        {preview ? (
          <div className="photo-preview" role="dialog" aria-modal="true" aria-label="Pratinjau foto">
            <button type="button" onClick={() => setPreview(null)}>Tutup</button>
            <img src={preview.src || drivePhotoSrc(preview.id, 1600)} alt={preview.name || "Pratinjau"} />
          </div>
        ) : null}
      </main>
    </div>
  );
}
