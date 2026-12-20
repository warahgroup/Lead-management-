"use client";

import Link from "next/link";
import { logout } from "../api";

export function AdminNav({ active }: { active: "shops" | "health" | "statements" | "settings" }) {
  const items = [
    { id: "shops", href: "/admin", label: "Shops" },
    { id: "health", href: "/admin/health", label: "Health" },
    { id: "statements", href: "/admin/statements", label: "Statements" },
    { id: "settings", href: "/admin/settings", label: "Settings" },
  ] as const;
  return (
    <>
      <div className="top">
        <div className="brand"><span className="dot" /> Admin</div>
        <button className="btn secondary small" onClick={() => logout("/admin/login")}>Log out</button>
      </div>
      <nav className="tabs">
        {items.map((i) => (
          <Link key={i.id} href={i.href} className={`tab ${active === i.id ? "active" : ""}`} style={{ textDecoration: "none" }}>
            {i.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
