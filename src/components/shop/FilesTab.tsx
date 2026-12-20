"use client";

import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { api } from "../api";
import type { FileInfo } from "../types";

const MAX_BROCHURES = 3;
const MAX_SAMPLES = 30;

/** Shrinks a photo in the browser so uploads are fast and under 5 MB. */
async function shrinkImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
    throw new Error(`${file.name} isn't a photo. Use JPG or PNG.`);
  }
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (blob) return blob;
  } catch {
    /* fall back to the original file */
  }
  return file;
}

function sizeText(n: number) {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function FilesTab({ files, setFiles }: { files: FileInfo[]; setFiles: Dispatch<SetStateAction<FileInfo[]>> }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const brochureInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const brochures = files.filter((f) => f.kind === "brochure");
  const samples = files.filter((f) => f.kind === "sample");

  async function upload(kind: "brochure" | "sample", list: FileList | null) {
    if (!list || list.length === 0) return;
    setError("");
    const room = kind === "brochure" ? MAX_BROCHURES - brochures.length : MAX_SAMPLES - samples.length;
    const chosen = Array.from(list).slice(0, Math.max(0, room));
    if (list.length > chosen.length) setError(`Only ${kind === "brochure" ? MAX_BROCHURES : MAX_SAMPLES} ${kind === "brochure" ? "brochures" : "photos"} allowed. Extra files were skipped.`);
    const added: FileInfo[] = [];
    for (let i = 0; i < chosen.length; i++) {
      const f = chosen[i];
      setBusy(`Uploading ${i + 1} of ${chosen.length}…`);
      try {
        const form = new FormData();
        form.set("kind", kind);
        if (kind === "sample") {
          const blob = await shrinkImage(f);
          form.set("file", blob, f.name.replace(/\.[^.]+$/, "") + ".jpg");
        } else {
          if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name} is over 10 MB.`);
          form.set("file", f, f.name);
        }
        const r = await api<{ file: FileInfo }>("/api/shop/files", "POST", form);
        added.push(r.file);
        setFiles((cur) => [...cur, r.file]);
      } catch (err) {
        setError((err as Error).message);
        break;
      }
    }
    setBusy("");
    if (brochureInput.current) brochureInput.current.value = "";
    if (photoInput.current) photoInput.current.value = "";
    if (kind === "brochure" && added.some((a) => !a.hasText)) {
      setError("Uploaded. The bot can send this file, but couldn't read its text, so it won't answer questions from it. Add the key details to your shop information too.");
    }
  }

  async function remove(f: FileInfo) {
    if (!window.confirm(`Delete ${f.kind === "brochure" ? f.name : "this photo"}?`)) return;
    setError("");
    try {
      await api(`/api/shop/files/${f.id}`, "DELETE");
      setFiles((cur) => cur.filter((x) => x.id !== f.id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div>
      {error && <div className="notice warn">{error}</div>}
      {busy && <div className="notice ok">{busy}</div>}

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Brochures</h2>
          <span className="badge">{brochures.length} / {MAX_BROCHURES}</span>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>PDF or Word files, up to 10 MB each. The bot sends one when a customer asks, and also reads it to answer questions.</p>
        {brochures.map((f) => (
          <div className="doc-row" key={f.id}>
            <div className="doc-icon">{/\.pdf$/i.test(f.name) ? "PDF" : "DOC"}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <a href={`/api/shop/files/${f.id}`} target="_blank" rel="noopener noreferrer" style={{ wordBreak: "break-all" }}>{f.name}</a>
              <div className="small muted">{sizeText(f.size)}{f.hasText ? "" : " · text not readable"}</div>
            </div>
            <button className="btn danger small" onClick={() => remove(f)}>Delete</button>
          </div>
        ))}
        {brochures.length < MAX_BROCHURES && (
          <>
            <input ref={brochureInput} type="file" hidden accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => upload("brochure", e.target.files)} />
            <button className="btn secondary" style={{ marginTop: 10 }} disabled={Boolean(busy)} onClick={() => brochureInput.current?.click()}>+ Add brochure</button>
          </>
        )}
      </div>

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Sample photos</h2>
          <span className="badge">{samples.length} / {MAX_SAMPLES}</span>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>
          Photos of your work. When a customer asks, the bot sends 5 at a time and asks if they want more.
        </p>
        {samples.length > 0 && (
          <div className="files" style={{ marginBottom: 12 }}>
            {samples.map((f) => (
              <div className="thumb" key={f.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/shop/files/${f.id}`} alt={f.name} loading="lazy" />
                <button className="btn danger small" onClick={() => remove(f)} aria-label="Delete photo">✕</button>
              </div>
            ))}
          </div>
        )}
        {samples.length < MAX_SAMPLES && (
          <>
            <input ref={photoInput} type="file" hidden multiple accept="image/jpeg,image/png,image/webp"
              onChange={(e) => upload("sample", e.target.files)} />
            <button className="btn secondary" disabled={Boolean(busy)} onClick={() => photoInput.current?.click()}>+ Add photos</button>
          </>
        )}
      </div>
    </div>
  );
}
