"use client";

import { usePathname } from "next/navigation";
import ClientNav from "./ClientNav";

type NavItem = { href: string; label: string };

export default function AppNav({
  app,
  club,
  shows,
}: {
  app: "club" | "shows" | "public" | "any";
  club: NavItem[];
  shows: NavItem[];
}) {
  const pathname = usePathname();
  const side = app === "club" ? "club" : app === "shows" ? "shows" : pathname.startsWith("/club") ? "club" : "shows";
  const items = side === "club" ? club : shows;
  return items.length ? <ClientNav items={items} /> : null;
}
