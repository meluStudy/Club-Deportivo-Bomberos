import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTienda } from "@/lib/auth";
import { AdminHeader, Table, th, td, smallBtn, smallInput } from "@/components/admin/ui";
import { Alert } from "@/components/ui/form";
import { Estado } from "@/components/shop/estado";
import { deshacerEntregaAction, entregarPrendaAction, entregarRegaloAction } from "@/actions/tienda";
import { ESTADO_PRENDA, ESTADO_REGALO } from "@/lib/estados-tienda";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

const VISTAS = [
  { id: "ropa", label: "Ropa por entregar" },
  { id: "regalos", label: "Regalos por entregar" },
  { id: "por-llegar", label: "Por llegar" },
  { id: "ropa-entregada", label: "Ropa entregada" },
  { id: "regalos-entregados", label: "Regalos entregados" },
] as const;
type Vista = (typeof VISTAS)[number]["id"];

const talla = (v: { size: string | null; color: string | null } | null) => (v ? [v.color, v.size].filter(Boolean).join(" · ") || "Única" : "Sin talla");

export default async function Entregas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTienda();
  const sp = await searchParams;
  const vista: Vista = (VISTAS.find((v) => v.id === sp.vista)?.id ?? "ropa") as Vista;
  const q = (sp.q ?? "").trim();

  // Búsqueda por nombre o correo de quien compró o del socio
  const filtroPedido: Prisma.OrderItemWhereInput = q ? { order: { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } } : {};
  const filtroSocio: Prisma.GiftAssignmentWhereInput = q ? { user: { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } } : {};

  const enRopa = vista === "ropa" || vista === "ropa-entregada" || vista === "por-llegar";
  const enRegalos = vista === "regalos" || vista === "regalos-entregados" || vista === "por-llegar";
  const estadosRopa: Prisma.OrderItemWhereInput["status"] =
    vista === "ropa" ? "LISTA" : vista === "ropa-entregada" ? "ENTREGADA" : { in: ["SOLICITADA", "ACEPTADA", "PEDIDA"] };
  const estadosRegalo: Prisma.GiftAssignmentWhereInput["status"] =
    vista === "regalos" ? "LISTO" : vista === "regalos-entregados" ? "ENTREGADO" : { in: ["SIN_TALLA", "PENDIENTE", "PEDIDO"] };

  const [ropa, regalos] = await Promise.all([
    enRopa
      ? prisma.orderItem.findMany({
          where: { status: estadosRopa, order: { status: "PAID" }, ...filtroPedido },
          include: { order: true },
          orderBy: vista === "ropa-entregada" ? { deliveredAt: "desc" } : { order: { fullName: "asc" } },
          take: 300,
        })
      : [],
    enRegalos
      ? prisma.giftAssignment.findMany({
          where: { status: estadosRegalo, ...filtroSocio },
          include: { user: true, variant: true, campaign: { include: { product: true } } },
          orderBy: vista === "regalos-entregados" ? { deliveredAt: "desc" } : { user: { name: "asc" } },
          take: 300,
        })
      : [],
  ]);

  const enlace = (v: Vista) => `/admin/tienda/entregas?vista=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <>
      <AdminHeader title="Entregas" description="Busca a la persona, entrega la ropa o el regalo y márcalo. Todo queda anotado con la fecha y quién lo entregó." />
      {sp.entregado && <div className="mb-6"><Alert tone="success">Entrega anotada.</Alert></div>}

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

      {enRopa && (
        <section className="mb-8">
          {vista === "por-llegar" && <h2 className="mb-3 text-xl font-bold uppercase">Ropa</h2>}
          <Table>
            <thead>
              <tr><th className={th}>Persona</th><th className={th}>Prenda</th><th className={th}>Estado</th><th className={th}>{vista === "ropa-entregada" ? "Entregada" : "Pedido"}</th><th className={th}></th></tr>
            </thead>
            <tbody>
              {ropa.length === 0 && <tr><td className={`${td} text-center text-ink-500`} colSpan={5}>Nada en esta lista.</td></tr>}
              {ropa.map((i) => (
                <tr key={i.id}>
                  <td className={td}><p className="font-semibold">{i.order.fullName}</p><p className="text-xs text-ink-500">{i.order.email}{i.order.phone ? ` · ${i.order.phone}` : ""}</p></td>
                  <td className={td}>{i.quantity} × {i.productName} <span className="text-ink-500">· {i.variantLabel}</span>{i.order.shippingMethod === "envio" && <p className="text-xs font-semibold text-amber-700">Envío a domicilio</p>}</td>
                  <td className={td}><Estado texto={ESTADO_PRENDA[i.status].panel} tono={ESTADO_PRENDA[i.status].tono} /></td>
                  <td className={td}>{vista === "ropa-entregada" && i.deliveredAt ? formatDateTime(i.deliveredAt) : <span className="font-mono text-xs">{i.orderId.slice(-8).toUpperCase()}</span>}</td>
                  <td className={td}>
                    {i.status === "LISTA" && (
                      <form action={entregarPrendaAction}>
                        <input type="hidden" name="id" value={i.id} /><input type="hidden" name="vista" value={vista} /><input type="hidden" name="q" value={q} />
                        <button className={smallBtn}>Entregar</button>
                      </form>
                    )}
                    {i.status === "ENTREGADA" && (
                      <form action={deshacerEntregaAction}>
                        <input type="hidden" name="id" value={i.id} /><input type="hidden" name="vista" value={vista} /><input type="hidden" name="q" value={q} />
                        <button className="text-xs text-ink-500 underline">Deshacer</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </section>
      )}

      {enRegalos && (
        <section>
          {vista === "por-llegar" && <h2 className="mb-3 text-xl font-bold uppercase">Regalos anuales</h2>}
          <Table>
            <thead>
              <tr><th className={th}>Socio</th><th className={th}>Regalo</th><th className={th}>Estado</th><th className={th}>{vista === "regalos-entregados" ? "Entregado" : "Recoger antes del"}</th><th className={th}></th></tr>
            </thead>
            <tbody>
              {regalos.length === 0 && <tr><td className={`${td} text-center text-ink-500`} colSpan={5}>Nada en esta lista.</td></tr>}
              {regalos.map((g) => (
                <tr key={g.id}>
                  <td className={td}><p className="font-semibold">{g.user.name}</p><p className="text-xs text-ink-500">{g.user.email}</p></td>
                  <td className={td}>{g.campaign.product.name} <span className="text-ink-500">· {talla(g.variant)}</span></td>
                  <td className={td}><Estado texto={ESTADO_REGALO[g.status].panel} tono={ESTADO_REGALO[g.status].tono} /></td>
                  <td className={td}>{vista === "regalos-entregados" && g.deliveredAt ? formatDateTime(g.deliveredAt) : formatDate(g.deadline)}</td>
                  <td className={td}>
                    {g.status === "LISTO" && (
                      <form action={entregarRegaloAction}>
                        <input type="hidden" name="id" value={g.id} /><input type="hidden" name="q" value={q} />
                        <button className={smallBtn}>Entregar</button>
                      </form>
                    )}
                    {g.status === "ENTREGADO" && (
                      <form action={deshacerEntregaAction}>
                        <input type="hidden" name="id" value={g.id} /><input type="hidden" name="tipo" value="regalo" /><input type="hidden" name="vista" value={vista} /><input type="hidden" name="q" value={q} />
                        <button className="text-xs text-ink-500 underline">Deshacer</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </section>
      )}
    </>
  );
}
