import type { NextRequest } from "next/server";
import { assertSameOrigin, errorResponse, HttpError, json, requireShopApi } from "@/lib/http";
import { getAdminSession, getShopSession } from "@/lib/auth";
import { deleteFile } from "@/lib/files";
import { getDb } from "@/lib/db";
import { getStore } from "@/lib/storage";
import { uuidSchema } from "@/lib/validate";
import type { ShopFile } from "@/lib/repo";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

// View a file: the shop that owns it, or the admin.
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const id = uuidSchema.parse((await ctx.params).id);
    const shop = await getShopSession();
    const admin = shop ? null : await getAdminSession();
    if (!shop && !admin) throw new HttpError(401, "Please log in again.");
    const db = await getDb();
    const r = shop
      ? await db.query<ShopFile>("select * from shop_files where id = $1 and shop_id = $2", [id, shop.id])
      : await db.query<ShopFile>("select * from shop_files where id = $1", [id]);
    const file = r.rows[0];
    if (!file) throw new HttpError(404, "File not found");
    const bytes = await getStore().get(file.storage_path);
    const inline = file.mime.startsWith("image/") || file.mime === "application/pdf";
    const safeName = file.file_name.replace(/[^\w .()-]/g, "_");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": file.mime,
        "Content-Length": String(bytes.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${safeName}"`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    assertSameOrigin(req);
    const shop = await requireShopApi(req);
    const id = uuidSchema.parse((await ctx.params).id);
    await deleteFile(shop.id, id);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
