import type { NextRequest } from "next/server";
import { errorResponse, HttpError, json, rateLimit, requireShopApi } from "@/lib/http";
import { saveUpload } from "@/lib/files";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    rateLimit(`upload:${shop.id}`, 60, 60 * 60 * 1000);
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > 11 * 1024 * 1024) throw new HttpError(413, "That file is too big. Files must be under 10 MB, photos under 5 MB.");
    const form = await req.formData();
    const kind = form.get("kind");
    const file = form.get("file");
    if (kind !== "brochure" && kind !== "sample") throw new HttpError(400, "Invalid upload");
    if (!(file instanceof File)) throw new HttpError(400, "Choose a file to upload.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const saved = await saveUpload(shop.id, kind, file.name || "file", bytes);
    return json({ ok: true, file: { id: saved.id, name: saved.file_name, kind: saved.kind, size: saved.size_bytes, hasText: Boolean(saved.text_content) } });
  } catch (err) {
    return errorResponse(err);
  }
}
