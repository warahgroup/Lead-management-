"use client";

import { useState } from "react";
import { logout } from "../api";
import type { FileInfo, MetaSetup, ShopView, UsageRow } from "../types";
import { Overview, type Tab } from "./Overview";
import { BotSetup } from "./BotSetup";
import { FilesTab } from "./FilesTab";
import { TestChat } from "./TestChat";

export function ShopDashboard(props: {
  shop: ShopView;
  files: FileInfo[];
  usage: UsageRow[];
  totals: { today: number; month: number; customers: number; handoffsMonth: number };
  demo: boolean;
  meta: MetaSetup;
}) {
  // Kept here so every tab sees what was just saved, without a reload.
  const [shop, setShop] = useState(props.shop);
  const [files, setFiles] = useState(props.files);
  const [tab, setTab] = useState<Tab>(shop.masterPrompt.trim() ? "home" : "bot");

  const tabs: { id: Tab; label: string }[] = [
    { id: "home", label: "Home" },
    { id: "bot", label: "Bot answers" },
    { id: "files", label: "Brochures & photos" },
    { id: "try", label: "Try the bot" },
  ];

  return (
    <main className="page">
      <div className="top">
        <div>
          <div className="brand"><span className="dot" /> {shop.name}</div>
          <div className="small muted">
            {shop.connected ? (shop.displayPhone ? `WhatsApp ${shop.displayPhone}` : "WhatsApp connected") : "WhatsApp not connected yet"}
          </div>
        </div>
        <div className="row">
          <a className="btn secondary small" href="/shop/password">Password</a>
          <button className="btn secondary small" onClick={() => logout("/login")}>Log out</button>
        </div>
      </div>

      {!shop.approved && (
        <div className="notice warn">
          Your shop is waiting for approval. You can set up your bot answers, brochures and photos now, and connect WhatsApp once it&apos;s approved.
        </div>
      )}

      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "home" && <Overview {...props} shop={shop} files={files} goTo={setTab} />}
      {tab === "bot" && <BotSetup shop={shop} onSaved={(change) => setShop((cur) => ({ ...cur, ...change }))} />}
      {tab === "files" && <FilesTab files={files} setFiles={setFiles} />}
      {tab === "try" && <TestChat shopName={shop.name} />}
    </main>
  );
}
