"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type PestanaTienda = { href: string; label: string; aviso?: number };

/** Pestañas de la tienda en el panel, con el número de cosas pendientes en cada una. */
export function TiendaTabs({ pestanas }: { pestanas: PestanaTienda[] }) {
  const ruta = usePathname();
  return (
    <nav className="mb-8 flex gap-1 overflow-x-auto rounded-2xl bg-white p-1.5 shadow-card" aria-label="Secciones de la tienda">
      {pestanas.map((p) => {
        const activa = p.href === "/admin/tienda" ? ruta === p.href : ruta.startsWith(p.href);
        return (
          <Link
            key={p.href}
            href={p.href}
            aria-current={activa ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 font-display text-sm font-bold uppercase tracking-wide transition",
              activa ? "bg-brand-600 text-white" : "text-ink-700 hover:bg-ink-100",
            )}
          >
            {p.label}
            {Boolean(p.aviso) && (
              <span className={cn("min-w-5 rounded-full px-1.5 text-center text-xs", activa ? "bg-white text-brand-700" : "bg-brand-600 text-white")}>{p.aviso}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
