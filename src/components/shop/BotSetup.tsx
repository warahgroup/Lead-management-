"use client";

import { useState } from "react";
import { api } from "../api";
import type { Hours, ShopView } from "../types";
import { HoursEditor } from "./HoursEditor";

const PLACEHOLDER = `Example:
Shop: Sri Murugan Flower Decorations, Thanjavur.
We do wedding stage, reception backdrop and car decoration with fresh flowers.
Prices: car decoration from Rs 2,500. Wedding stage from Rs 25,000.
Booking: 30% advance to confirm the date.
Area: Thanjavur, Kumbakonam, Trichy.`;

function SaveBar({ saving, saved, error, onSave, dirty }: { saving: boolean; saved: boolean; error: string; onSave: () => void; dirty: boolean }) {
  return (
    <div className="row" style={{ marginTop: 14 }}>
      <button className="btn" onClick={onSave} disabled={saving || !dirty}>{saving ? "Saving…" : "Save"}</button>
      {saved && !dirty && <span className="small" style={{ color: "var(--green-dark)" }}>Saved</span>}
      {error && <span className="small" style={{ color: "var(--red)" }}>{error}</span>}
    </div>
  );
}

function useSaver() {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  async function run(fn: () => Promise<unknown>, onDone: () => void) {
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      await fn();
      setSaved(true);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return { saving, saved, error, run };
}

export function BotSetup({ shop, onSaved }: { shop: ShopView; onSaved: (change: Partial<ShopView>) => void }) {
  // Master prompt
  const [prompt, setPrompt] = useState(shop.masterPrompt);
  const [savedPrompt, setSavedPrompt] = useState(shop.masterPrompt);
  const p = useSaver();

  // Q&A
  const [qa, setQa] = useState(shop.qa);
  const [savedQa, setSavedQa] = useState(JSON.stringify(shop.qa));
  const q = useSaver();

  // Owner number
  const [owner, setOwner] = useState(shop.ownerPhone ?? "");
  const [savedOwner, setSavedOwner] = useState(shop.ownerPhone ?? "");
  const o = useSaver();

  // Hours
  const [hours, setHours] = useState<Hours>(shop.hours);
  const [savedHours, setSavedHours] = useState(JSON.stringify(shop.hours));
  const h = useSaver();

  const cleanQa = qa.map((x) => ({ q: x.q.trim(), a: x.a.trim() })).filter((x) => x.q || x.a);
  const qaIncomplete = cleanQa.some((x) => !x.q || !x.a);

  return (
    <div>
      <div className="card">
        <h2>Your shop&apos;s information</h2>
        <p className="muted small">
          The bot answers <b>only</b> from what you write here. Add what you sell, prices, timings, area, booking rules and anything customers often ask.
          If a question isn&apos;t covered, the bot tells the customer the shop will reply soon and alerts you.
        </p>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={PLACEHOLDER} maxLength={20000} aria-label="Shop information" />
        <div className="small muted" style={{ textAlign: "right" }}>{prompt.length.toLocaleString("en-IN")} / 20,000</div>
        <SaveBar {...p} dirty={prompt !== savedPrompt}
          onSave={() => p.run(() => api("/api/shop/settings", "PUT", { masterPrompt: prompt }), () => { setSavedPrompt(prompt); onSaved({ masterPrompt: prompt }); })} />
      </div>

      <div className="card">
        <h2>Common questions</h2>
        <p className="muted small">Add exact answers for questions customers ask a lot. The bot uses these first.</p>
        {qa.map((item, i) => (
          <div className="qa-item" key={i}>
            <label style={{ marginTop: 0 }} htmlFor={`q${i}`}>Question</label>
            <input id={`q${i}`} type="text" maxLength={300} value={item.q}
              onChange={(e) => setQa(qa.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
            <label htmlFor={`a${i}`}>Answer</label>
            <input id={`a${i}`} type="text" maxLength={1000} value={item.a}
              onChange={(e) => setQa(qa.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
            <div className="row end" style={{ marginTop: 8 }}>
              <button className="btn danger small" onClick={() => setQa(qa.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </div>
        ))}
        {qa.length < 60 && (
          <button className="btn secondary" onClick={() => setQa([...qa, { q: "", a: "" }])}>+ Add a question</button>
        )}
        {qaIncomplete && <p className="small" style={{ color: "var(--amber)", marginTop: 10, marginBottom: 0 }}>Fill in both the question and the answer.</p>}
        <SaveBar {...q} dirty={JSON.stringify(qa) !== savedQa && !qaIncomplete}
          onSave={() => q.run(() => api("/api/shop/settings", "PUT", { qa: cleanQa }), () => { setQa(cleanQa); setSavedQa(JSON.stringify(cleanQa)); onSaved({ qa: cleanQa }); })} />
      </div>

      <div className="card">
        <h2>Your WhatsApp number for alerts</h2>
        <p className="muted small">When the bot can&apos;t answer, we message you here. You also get a short summary each evening.</p>
        <input type="tel" inputMode="tel" placeholder="98765 43210" value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={20} aria-label="Your WhatsApp number" />
        <SaveBar {...o} dirty={owner !== savedOwner}
          onSave={() => o.run(() => api("/api/shop/settings", "PUT", { ownerPhone: owner }), () => { setSavedOwner(owner); onSaved({ ownerPhone: owner }); })} />
      </div>

      <div className="card">
        <h2>Business hours</h2>
        <p className="muted small">Outside these hours the bot tells customers you&apos;re closed and will reply when you open. India time.</p>
        <HoursEditor hours={hours} onChange={setHours} />
        <SaveBar {...h} dirty={JSON.stringify(hours) !== savedHours}
          onSave={() => h.run(() => api("/api/shop/hours", "PUT", { hours }), () => { setSavedHours(JSON.stringify(hours)); onSaved({ hours }); })} />
      </div>
    </div>
  );
}
