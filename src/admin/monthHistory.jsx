import { useState } from "react";
import { ledgerAutoStatus } from "../workflow";
import { stageFrom } from "./store";
import { ConfirmDialog } from "./ui";

function monthKey(booking) {
  const key = String(booking.createdAt || booking.date || "").slice(0, 7);
  return /^\d{4}-\d{2}$/.test(key) ? key : "";
}

export function BookingMonthHistory({ schedule, onDeleteMonth }) {
  const [pending, setPending] = useState("");
  const progress = schedule.progress || {};
  const rows = [...schedule.bookings.reduce((map, booking) => {
    const key = monthKey(booking);
    if (!key) return map;
    if (!map.has(key)) map.set(key, { total: 0, dp: 0, lunas: 0, selesai: 0, cancel: 0 });
    const bucket = map.get(key);
    bucket.total += 1;
    const status = ledgerAutoStatus(booking, stageFrom(progress, booking.id));
    if (status === "cancel") bucket.cancel += 1;
    else if (status === "selesai") bucket.selesai += 1;
    else if (status === "lunas") bucket.lunas += 1;
    else bucket.dp += 1;
    return map;
  }, new Map()).entries()].sort((a, b) => b[0].localeCompare(a[0]));

  return (
    <details className="v2-card month-totals v2-month-details">
      <summary className="v2-month-summary">
        <span>Riwayat booking per bulan</span>
        <em>{rows.length ? `${rows.reduce((sum, [, c]) => sum + c.total, 0)} booking` : "Belum ada data"}</em>
      </summary>
      <div className="v2-month-panel">
        <div className="v2-month-panel-head">
          <button type="button" className="v2-btn v2-btn-line v2-btn-sm" onClick={() => setPending("__all__")}>Hapus semua</button>
        </div>
        <div className="v2-table-wrap">
          <table className="v2-table">
            <thead>
              <tr>
                <th>Bulan</th>
                <th>Total</th>
                <th>DP</th>
                <th>Lunas</th>
                <th>Selesai</th>
                <th>Cancel</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={7}>Belum ada booking tercatat.</td></tr>
              ) : null}
              {rows.map(([key, counts]) => (
                <tr key={key}>
                  <td>{key}</td>
                  <td>{counts.total}</td>
                  <td>{counts.dp}</td>
                  <td>{counts.lunas}</td>
                  <td>{counts.selesai}</td>
                  <td>{counts.cancel}</td>
                  <td className="v2-month-actions">
                    <button type="button" className="v2-btn v2-btn-line v2-btn-sm" onClick={() => setPending(key)}>Hapus</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="v2-hint">DP, Lunas, dan Selesai terisi otomatis. Cancel bisa diatur per booking di Booking List.</p>
      </div>
      {pending ? (
        <ConfirmDialog
          title={pending === "__all__" ? "Hapus semua riwayat booking?" : `Hapus riwayat ${pending}?`}
          onClose={() => setPending("")}
          onConfirm={async () => {
            const target = pending;
            setPending("");
            if (onDeleteMonth) await onDeleteMonth(target);
          }}
        >
          {pending === "__all__" ? (
            <>Semua data booking akan dihapus. Mock customer tidak ikut terhapus.</>
          ) : (
            <>Booking bulan <strong>{pending}</strong> akan dihapus permanen.</>
          )}
        </ConfirmDialog>
      ) : null}
    </details>
  );
}