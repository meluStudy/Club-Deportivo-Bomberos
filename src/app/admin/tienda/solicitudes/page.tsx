import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { AdminHeader, Table, th, td, smallBtn, smallInput } from "@/components/admin/ui";
import { Alert } from "@/components/ui/form";
import { aceptarSolicitudesAction, rechazarSolicitudAction, servirSolicitudDesdeStockAction } from "@/actions/tienda";
import { MOTIVOS_RECHAZO } from "@/lib/estados-tienda";
import { formatDateTime, formatPrice } from "@/lib/utils";

export default async function SolicitudesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const solicitudes = await prisma.orderItem.findMany({
    where: { status: "SOLICITADA", order: { status: "PAID" } },
    include: { order: true, variant: { select: { stock: true } } },
    orderBy: { order: { createdAt: "asc" } },
  });

  return (
    <>
      <AdminHeader
        title="Solicitudes"
        description="Prendas pagadas que no había en stock. Al aceptarlas pasan a «Productos a pedir»; al rechazarlas se devuelve el dinero y se avisa al cliente por correo."
      />
      {sp.error && <div className="mb-6"><Alert tone="error">{sp.error}</Alert></div>}
      {sp.aceptadas && <div className="mb-6"><Alert tone="success">{sp.aceptadas} solicitudes aceptadas: ya están en «Productos a pedir».</Alert></div>}
      {sp.servida && <div className="mb-6"><Alert tone="success">Solicitud servida desde el stock. Se ha avisado al cliente de que puede recogerla.</Alert></div>}
      {sp.rechazada && <div className="mb-6"><Alert tone="success">Solicitud rechazada. Se ha devuelto el importe y se ha avisado al cliente.</Alert></div>}

      {solicitudes.length === 0 ? (
        <p className="rounded-2xl bg-white p-8 text-center text-ink-500 shadow-card">No hay solicitudes pendientes.</p>
      ) : (
        <>
          <form id="aceptar" action={aceptarSolicitudesAction} />
          <Table>
            <thead>
              <tr>
                <th className={th}><span className="sr-only">Seleccionar</span></th>
                <th className={th}>Cliente</th>
                <th className={th}>Prenda</th>
                <th className={th}>Importe</th>
                <th className={th}>Fecha</th>
                <th className={th}>Rechazar</th>
              </tr>
            </thead>
            <tbody>
              {solicitudes.map((s) => (
                <tr key={s.id}>
                  <td className={td}>
                    <input type="checkbox" name="id" value={s.id} form="aceptar" defaultChecked className="size-5 accent-brand-600" aria-label={`Aceptar ${s.productName} de ${s.order.fullName}`} />
                  </td>
                  <td className={td}>
                    <p className="font-semibold">{s.order.fullName}</p>
                    <p className="text-xs text-ink-500">{s.order.email}</p>
                  </td>
                  <td className={td}>
                    {s.quantity} × {s.productName} <span className="text-ink-500">· {s.variantLabel}</span>
                    {s.variant.stock >= s.quantity && (
                      <form action={servirSolicitudDesdeStockAction} className="mt-1 flex items-center gap-2">
                        <input type="hidden" name="id" value={s.id} />
                        <span className="text-xs font-semibold text-emerald-700">Ahora hay stock ({s.variant.stock})</span>
                        <button className="text-xs font-bold text-emerald-800 underline">Servir del stock</button>
                      </form>
                    )}
                  </td>
                  <td className={td}>{formatPrice(s.unitPriceCents * s.quantity)}</td>
                  <td className={td}>{formatDateTime(s.order.createdAt)}</td>
                  <td className={td}>
                    <form action={rechazarSolicitudAction} className="flex flex-col gap-2 sm:flex-row">
                      <input type="hidden" name="id" value={s.id} />
                      <select name="motivo" required defaultValue="" className={smallInput} aria-label="Motivo del rechazo">
                        <option value="" disabled>Motivo…</option>
                        {MOTIVOS_RECHAZO.map((m) => <option key={m} value={m}>{m}</option>)}
                      </select>
                      <input name="otroMotivo" placeholder="Si es otro motivo, escríbelo" className={`${smallInput} w-48`} />
                      <button className={`${smallBtn} bg-brand-700`}>Rechazar y devolver</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="mt-4 flex justify-end">
            <button form="aceptar" className={`${smallBtn} h-11 px-5`}>Aceptar las marcadas</button>
          </div>
        </>
      )}
    </>
  );
}
