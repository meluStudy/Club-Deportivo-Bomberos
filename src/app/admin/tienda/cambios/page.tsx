import { prisma } from "@/lib/prisma";
import { requireTienda } from "@/lib/auth";
import { AdminHeader, Table, th, td, smallBtn, smallInput } from "@/components/admin/ui";
import { Alert } from "@/components/ui/form";
import { Estado } from "@/components/shop/estado";
import { resolverCambioTallaAction } from "@/actions/tienda";
import { ESTADO_CAMBIO, ESTADO_PRENDA, ESTADO_REGALO } from "@/lib/estados-tienda";
import { formatDateTime } from "@/lib/utils";

const talla = (v: { size: string | null; color: string | null } | undefined) => (v ? [v.color, v.size].filter(Boolean).join(" · ") || "Única" : "—");

export default async function CambiosTalla({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTienda();
  const sp = await searchParams;
  const [pendientes, resueltos] = await Promise.all([
    prisma.sizeChangeRequest.findMany({
      where: { status: "PENDIENTE" },
      include: { orderItem: { include: { order: true } }, giftAssignment: { include: { user: true, campaign: { include: { product: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.sizeChangeRequest.findMany({
      where: { status: { not: "PENDIENTE" } },
      include: { orderItem: { include: { order: true } }, giftAssignment: { include: { user: true, campaign: { include: { product: true } } } } },
      orderBy: { resolvedAt: "desc" },
      take: 30,
    }),
  ]);
  const ids = [...new Set([...pendientes, ...resueltos].flatMap((c) => [c.fromVariantId, c.toVariantId]))];
  const variantes = new Map((await prisma.productVariant.findMany({ where: { id: { in: ids } } })).map((v) => [v.id, v]));
  const quien = (c: (typeof pendientes)[number]) => (c.orderItem ? c.orderItem.order.fullName : (c.giftAssignment?.user.name ?? "—"));
  const prenda = (c: (typeof pendientes)[number]) => (c.orderItem ? c.orderItem.productName : `Regalo · ${c.giftAssignment?.campaign.product.name}`);

  return (
    <>
      <AdminHeader
        title="Cambios de talla"
        description="Al aprobar un cambio, la talla nueva sale del stock y la antigua vuelve a él. Si la prenda ya se entregó, apruébalo cuando te la devuelvan."
      />
      {sp.error && <div className="mb-6"><Alert tone="error">{sp.error}</Alert></div>}
      {sp.aprobado && <div className="mb-6"><Alert tone="success">Cambio hecho y stock actualizado. Se ha avisado por correo.</Alert></div>}
      {sp.rechazado && <div className="mb-6"><Alert tone="success">Cambio rechazado. Se ha avisado por correo.</Alert></div>}

      <Table>
        <thead><tr><th className={th}>Persona</th><th className={th}>Prenda</th><th className={th}>Cambio</th><th className={th}>Estado de la prenda</th><th className={th}>Stock talla nueva</th><th className={th}>Resolver</th></tr></thead>
        <tbody>
          {pendientes.length === 0 && <tr><td className={`${td} text-center text-ink-500`} colSpan={6}>No hay cambios de talla pendientes.</td></tr>}
          {pendientes.map((c) => {
            const nueva = variantes.get(c.toVariantId);
            const estado = c.orderItem ? ESTADO_PRENDA[c.orderItem.status] : c.giftAssignment ? ESTADO_REGALO[c.giftAssignment.status] : null;
            const unidades = c.orderItem?.quantity ?? 1;
            return (
              <tr key={c.id}>
                <td className={td}><span className="font-semibold">{quien(c)}</span><p className="text-xs text-ink-500">{formatDateTime(c.createdAt)}</p></td>
                <td className={td}>{prenda(c)}{unidades > 1 && ` × ${unidades}`}</td>
                <td className={td}>{talla(variantes.get(c.fromVariantId))} → <strong>{talla(nueva)}</strong></td>
                <td className={td}>{estado && <Estado texto={estado.panel} tono={estado.tono} />}</td>
                <td className={td}>{nueva ? <span className={nueva.stock >= unidades ? "font-bold text-emerald-700" : "font-bold text-brand-700"}>{nueva.stock}</span> : "—"}</td>
                <td className={td}>
                  <div className="flex flex-wrap gap-2">
                    <form action={resolverCambioTallaAction}>
                      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="aprobar" />
                      <button className={smallBtn} disabled={!nueva || nueva.stock < unidades}>Hacer el cambio</button>
                    </form>
                    <form action={resolverCambioTallaAction} className="flex gap-2">
                      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="rechazar" />
                      <input name="nota" placeholder="Motivo" className={`${smallInput} w-32`} />
                      <button className={`${smallBtn} bg-brand-700`}>Rechazar</button>
                    </form>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>

      {resueltos.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-xl font-bold uppercase">Últimos resueltos</h2>
          <Table>
            <tbody>
              {resueltos.map((c) => (
                <tr key={c.id}>
                  <td className={td}>{quien(c)}</td>
                  <td className={td}>{prenda(c)}</td>
                  <td className={td}>{talla(variantes.get(c.fromVariantId))} → {talla(variantes.get(c.toVariantId))}</td>
                  <td className={td}><Estado texto={ESTADO_CAMBIO[c.status].texto} tono={ESTADO_CAMBIO[c.status].tono} /></td>
                  <td className={td}>{c.resolvedAt ? formatDateTime(c.resolvedAt) : ""}{c.note ? ` · ${c.note}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </section>
      )}
    </>
  );
}
