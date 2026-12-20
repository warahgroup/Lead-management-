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

export function TestChat({ shopName }: { shopName: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([
    { from: "sys", type: "text", text: `Type like a customer of ${shopName}. Nothing is sent on WhatsApp.` },
  ]);
  const [memory, setMemory] = useState<Memory | undefined>();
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
      const r = await api<{ messages: ApiMsg[]; memory?: Memory; handoff?: boolean }>("/api/shop/test-chat", "POST", { message, memory });
      setMemory(r.memory);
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
      <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>Try English, Tamil or Tanglish. The bot replies the same way.</p>
    </div>
  );
}
