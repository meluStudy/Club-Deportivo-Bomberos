import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTienda } from "@/lib/auth";
import { AdminHeader, Table, th, td, smallBtn, smallInput } from "@/components/admin/ui";
import { Alert } from "@/components/ui/form";
import { Estado } from "@/components/shop/estado";
import { deshacerEntregaAction, entregarAction, guardarContactoTiendaAction, regalarPrendaAction } from "@/actions/tienda";
import { ESTADO_PRENDA, ESTADO_REGALO } from "@/lib/estados-tienda";
import { cn, formatDate, formatDateTime, sortVariants } from "@/lib/utils";

const VISTAS = [
  { id: "pendiente", label: "Por entregar" },
  { id: "entregado", label: "Entregado" },
  { id: "por-llegar", label: "Por llegar" },
] as const;
type Vista = (typeof VISTAS)[number]["id"];

const talla = (v: { size: string | null; color: string | null } | null) => (v ? [v.color, v.size].filter(Boolean).join(" · ") || "Única" : "Sin talla");

export default async function Entregas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireTienda();
  const sp = await searchParams;
  // Compatibilidad con los enlaces antiguos (ropa, regalos, ropa-entregada…)
  const pedida = sp.vista === "ropa" || sp.vista === "regalos" ? "pendiente" : sp.vista?.includes("entregad") ? "entregado" : sp.vista;
  const vista: Vista = (VISTAS.find((v) => v.id === pedida)?.id ?? "pendiente") as Vista;
  const q = (sp.q ?? "").trim();

  const filtroPedido: Prisma.OrderItemWhereInput = q ? { order: { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } } : {};
  const filtroSocio: Prisma.GiftAssignmentWhereInput = q ? { user: { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } } : {};
  const estadoRopa: Prisma.OrderItemWhereInput["status"] = vista === "pendiente" ? "LISTA" : vista === "entregado" ? "ENTREGADA" : { in: ["SOLICITADA", "ACEPTADA", "PEDIDA"] };
  const estadoRegalo: Prisma.GiftAssignmentWhereInput["status"] = vista === "pendiente" ? "LISTO" : vista === "entregado" ? "ENTREGADO" : { in: ["SIN_TALLA", "PENDIENTE", "PEDIDO"] };

  const [ropa, regalos, yo] = await Promise.all([
    prisma.orderItem.findMany({
      where: { status: estadoRopa, order: { status: "PAID" }, ...filtroPedido },
      include: { order: true },
      orderBy: vista === "entregado" ? { deliveredAt: "desc" } : { order: { fullName: "asc" } },
      take: 300,
    }),
    prisma.giftAssignment.findMany({
      where: { status: estadoRegalo, ...filtroSocio },
      include: { user: true, variant: true, campaign: { include: { product: true } } },
      orderBy: vista === "entregado" ? { deliveredAt: "desc" } : { user: { name: "asc" } },
      take: 300,
    }),
    prisma.user.findUnique({ where: { id: staff.id }, select: { shopContactPhone: true, shopContactNote: true } }),
  ]);
  const conStock = await prisma.product.findMany({
    where: { variants: { some: { stock: { gt: 0 } } } },
    include: { variants: { where: { stock: { gt: 0 } } } },
    orderBy: { name: "asc" },
  });
  const entregadores = new Map(
    (await prisma.user.findMany({ where: { id: { in: [...ropa, ...regalos].map((x) => x.deliveredById).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );
  const enlace = (v: Vista) => `/admin/tienda/entregas?vista=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  const marcable = vista === "pendiente";

  return (
    <>
      <AdminHeader title="Entregas" description="Busca a la persona, marca lo que se lleva y entrégalo. Si lo recoge otra persona, apunta quién: el titular recibe un correo con la entrega." />
      {sp.entregado && <div className="mb-6"><Alert tone="success">Entrega anotada ({sp.entregado}). Cada titular recibe un correo de confirmación.</Alert></div>}
      {sp.contacto && <div className="mb-6"><Alert tone="success">Contacto guardado. Lo verán los socios que tengan algo por recoger.</Alert></div>}
      {sp.error && <div className="mb-6"><Alert tone="error">{sp.error}</Alert></div>}
      {sp.regalado && <div className="mb-6"><Alert tone="success">Regalo anotado: {sp.regalado} unidades descontadas del stock (queda en «Movimientos»).</Alert></div>}

      {staff.shopManager && (
        <form action={guardarContactoTiendaAction} className="mb-8 grid gap-3 rounded-2xl bg-white p-5 shadow-card sm:grid-cols-[1fr_2fr_auto] sm:items-end">
          <p className="text-sm font-semibold sm:col-span-3">Tu contacto para que los socios queden contigo</p>
          <input name="phone" defaultValue={yo?.shopContactPhone ?? ""} placeholder="Teléfono o WhatsApp" className={`${smallInput} h-11`} aria-label="Teléfono" />
          <input name="note" defaultValue={yo?.shopContactNote ?? ""} placeholder="Cuándo y dónde: p. ej. Parque 8, mañanas de lunes a jueves" className={`${smallInput} h-11`} aria-label="Cuándo y dónde" />
          <button className={`${smallBtn} h-11 px-5`}>Guardar</button>
        </form>
      )}

      <details className="mb-8 rounded-2xl bg-white shadow-card">
        <summary className="cursor-pointer px-5 py-4 font-display text-lg font-bold uppercase hover:text-brand-600">Regalar una prenda del stock</summary>
        <form action={regalarPrendaAction} className="grid gap-3 border-t border-ink-100 p-5 sm:grid-cols-[2fr_auto_2fr_2fr_auto] sm:items-end">
          <input type="hidden" name="desde" value="entregas" />
          <select name="variantId" required defaultValue="" className={`${smallInput} h-11`} aria-label="Prenda y talla">
            <option value="" disabled>Prenda y talla…</option>
            {conStock.map((p) => (
              <optgroup key={p.id} label={p.name}>
                {sortVariants(p.variants).map((v) => <option key={v.id} value={v.id}>{talla(v)} (quedan {v.stock})</option>)}
              </optgroup>
            ))}
          </select>
          <input type="number" name="cantidad" min={1} defaultValue={1} className={`${smallInput} h-11 w-20`} aria-label="Unidades" />
          <input name="destinatario" required placeholder="A quién" className={`${smallInput} h-11`} aria-label="A quién" />
          <input name="motivo" placeholder="Motivo (opcional)" className={`${smallInput} h-11`} aria-label="Motivo" />
          <button className={`${smallBtn} h-11 px-5`}>Regalar</button>
        </form>
      </details>

      <form className="mb-6 flex flex-wrap gap-2" action="/admin/tienda/entregas">
        <input type="hidden" name="vista" value={vista} />
        <input name="q" defaultValue={q} placeholder="Nombre o correo" className={`${smallInput} h-11 min-w-64 flex-1`} aria-label="Buscar por nombre o correo" />
        <button className={`${smallBtn} h-11 px-5`}>Buscar</button>
        {q && <Link href={`/admin/tienda/entregas?vista=${vista}`} className="self-center text-sm underline">Quitar búsqueda</Link>}
      </form>

      <div className="mb-6 flex flex-wrap gap-2">
        {VISTAS.map((v) => (
          <Link key={v.id} href={enlace(v.id)} className={cn("rounded-full px-4 py-2 text-sm font-semibold", vista === v.id ? "bg-ink-950 text-white" : "bg-white text-ink-700 shadow-card hover:bg-ink-100")}>
            {v.label}
          </Link>
        ))}
      </div>

      {marcable && <form id="entregar" action={entregarAction}><input type="hidden" name="vista" value={vista} /><input type="hidden" name="q" value={q} /></form>}

      <Table>
        <thead>
          <tr>
            {marcable && <th className={th}><span className="sr-only">Marcar</span></th>}
            <th className={th}>Persona</th>
            <th className={th}>Qué</th>
            <th className={th}>Estado</th>
            <th className={th}>{vista === "entregado" ? "Entrega" : vista === "pendiente" ? "Plazo / pedido" : "Pedido"}</th>
            {vista === "entregado" && <th className={th}></th>}
          </tr>
        </thead>
        <tbody>
          {ropa.length + regalos.length === 0 && <tr><td className={`${td} text-center text-ink-500`} colSpan={6}>Nada en esta lista{q ? " para esa búsqueda" : ""}.</td></tr>}
          {regalos.map((g) => (
            <tr key={g.id}>
              {marcable && <td className={td}><input type="checkbox" name="regalo" value={g.id} form="entregar" className="size-5 accent-brand-600" aria-label={`Entregar regalo de ${g.user.name}`} /></td>}
              <td className={td}><p className="font-semibold">{g.user.name}</p><p className="text-xs text-ink-500">{g.user.email}{g.user.phone ? ` · ${g.user.phone}` : ""}</p></td>
              <td className={td}><span className="font-semibold text-brand-700">Regalo</span> · {g.campaign.product.name} <span className="text-ink-500">· {talla(g.variant)}</span></td>
              <td className={td}><Estado texto={ESTADO_REGALO[g.status].panel} tono={ESTADO_REGALO[g.status].tono} /></td>
              <td className={td}>
                {vista === "entregado" && g.deliveredAt ? (
                  <>{formatDateTime(g.deliveredAt)}<span className="block text-xs text-ink-500">{entregadores.get(g.deliveredById ?? "") ?? ""}{g.pickedUpBy ? ` · recogió ${g.pickedUpBy}` : ""}</span></>
                ) : (
                  `antes del ${formatDate(g.deadline)}`
                )}
              </td>
              {vista === "entregado" && (
                <td className={td}>
                  <form action={deshacerEntregaAction}>
                    <input type="hidden" name="id" value={g.id} /><input type="hidden" name="tipo" value="regalo" /><input type="hidden" name="vista" value={vista} /><input type="hidden" name="q" value={q} />
                    <button className="text-xs text-ink-500 underline">Deshacer</button>
                  </form>
                </td>
              )}
            </tr>
          ))}
          {ropa.map((i) => (
            <tr key={i.id}>
              {marcable && <td className={td}><input type="checkbox" name="prenda" value={i.id} form="entregar" className="size-5 accent-brand-600" aria-label={`Entregar ${i.productName} de ${i.order.fullName}`} /></td>}
              <td className={td}><p className="font-semibold">{i.order.fullName}</p><p className="text-xs text-ink-500">{i.order.email}{i.order.phone ? ` · ${i.order.phone}` : ""}</p></td>
              <td className={td}>{i.quantity} × {i.productName} <span className="text-ink-500">· {i.variantLabel}</span>{i.order.shippingMethod === "envio" && <p className="text-xs font-semibold text-amber-700">Envío a domicilio</p>}</td>
              <td className={td}><Estado texto={ESTADO_PRENDA[i.status].panel} tono={ESTADO_PRENDA[i.status].tono} /></td>
              <td className={td}>
                {vista === "entregado" && i.deliveredAt ? (
                  <>{formatDateTime(i.deliveredAt)}<span className="block text-xs text-ink-500">{entregadores.get(i.deliveredById ?? "") ?? ""}{i.pickedUpBy ? ` · recogió ${i.pickedUpBy}` : ""}</span></>
                ) : (
                  <span className="font-mono text-xs">{i.orderId.slice(-8).toUpperCase()}</span>
                )}
              </td>
              {vista === "entregado" && (
                <td className={td}>
                  <form action={deshacerEntregaAction}>
                    <input type="hidden" name="id" value={i.id} /><input type="hidden" name="vista" value={vista} /><input type="hidden" name="q" value={q} />
                    <button className="text-xs text-ink-500 underline">Deshacer</button>
                  </form>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </Table>

      {marcable && ropa.length + regalos.length > 0 && (
        <div className="sticky bottom-4 mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-ink-950 p-4 text-white shadow-card">
          <input name="pickedUpBy" form="entregar" placeholder="¿Lo recoge otra persona? Escribe su nombre" className="h-11 min-w-64 flex-1 rounded-lg border border-white/20 bg-ink-900 px-3 text-sm placeholder:text-ink-400" aria-label="Quién recoge" />
          <button form="entregar" className="h-11 rounded-lg bg-brand-600 px-5 text-xs font-bold uppercase tracking-wide hover:bg-brand-700">Entregar lo marcado</button>
        </div>
      )}
    </>
  );
}
