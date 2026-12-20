import Link from "next/link";
import { AdminNav } from "@/components/admin/AdminNav";
import { requireAdminPage } from "@/lib/auth";
import { listShops } from "@/lib/repo";
import { eventCounts, leadCounts } from "@/lib/stats";
import { riskyCategory } from "@/lib/risk";

export const dynamic = "force-dynamic";

// Red flags first: the signals that come before a ban, per shop.
export default async function AdminHealthPage() {
  await requireAdminPage();
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
  const [shops, events, leads] = await Promise.all([listShops(), eventCounts(since), leadCounts()]);

  const rows = shops.map((s) => {
    const e = events.get(s.id) ?? {};
    const sent = e.template_sent ?? 0;
    const optOuts = e.opt_out ?? 0;
    const notNow = e.not_now ?? 0;
    const created = e.lead_created ?? 0;
    const lastApp = s.last_app_activity_at ?? s.connected_at;
    const idleDays = lastApp ? Math.floor((now.getTime() - new Date(lastApp).getTime()) / 86_400_000) : null;
    const tq = Object.entries(s.template_quality);
    const badTemplates = tq.filter(([, v]) => /RED|PAUSED|DISABLED|REJECTED|FLAGGED/i.test(v));
    const yellowTemplates = tq.filter(([, v]) => /YELLOW/i.test(v));
    const paused = s.followups_paused_until && new Date(s.followups_paused_until) > now;
    const risky = riskyCategory(s.category);
    const flags: { level: "red" | "amber"; text: string }[] = [];
    if (s.quality_rating === "RED") flags.push({ level: "red", text: "Number quality RED" });
    else if (s.quality_rating === "YELLOW") flags.push({ level: "amber", text: "Number quality YELLOW" });
    for (const [n, v] of badTemplates) flags.push({ level: "red", text: `Template ${n}: ${v}` });
    for (const [n] of yellowTemplates) flags.push({ level: "amber", text: `Template ${n}: YELLOW` });
    if (s.connected_at && idleDays !== null && idleDays >= 10) flags.push({ level: idleDays >= 12 ? "red" : "amber", text: `WhatsApp app not used for ${idleDays} days` });
    if (created >= 5 && optOuts / created > 0.1) flags.push({ level: "red", text: `High STOP rate: ${optOuts} of ${created} leads` });
    if (sent >= 10 && (optOuts + notNow) / sent > 0.2) flags.push({ level: "amber", text: `Many "not now" after follow-ups` });
    if (risky.length) flags.push({ level: "red", text: `Sells high-risk goods (${risky.join(", ")})` });
    if (paused) flags.push({ level: "amber", text: `Follow-ups paused: ${s.followups_paused_reason ?? ""}` });
    return { s, sent, optOuts, notNow, created, idleDays, flags, open: leads.get(s.id)?.open ?? 0, hot: leads.get(s.id)?.hot ?? 0 };
  });
  rows.sort((a, b) => b.flags.filter((f) => f.level === "red").length - a.flags.filter((f) => f.level === "red").length || b.flags.length - a.flags.length);
  const withRed = rows.filter((r) => r.flags.some((f) => f.level === "red")).length;

  return (
    <main className="page">
      <AdminNav active="health" />
      <div className={`notice ${withRed ? "error" : "ok"}`}>
        {withRed ? `${withRed} shop${withRed === 1 ? " has" : "s have"} a red flag. Check them first.` : "No red flags right now."}
      </div>
      <div className="card">
        <h2>Shop health, last 30 days</h2>
        <p className="small muted">These are the signals that come before WhatsApp or Instagram restricts a number. No chats are shown.</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Shop</th>
                <th>Red flags</th>
                <th>Number</th>
                <th className="num">Leads</th>
                <th className="num">Hot</th>
                <th className="num">Follow-ups sent</th>
                <th className="num">STOP</th>
                <th className="num">Not now</th>
                <th>App used</th>
                <th>Instagram</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ s, flags, sent, optOuts, notNow, created, idleDays, hot }) => (
                <tr key={s.id}>
                  <td><Link href={`/admin/shops/${s.id}`}><b>{s.name}</b></Link><div className="small muted">{s.category || "—"}</div></td>
                  <td style={{ whiteSpace: "normal", minWidth: 200 }}>
                    {flags.length === 0 ? <span className="badge on">None</span> : flags.map((f, i) => <div key={i}><span className={`badge ${f.level === "red" ? "off" : "warn"}`}>{f.text}</span></div>)}
                  </td>
                  <td>{s.connected_at ? <span className={`badge ${s.quality_rating === "RED" ? "off" : s.quality_rating === "YELLOW" ? "warn" : "on"}`}>{s.quality_rating ?? "Connected"}</span> : <span className="badge">Not connected</span>}<div className="small muted">{s.messaging_limit ?? ""}</div></td>
                  <td className="num">{created}</td>
                  <td className="num">{hot}</td>
                  <td className="num">{sent}</td>
                  <td className="num">{optOuts}</td>
                  <td className="num">{notNow}</td>
                  <td>{s.connected_at ? (idleDays === null ? "—" : idleDays === 0 ? "Today" : `${idleDays} days ago`) : "—"}</td>
                  <td>{s.ig_user_id ? <span className="badge ig">{s.ig_username ? `@${s.ig_username}` : "Connected"}</span> : <span className="badge">No</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h2>What keeps numbers safe</h2>
        <ul className="small" style={{ paddingLeft: 18, marginBottom: 0 }}>
          <li>Only Meta&apos;s official WhatsApp Cloud API and Instagram API. No WhatsApp Web scripts, modded apps or password logins.</li>
          <li>Leads come only from people who wrote first. There is no import-and-send button.</li>
          <li>At most 3 follow-ups per lead, filed as Marketing templates, 10 AM to 7 PM, one a day, with a Not now button.</li>
          <li>STOP, &quot;not now&quot; and blocks stop every channel at once.</li>
          <li>The bot answers only about the shop, always offers a person, and says it&apos;s the shop&apos;s AI assistant when asked.</li>
          <li>Instagram: the bot replies only inside 24 hours; after that the shopkeeper replies by hand.</li>
          <li>Shopkeepers must open the WhatsApp Business app at least every 13 days; they get a reminder on day 10.</li>
          <li>Follow-ups pause on their own when Meta marks a template or the number low quality.</li>
        </ul>
      </div>
    </main>
  );
}
