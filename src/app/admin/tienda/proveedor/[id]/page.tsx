import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin, requireTienda } from "@/lib/auth";
import { AdminHeader, Table, th, td, smallBtn, smallInput } from "@/components/admin/ui";
import { Alert } from "@/components/ui/form";
import { Estado } from "@/components/shop/estado";
import { devolverAPedirAction, recibirPedidoProveedorAction } from "@/actions/tienda";
import { ESTADO_PRENDA, ESTADO_REGALO } from "@/lib/estados-tienda";
import { formatDate } from "@/lib/utils";

const talla = (v: { size: string | null; color: string | null }) => [v.color, v.size].filter(Boolean).join(" · ") || "Única";

export default async function PedidoProveedor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireTienda();
  const { id } = await params;
  const sp = await searchParams;
  const pedido = await prisma.supplierOrder.findUnique({
    where: { id },
    include: {
      lines: { include: { variant: { include: { product: true } } } },
      items: { include: { order: true }, orderBy: { productName: "asc" } },
      gifts: { include: { user: true, variant: true, campaign: { include: { product: true } } } },
    },
  });
  if (!pedido) notFound();

  const itemsPorLlegar = pedido.items.filter((i) => i.status === "PEDIDA");
  const regalosPorLlegar = pedido.gifts.filter((g) => g.status === "PEDIDO" || (g.status === "CADUCADO" && g.supplierOrderId));
  const extrasPorLlegar = pedido.lines.filter((l) => l.extra > l.extraReceived);
  const todoRecibido = !itemsPorLlegar.length && !regalosPorLlegar.length && !extrasPorLlegar.length;

  return (
    <>
      <AdminHeader
        title={`Pedido al proveedor nº ${pedido.number}`}
        description={`${formatDate(pedido.createdAt)}${pedido.supplier ? ` · ${pedido.supplier}` : ""}${pedido.notes ? ` · ${pedido.notes}` : ""}`}
        action={<Link href="/admin/tienda/proveedor" className="text-sm font-semibold underline">Volver a los pedidos</Link>}
      />
      {sp.creado && <div className="mb-6"><Alert tone="success">Pedido creado. Las prendas y regalos incluidos ya aparecen como «pedidos al proveedor».</Alert></div>}
      {sp.recibidas && (
        <div className="mb-6">
          <Alert tone="success">
            Recepción anotada: {sp.recibidas} prendas o regalos listos para recoger y avisados por correo.{sp.completo === "1" ? " El pedido está completo." : ""}
          </Alert>
        </div>
      )}
      {sp.devuelto && <div className="mb-6"><Alert tone="success">Lo que no llegó ha vuelto a «Productos a pedir».</Alert></div>}

      <section className="mb-8 rounded-2xl bg-white p-6 shadow-card">
        <h2 className="mb-4 text-xl font-bold uppercase">Resumen por talla</h2>
        <Table className="shadow-none">
          <thead>
            <tr><th className={th}>Prenda</th><th className={th}>Talla</th><th className={th}>Clientes</th><th className={th}>Regalos</th><th className={th}>Extra tienda</th><th className={th}>Total pedido</th></tr>
          </thead>
          <tbody>
            {pedido.lines.map((l) => (
              <tr key={l.id}>
                <td className={td}>{l.variant.product.name}</td>
                <td className={td}>{talla(l.variant)}</td>
                <td className={td}>{l.forCustomers}</td>
                <td className={td}>{l.forGifts}</td>
                <td className={td}>{l.extra}</td>
                <td className={`${td} font-bold`}>{l.forCustomers + l.forGifts + l.extra}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      {todoRecibido ? (
        <Alert tone="success">Todo lo de este pedido ha llegado ya.</Alert>
      ) : (
        <form action={recibirPedidoProveedorAction} className="space-y-6">
          <input type="hidden" name="id" value={pedido.id} />
          <section className="rounded-2xl bg-white p-6 shadow-card">
            <h2 className="mb-1 text-xl font-bold uppercase">¿Qué ha llegado?</h2>
            <p className="mb-4 text-sm text-ink-600">Marca lo recibido. Cada cliente y cada socio recibe un correo para pasar a recogerlo.</p>

            {itemsPorLlegar.length > 0 && (
              <>
                <h3 className="mb-2 mt-4 font-bold">Prendas de clientes</h3>
                <ul className="divide-y divide-ink-100">
                  {itemsPorLlegar.map((i) => (
                    <li key={i.id}>
                      <label className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                        <input type="checkbox" name="item" value={i.id} defaultChecked className="size-5 accent-brand-600" />
                        <span><strong>{i.order.fullName}</strong> · {i.quantity} × {i.productName} ({i.variantLabel})</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {regalosPorLlegar.length > 0 && (
              <>
                <h3 className="mb-2 mt-6 font-bold">Regalos anuales</h3>
                <ul className="divide-y divide-ink-100">
                  {regalosPorLlegar.map((g) => (
                    <li key={g.id}>
                      <label className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                        <input type="checkbox" name="regalo" value={g.id} defaultChecked className="size-5 accent-brand-600" />
                        <span>
                          <strong>{g.user.name}</strong> · {g.campaign.product.name} ({g.variant ? talla(g.variant) : "—"})
                          {g.status === "CADUCADO" && <span className="ml-2 text-xs text-ink-500">plazo vencido: irá al stock</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {extrasPorLlegar.length > 0 && (
              <>
                <h3 className="mb-2 mt-6 font-bold">Unidades extra para la tienda</h3>
                <ul className="divide-y divide-ink-100">
                  {extrasPorLlegar.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                      <input type="number" name={`extra_${l.id}`} min={0} max={l.extra - l.extraReceived} defaultValue={l.extra - l.extraReceived} className={`${smallInput} w-20`} aria-label={`Unidades recibidas de ${l.variant.product.name} ${talla(l.variant)}`} />
                      <span>de {l.extra - l.extraReceived} · {l.variant.product.name} ({talla(l.variant)})</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <button className={`${smallBtn} mt-6 h-11 px-5`}>Anotar lo recibido</button>
          </section>
        </form>
      )}

      {isAdmin(staff) && !todoRecibido && (
        <form action={devolverAPedirAction} className="mt-6">
          <input type="hidden" name="id" value={pedido.id} />
          <button className="text-sm font-semibold text-ink-600 underline">Cerrar el pedido y devolver lo que no llegue a «Productos a pedir»</button>
        </form>
      )}

      {(pedido.items.some((i) => i.status !== "PEDIDA") || pedido.gifts.some((g) => g.status !== "PEDIDO" && g.status !== "CADUCADO")) && (
        <section className="mt-8 rounded-2xl bg-white p-6 shadow-card">
          <h2 className="mb-4 text-xl font-bold uppercase">Ya recibido</h2>
          <ul className="divide-y divide-ink-100 text-sm">
            {pedido.items.filter((i) => i.status !== "PEDIDA").map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{i.order.fullName} · {i.quantity} × {i.productName} ({i.variantLabel})</span>
                <Estado texto={ESTADO_PRENDA[i.status].panel} tono={ESTADO_PRENDA[i.status].tono} />
              </li>
            ))}
            {pedido.gifts.filter((g) => g.status !== "PEDIDO" && g.status !== "CADUCADO").map((g) => (
              <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{g.user.name} · regalo {g.campaign.product.name} ({g.variant ? talla(g.variant) : "—"})</span>
                <Estado texto={ESTADO_REGALO[g.status].panel} tono={ESTADO_REGALO[g.status].tono} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
