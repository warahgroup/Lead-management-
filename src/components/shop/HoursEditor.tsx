"use client";

import type { Hours } from "../types";

const DAYS: { id: keyof Hours; label: string }[] = [
  { id: "mon", label: "Mon" },
  { id: "tue", label: "Tue" },
  { id: "wed", label: "Wed" },
  { id: "thu", label: "Thu" },
  { id: "fri", label: "Fri" },
  { id: "sat", label: "Sat" },
  { id: "sun", label: "Sun" },
];

export function HoursEditor({ hours, onChange }: { hours: Hours; onChange: (h: Hours) => void }) {
  const set = (d: keyof Hours, patch: Partial<Hours[keyof Hours]>) => onChange({ ...hours, [d]: { ...hours[d], ...patch } });
  const copyMonday = () => {
    const m = hours.mon;
    const next = { ...hours };
    for (const d of DAYS) next[d.id] = { ...m };
    onChange(next);
  };

  return (
    <div>
      <div className="hours-list">
        {DAYS.map((d) => {
          const h = hours[d.id];
          return (
            <div key={d.id} className="hours-row">
              <div className="hours-day">
                <span>{d.label}</span>
                <label className="toggle" style={{ margin: 0, fontWeight: 400 }}>
                  <input type="checkbox" checked={!h.closed} onChange={(e) => set(d.id, { closed: !e.target.checked })} />
                  {h.closed ? "Closed" : "Open"}
                </label>
              </div>
              <div className="hours-times">
                {h.closed ? (
                  <span className="muted small">Closed all day</span>
                ) : (
                  <>
                    <input type="time" value={h.open} onChange={(e) => set(d.id, { open: e.target.value })} aria-label={`${d.label} opens`} />
                    <span className="muted">to</span>
                    <input type="time" value={h.close} onChange={(e) => set(d.id, { close: e.target.value })} aria-label={`${d.label} closes`} />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn secondary small" onClick={copyMonday}>Use Monday&apos;s hours for every day</button>
      </div>
      <p className="small muted" style={{ marginTop: 8, marginBottom: 0 }}>Same open and close time means open all day. A closing time before the opening time runs past midnight.</p>
    </div>
  );
}
