"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "../api";

type Msg =
  | { from: "me" | "bot" | "sys"; type: "text"; text: string }
  | { from: "bot"; type: "image"; fileId: string }
  | { from: "bot"; type: "file"; fileId: string; name: string };

interface Memory {
  turns: { role: "customer" | "bot"; text: string }[];
  sampleCursor: number;
  awaitingMoreSamples: boolean;
}

type ApiMsg = { type: "text"; text: string } | { type: "image"; fileId: string } | { type: "file"; fileId: string; name: string };

interface Card {
  score: number;
  temperature: string;
  reasons: { points: number; text: string }[];
  summary: string;
}

export function TestChat({ shopName, leadsOn, liveAi }: { shopName: string; leadsOn: boolean; liveAi: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([
    { from: "sys", type: "text", text: `Type like a customer of ${shopName}. Nothing is sent on WhatsApp.` },
  ]);
  const [memory, setMemory] = useState<Memory | undefined>();
  const [lead, setLead] = useState<unknown>(undefined);
  const [card, setCard] = useState<Card | undefined>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setText("");
    setMsgs((m) => [...m, { from: "me", type: "text", text: message }]);
    setBusy(true);
    try {
      const r = await api<{ messages: ApiMsg[]; memory?: Memory; handoff?: boolean; lead?: unknown; card?: Card }>("/api/shop/test-chat", "POST", { message, memory, lead });
      setMemory(r.memory);
      if (r.lead) setLead(r.lead);
      if (r.card) setCard(r.card);
      const replies: Msg[] = r.messages.map((m) => ({ ...m, from: "bot" }) as Msg);
      if (r.handoff) replies.push({ from: "sys", type: "text", text: "On WhatsApp you'd get an alert for this question." });
      setMsgs((m) => [...m, ...replies]);
    } catch (err) {
      setMsgs((m) => [...m, { from: "sys", type: "text", text: (err as Error).message }]);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setMemory(undefined);
    setLead(undefined);
    setCard(undefined);
    setMsgs([{ from: "sys", type: "text", text: "New chat started." }]);
  }

  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Try the bot</h2>
        <span className="spacer" />
        <button className="btn secondary small" onClick={reset}>New chat</button>
      </div>
      <div className="chat" ref={box} aria-live="polite">
        {msgs.map((m, i) => {
          if (m.type === "image")
            return (
              <div key={i} className="bubble bot">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/shop/files/${m.fileId}`} alt="Sample photo" />
              </div>
            );
          if (m.type === "file")
            return (
              <div key={i} className="bubble bot">
                📄 <a href={`/api/shop/files/${m.fileId}`} target="_blank" rel="noopener noreferrer">{m.name}</a>
              </div>
            );
          return <div key={i} className={`bubble ${m.from}`}>{m.text}</div>;
        })}
        {busy && <div className="bubble bot muted">typing…</div>}
      </div>
      <form className="chat-input" onSubmit={send}>
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask something a customer would ask" maxLength={2000} aria-label="Message" />
        <button className="btn" disabled={busy || !text.trim()}>Send</button>
      </form>
      <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
        Try English, Tamil or Tanglish. The bot replies the same way.{liveAi ? "" : " The AI key isn't added yet, so answers are simulated from your shop information."}
      </p>
      {leadsOn && card && (
        <div className="lead-preview" aria-live="polite">
          <div className="row" style={{ gap: 8 }}>
            <b>Lead card preview</b>
            <span className={`badge ${card.temperature}`}>{card.temperature[0].toUpperCase() + card.temperature.slice(1)}</span>
            <span className="small muted">Score {card.score}</span>
          </div>
          {card.summary && <div className="summary small" style={{ marginTop: 8 }}>{card.summary}</div>}
          {card.reasons.length > 0 && (
            <ul className="reasons small" style={{ marginTop: 6 }}>
              {card.reasons.map((r, i) => (
                <li key={i}><span className={`pts ${r.points >= 0 ? "plus" : "minus"}`}>{r.points > 0 ? `+${r.points}` : r.points}</span><span>{r.text}</span></li>
              ))}
            </ul>
          )}
          <p className="small muted" style={{ marginBottom: 0, marginTop: 6 }}>Nothing is saved from this test chat.</p>
        </div>
      )}
    </div>
  );
}
