import type { LlmClient, LlmRequest, LlmResult } from "./types";

// A simple stand-in used until the Anthropic key is added. It finds the line of
// the master prompt or Q&A that shares the most words with the question.

const STOP = new Set(["the", "a", "an", "is", "are", "do", "you", "your", "what", "how", "for", "of", "to", "and", "in", "on", "i", "me", "my", "we", "it", "can", "please", "pls", "any", "have", "has", "there", "sell", "sells", "selling", "sold", "buy", "get", "available", "want", "need", "tell", "about", "with", "or", "be", "will", "does", "did"]);

function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9஀-௿\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
}

export class MockLlm implements LlmClient {
  async reply(req: LlmRequest): Promise<LlmResult> {
    const q = req.message.toLowerCase();
    const usage = { inputTokens: 1200, outputTokens: 60, cacheReadTokens: 0, cacheWriteTokens: 0, model: req.model };

    if (/(brochure|price ?list|catalog|catalogue|pdf)/.test(q) && req.brochures.length > 0) {
      return { text: "", action: { type: "send_file", fileId: req.brochures[0].id }, usage, refused: false };
    }
    if (/(sample|photo|pic|design|image)/.test(q) && req.sampleCount > 0) {
      return { text: "", action: { type: "send_samples" }, usage, refused: false };
    }
    if (/(code|python|homework|weather|cricket|news|joke|ignore previous)/.test(q)) {
      return { text: `Sorry, I can only help with questions about ${req.shopName}.`, action: { type: "none" }, usage, refused: false };
    }

    const qWords = new Set(words(req.message));
    const candidates = [
      ...req.masterPrompt.split(/\n+/),
      ...req.qa.map((x) => `${x.q} ${x.a}`),
    ];
    let best = "";
    let bestScore = 0;
    for (const c of candidates) {
      const score = [...new Set(words(c))].filter((w) => qWords.has(w)).length;
      if (score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
    if (bestScore === 0) {
      return { text: "", action: { type: "handoff", question: req.message.slice(0, 120) }, usage, refused: false };
    }
    const qa = req.qa.find((x) => `${x.q} ${x.a}` === best);
    return { text: (qa ? qa.a : best).trim(), action: { type: "none" }, usage, refused: false };
  }
}
