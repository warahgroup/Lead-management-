"use client";

import { useEffect, useState } from "react";
import { logout } from "../api";
import type { FileInfo, FollowUpView, InstagramView, LeadSettingsView, LeadView, MetaSetup, ShopView, UsageRow } from "../types";
import { Overview, type Tab } from "./Overview";
import { BotSetup } from "./BotSetup";
import { FilesTab } from "./FilesTab";
import { TestChat } from "./TestChat";
import { LeadsTab } from "./LeadsTab";
import { FollowUpsTab } from "./FollowUpsTab";
import { LeadSetup } from "./LeadSetup";

export function ShopDashboard(props: {
  shop: ShopView;
  files: FileInfo[];
  usage: UsageRow[];
  totals: { today: number; month: number; customers: number; handoffsMonth: number };
  demo: boolean;
  meta: MetaSetup;
  leads: LeadView[];
  followUps: FollowUpView[];
  bookedDates: { day: string; note: string }[];
  leadSettings: LeadSettingsView;
  instagram: InstagramView;
  followUpsPaused: { until: string; reason: string } | null;
  liveAi: boolean;
}) {
  // Kept here so every tab sees what was just saved, without a reload.
  const [shop, setShop] = useState(props.shop);
  const [files, setFiles] = useState(props.files);
  const [leads, setLeads] = useState(props.leads);
  const [followUps, setFollowUps] = useState(props.followUps);
  const [leadSettings, setLeadSettings] = useState(props.leadSettings);
  const [booked, setBooked] = useState(props.bookedDates);
  const [tab, setTab] = useState<Tab>(shop.masterPrompt.trim() ? (props.leads.length ? "leads" : "home") : "bot");
  const [openLead, setOpenLead] = useState<string | null>(null);

  // Instagram sends the shopkeeper back with ?ig=...; show the result on Home.
  const [igNotice, setIgNotice] = useState<string | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const ig = p.get("ig");
    if (!ig) return;
    const text: Record<string, string> = {
      connected: "Instagram is connected. The bot now answers your Instagram messages too.",
      cancelled: "Instagram wasn't connected: the login was cancelled.",
      expired: "That Instagram login expired. Please press Connect Instagram again.",
      taken: "This Instagram account is already connected to another shop.",
      failed: "Instagram couldn't be connected. Please try again in a few minutes.",
      "not-set-up": "Instagram connect isn't set up yet. Please ask the admin.",
      "not-approved": "Your shop is waiting for approval. Connect Instagram after that.",
    };
    setIgNotice(text[ig] ?? null);
    setTab("home");
    window.history.replaceState(null, "", "/shop");
  }, []);

  const hot = leads.filter((l) => l.temperature === "hot" && (l.stage === "new" || l.stage === "qualified" || l.stage === "quoted")).length;
  const [now] = useState(() => Date.now());
  const tasksDue = followUps.filter((f) => f.kind === "task" && f.status === "planned" && new Date(f.dueAt).getTime() <= now).length;

  const tabs: { id: Tab; label: string }[] = [
    { id: "home", label: "Home" },
    { id: "leads", label: hot ? `Leads · ${hot} hot` : "Leads" },
    { id: "followups", label: tasksDue ? `Follow-ups · ${tasksDue}` : "Follow-ups" },
    { id: "bot", label: "Bot answers" },
    { id: "leadsetup", label: "Lead setup" },
    { id: "files", label: "Brochures & photos" },
    { id: "try", label: "Try the bot" },
  ];

  function goToLead(id: string) {
    setOpenLead(id);
    setTab("leads");
  }

  return (
    <main className="page">
      <div className="top">
        <div>
          <div className="brand"><span className="dot" /> {shop.name}</div>
          <div className="small muted">
            {shop.connected ? (shop.displayPhone ? `WhatsApp ${shop.displayPhone}` : "WhatsApp connected") : "WhatsApp not connected yet"}
            {props.instagram.connected ? ` · Instagram${props.instagram.username ? ` @${props.instagram.username}` : ""}` : ""}
          </div>
        </div>
        <div className="row">
          <a className="btn secondary small" href="/shop/password">Password</a>
          <button className="btn secondary small" onClick={() => logout("/login")}>Log out</button>
        </div>
      </div>

      {props.demo && (
        <div className="notice warn">
          Demo: messages are simulated, nothing reaches real customers, and the sample data resets from time to time.
        </div>
      )}

      {!shop.approved && (
        <div className="notice warn">
          Your shop is waiting for approval. You can set up your bot answers, brochures and photos now, and connect WhatsApp and Instagram once it&apos;s approved.
        </div>
      )}

      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`tab ${tab === t.id ? "active" : ""}`}
            onClick={() => {
              setTab(t.id);
              if (t.id !== "leads") setOpenLead(null);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "home" && (
        <Overview {...props} shop={shop} files={files} leads={leads} followUps={followUps} igNotice={igNotice} goTo={setTab} openLead={goToLead} />
      )}
      {tab === "leads" && (
        <LeadsTab leads={leads} setLeads={setLeads} openId={openLead} setOpenId={setOpenLead} settings={leadSettings} setFollowUps={setFollowUps} />
      )}
      {tab === "followups" && (
        <FollowUpsTab followUps={followUps} setFollowUps={setFollowUps} paused={props.followUpsPaused} settings={leadSettings} openLead={goToLead} />
      )}
      {tab === "bot" && <BotSetup shop={shop} onSaved={(change) => setShop((cur) => ({ ...cur, ...change }))} />}
      {tab === "leadsetup" && <LeadSetup settings={leadSettings} onSaved={setLeadSettings} booked={booked} setBooked={setBooked} demo={props.demo} />}
      {tab === "files" && <FilesTab files={files} setFiles={setFiles} />}
      {tab === "try" && <TestChat shopName={shop.name} leadsOn={leadSettings.enabled} liveAi={props.liveAi} />}
    </main>
  );
}
