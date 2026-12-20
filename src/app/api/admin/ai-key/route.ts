import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, json, rateLimit, readJson, requireAdminApi } from "@/lib/http";
import { aiKeyInfo, saveAiKey } from "@/lib/llm";
import { checkAnthropicKey } from "@/lib/llm/anthropic";
import { getSettings } from "@/lib/repo";
import { config } from "@/lib/config";

export const runtime = "nodejs";

// Raghul pastes the Anthropic key here once; it is checked, then stored
// encrypted. The ANTHROPIC_API_KEY environment variable, when set, wins.
export async function PUT(req: NextRequest) {
  try {
    const admin = await requireAdminApi(req);
    rateLimit(`ai-key:${admin.sub}`, 10, 10 * 60 * 1000);
    const body = await readJson(req, z.object({ key: z.string().trim().min(20, "Paste the whole key.").max(300).regex(/^sk-ant-[A-Za-z0-9_-]+$/, "Anthropic keys start with sk-ant-.") }));
    if (config.anthropicApiKey) throw new HttpError(409, "The key is set in the hosting settings (ANTHROPIC_API_KEY). Change it there.");
    if (config.publicDemo) throw new HttpError(403, "This is the public demo: anyone with the demo login could use your key. Add the key after the real database is connected.");
    const problem = await checkAnthropicKey(body.key, (await getSettings()).model);
    if (problem) throw new HttpError(400, problem);
    await saveAiKey(body.key);
    return json({ ok: true, ...(await aiKeyInfo()) });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Checks the key that is in use now. */
export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdminApi(req);
    rateLimit(`ai-key:${admin.sub}`, 10, 10 * 60 * 1000);
    const { activeAiKey } = await import("@/lib/llm");
    const key = await activeAiKey();
    if (!key) throw new HttpError(400, "No AI key yet. The bot uses simulated answers.");
    const problem = await checkAnthropicKey(key, (await getSettings()).model);
    if (problem) throw new HttpError(400, problem);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireAdminApi(req);
    await saveAiKey(null);
    return json({ ok: true, ...(await aiKeyInfo()) });
  } catch (err) {
    return errorResponse(err);
  }
}
