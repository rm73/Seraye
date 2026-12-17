import { useEffect, useState } from "react";
import { drivePhotoSrc } from "./accountData";
import { loadGalleryAccess } from "./api";

export default function GalleryAccessApp() {
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get("kode") || "");
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [uploads, setUploads] = useState([]);

  async function open(accessCode) {
    setError("");
    try {
      const data = await loadGalleryAccess(accessCode.trim());
      setPayload(data);
    } catch (reason) {
      setPayload(null);
      setError(reason.message || "Kode akses tidak valid.");
    }
  }

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("kode");
    if (initial) open(initial);
  }, []);

  const photos = payload?.photos || [];

  return (
    <div className="gallery-access">
      <header className="gallery-access-head">
        <a href="/">Seraye Moments</a>
        <h1>Akses galeri klien</h1>
        <p>Masukkan kode yang diberikan admin untuk melihat, mengunduh, atau mengunggah foto tambahan.</p>
      </header>
      <form
        className="gallery-access-form account-card"
        onSubmit={(event) => {
          event.preventDefault();
          open(code);
        }}
      >
        <label>
          Kode akses
          <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="Contoh: AB12CD" autoComplete="off" />
        </label>
        <button className="btn btn-forest" type="submit">Buka galeri</button>
      </form>
      {error ? <p className="account-alert is-alert" role="status">{error}</p> : null}
      {payload ? (
        <section className="account-card">
          <h2>{payload.name} · {payload.packageName}</h2>
          <p className="account-muted">{payload.dateLabel} · {payload.location || "—"}</p>
          {payload.driveUrl ? (
            <p>
              <a className="btn btn-line" href={payload.driveUrl} target="_blank" rel="noreferrer">Unduh folder Google Drive</a>
            </p>
          ) : null}
          <div className="account-masonry">
            {photos.map((photo) => (
              <article key={photo.id} className="photo-tile">
                <button type="button" className="photo-open" onClick={() => setPreview(photo)}>
                  <img src={photo.src || drivePhotoSrc(photo.id, 640)} alt={photo.name || "Foto"} loading="lazy" />
                </button>
                <a className="btn btn-line" href={photo.src || drivePhotoSrc(photo.id, 2400)} download={photo.name || "foto.jpg"}>
                  Unduh
                </a>
              </article>
            ))}
          </div>
          <label className="gallery-upload">
            Unggah foto untuk admin (pratinjau di perangkat ini)
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(event) => {
                const files = [...(event.target.files || [])];
                setUploads(files.map((file) => ({ name: file.name, url: URL.createObjectURL(file) })));
              }}
            />
          </label>
          {uploads.length ? (
            <div className="gallery-upload-preview">
              {uploads.map((file) => (
                <img key={file.url} src={file.url} alt={file.name} />
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
      {preview ? (
        <div className="photo-preview" role="dialog" aria-modal="true" aria-label="Pratinjau">
          <button type="button" onClick={() => setPreview(null)}>Tutup</button>
          <img src={preview.src || drivePhotoSrc(preview.id, 1600)} alt={preview.name || "Pratinjau"} />
        </div>
      ) : null}
    </div>
  );
}