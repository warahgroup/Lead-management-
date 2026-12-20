import crypto from "node:crypto";
import { LIMITS } from "./config";
import { getDb } from "./db";
import { getStore } from "./storage";
import { HttpError } from "./http";
import { listFiles, type ShopFile } from "./repo";

// Uploads are checked by their real bytes, not by the name or the browser's
// claimed type.

export type Kind = "brochure" | "sample";

interface Detected {
  mime: string;
  ext: string;
}

function startsWith(b: Uint8Array, sig: number[]): boolean {
  return sig.every((v, i) => b[i] === v);
}

export function sniff(bytes: Uint8Array, fileName: string): Detected | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg" };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: "png" };
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: "application/pdf", ext: "pdf" };
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) && /\.doc$/i.test(fileName)) {
    return { mime: "application/msword", ext: "doc" };
  }
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && /\.docx$/i.test(fileName)) {
    // A .docx is a zip; check it holds the Word document part.
    const head = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 200_000))).toString("latin1");
    if (head.includes("word/")) {
      return { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
    }
  }
  return null;
}

export function cleanFileName(name: string, ext: string): string {
  const base = name
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N} _().-]/gu, "")
    .trim()
    .slice(0, 60);
  return `${base || "file"}.${ext}`;
}

export async function extractText(bytes: Uint8Array, mime: string): Promise<string> {
  try {
    if (mime === "application/pdf") {
      const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await pdfText(pdf, { mergePages: true });
      return String(text).replace(/\s+\n/g, "\n").trim().slice(0, 20000);
    }
    if (mime.includes("wordprocessingml")) {
      const mammoth = await import("mammoth");
      const r = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      return r.value.trim().slice(0, 20000);
    }
  } catch (err) {
    console.error("Text extraction failed:", (err as Error).message);
  }
  return ""; // old .doc files and unreadable files: sent on request, not read
}

export async function saveUpload(shopId: string, kind: Kind, fileName: string, bytes: Uint8Array): Promise<ShopFile> {
  const detected = sniff(bytes, fileName);
  if (kind === "sample") {
    if (!detected || !detected.mime.startsWith("image/")) throw new HttpError(400, "Photos must be JPG or PNG.");
    if (bytes.length > LIMITS.maxImageBytes) throw new HttpError(400, "Each photo must be under 5 MB.");
  } else {
    if (!detected || detected.mime.startsWith("image/")) throw new HttpError(400, "Brochures must be PDF or Word (.doc, .docx).");
    if (bytes.length > LIMITS.maxDocBytes) throw new HttpError(400, "Each file must be under 10 MB.");
  }

  const existing = await listFiles(shopId, kind);
  const max = kind === "sample" ? LIMITS.maxSamples : LIMITS.maxBrochures;
  if (existing.length >= max) {
    throw new HttpError(400, kind === "sample" ? `You can keep up to ${max} photos. Remove one first.` : `You can keep up to ${max} files. Remove one first.`);
  }

  const id = crypto.randomUUID();
  const key = `${shopId}/${kind}/${id}.${detected.ext}`;
  await getStore().put(key, bytes, detected.mime);
  const text = kind === "brochure" ? await extractText(bytes, detected.mime) : null;
  const position = existing.length ? Math.max(...existing.map((f) => f.position)) + 1 : 0;

  const db = await getDb();
  const r = await db.query<ShopFile>(
    `insert into shop_files (id, shop_id, kind, file_name, mime, size_bytes, storage_path, text_content, position)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
    [id, shopId, kind, cleanFileName(fileName, detected.ext), detected.mime, bytes.length, key, text, position],
  );
  return r.rows[0];
}

export async function deleteFile(shopId: string, fileId: string): Promise<void> {
  const db = await getDb();
  const r = await db.query<{ storage_path: string }>(
    "delete from shop_files where id = $1 and shop_id = $2 returning storage_path",
    [fileId, shopId],
  );
  if (!r.rows[0]) throw new HttpError(404, "File not found");
  await getStore().remove(r.rows[0].storage_path).catch(() => undefined);
}
