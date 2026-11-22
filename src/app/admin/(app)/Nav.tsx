"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Icon } from "@/components/admin/ui";

const GROUPS = [
  {
    label: "Finanzen",
    items: [
      { href: "/admin", label: "Übersicht", icon: "overview" },
      { href: "/admin/events", label: "Events", icon: "calendar" },
      { href: "/admin/konto", label: "Konto", icon: "bank" },
      { href: "/admin/belege", label: "Rechnungen & Belege", icon: "receipt" },
    ],
  },
  {
    label: "Content",
    items: [{ href: "/admin/uploads", label: "Gäste-Uploads", icon: "upload" }],
  },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="adm-nav" aria-label="Admin">
      {GROUPS.map((g) => (
        <div key={g.label} className="adm-nav-group">
          <div className="adm-nav-label">{g.label}</div>
          {g.items.map((i) => {
            const active = i.href === "/admin" ? path === "/admin" : path.startsWith(i.href);
            return (
              <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined}>
                <Icon name={i.icon} />
                {i.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function RefreshButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={pending ? "adm-btn spin" : "adm-btn"} disabled={pending}>
      <Icon name="refresh" />
      {pending ? "Gleicht ab …" : "Aktualisieren"}
    </button>
  );
}
