import { prisma } from "@/lib/prisma";
import { isAdmin, requireTienda } from "@/lib/auth";
import { AdminHeader, Details, Table, th, td, smallBtn, smallInput } from "@/components/admin/ui";
import { Alert, Field, inputClass } from "@/components/ui/form";
import { crearPedidoProveedorAction } from "@/actions/tienda";
import { sortVariants } from "@/lib/utils";

type Fila = { variantId: string; producto: string; talla: string; clientes: number; regalos: number; stock: number };

export default async function ProductosAPedir({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireTienda();
  const admin = isAdmin(staff);
  const sp = await searchParams;

  const [clientes, regalos, productos] = await Promise.all([
    prisma.orderItem.findMany({
      where: { status: "ACEPTADA", supplierOrderId: null },
      include: { order: true, variant: { include: { product: true } } },
      orderBy: { decidedAt: "asc" },
    }),
    prisma.giftAssignment.findMany({
      where: { status: "PENDIENTE", supplierOrderId: null, variantId: { not: null } },
      include: { user: true, variant: { include: { product: true } } },
    }),
    prisma.product.findMany({ where: { active: true }, include: { variants: true }, orderBy: { name: "asc" } }),
  ]);
  const sinTalla = await prisma.giftAssignment.count({ where: { status: "SIN_TALLA" } });

  const filas = new Map<string, Fila>();
  const fila = (v: { id: string; size: string | null; color: string | null; stock: number; product: { name: string } }) =>
    filas.get(v.id) ??
    filas.set(v.id, { variantId: v.id, producto: v.product.name, talla: [v.color, v.size].filter(Boolean).join(" · ") || "Única", clientes: 0, regalos: 0, stock: v.stock }).get(v.id)!;
  for (const c of clientes) fila(c.variant).clientes += c.quantity;
  for (const g of regalos) fila(g.variant!).regalos += 1;
  const lista = [...filas.values()].sort((a, b) => a.producto.localeCompare(b.producto) || a.talla.localeCompare(b.talla));

  return (
    <>
      <AdminHeader
        title="Productos a pedir"
        description="Lo que hay que pedir al proveedor: solicitudes aceptadas y regalos anuales con talla elegida. Puedes añadir unidades extra, que entrarán en el stock de la tienda."
      />
      {sp.error && <div className="mb-6"><Alert tone="error">{sp.error}</Alert></div>}
      {sinTalla > 0 && (
        <div className="mb-6">
          <Alert>
            {sinTalla} socios aún no han elegido la talla de su regalo: no están incluidos. Puedes recordárselo desde «Regalo anual».
          </Alert>
        </div>
      )}

      <form action={crearPedidoProveedorAction} className="space-y-6">
        <Table>
          <thead>
            <tr>
              <th className={th}>Prenda</th>
              <th className={th}>Talla</th>
              <th className={th}>Clientes</th>
              <th className={th}>Regalos</th>
              <th className={th}>Stock actual</th>
              <th className={th}>Extra para la tienda</th>
            </tr>
          </thead>
          <tbody>
            {lista.length === 0 && (
              <tr><td className={`${td} text-center text-ink-500`} colSpan={6}>No hay solicitudes ni regalos pendientes de pedir.</td></tr>
            )}
            {lista.map((f) => (
              <tr key={f.variantId}>
                <td className={td}><span className="font-semibold">{f.producto}</span></td>
                <td className={td}>{f.talla}</td>
                <td className={td}>{f.clientes || "—"}</td>
                <td className={td}>{f.regalos || "—"}</td>
                <td className={td}>{f.stock}</td>
                <td className={td}>
                  {admin ? <input type="number" name={`extra_${f.variantId}`} min={0} defaultValue={0} className={`${smallInput} w-20`} aria-label={`Unidades extra de ${f.producto} ${f.talla}`} /> : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>

        {admin && (
          <section className="rounded-2xl bg-white p-6 shadow-card">
            <h2 className="mb-1 text-xl font-bold uppercase">Añadir otra prenda solo para stock</h2>
            <p className="mb-4 text-sm text-ink-600">Para reponer tallas que no pide nadie ahora mismo.</p>
            <div className="flex flex-wrap items-end gap-3">
              <select name="nuevaVariante" defaultValue="" className={`${smallInput} h-11 min-w-64`} aria-label="Prenda y talla">
                <option value="">Elige prenda y talla…</option>
                {productos.map((p) => (
                  <optgroup key={p.id} label={p.name}>
                    {sortVariants(p.variants).map((v) => (
                      <option key={v.id} value={v.id}>{[v.color, v.size].filter(Boolean).join(" · ") || "Única"} (stock {v.stock})</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <input type="number" name="nuevaCantidad" min={0} defaultValue={0} className={`${smallInput} h-11 w-24`} aria-label="Unidades" />
            </div>
          </section>
        )}

        {admin && (
          <section className="grid gap-4 rounded-2xl bg-white p-6 shadow-card sm:grid-cols-2">
            <Field label="Proveedor" name="supplier"><input id="supplier" name="supplier" className={inputClass} placeholder="Nombre del proveedor" /></Field>
            <Field label="Notas del pedido" name="notes"><input id="notes" name="notes" className={inputClass} placeholder="Referencia, plazo de entrega…" /></Field>
            <div className="sm:col-span-2">
              <button className={`${smallBtn} h-11 px-5`}>Crear pedido al proveedor</button>
              <p className="mt-2 text-xs text-ink-500">Se incluyen todas las solicitudes y regalos de esta lista, más las unidades extra que hayas indicado.</p>
            </div>
          </section>
        )}
      </form>

      {clientes.length > 0 && (
        <div className="mt-8">
          <Details summary={`Quién ha pedido cada prenda (${clientes.length})`}>
            <ul className="divide-y divide-ink-100 text-sm">
              {clientes.map((c) => (
                <li key={c.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{c.order.fullName} <span className="text-ink-500">· {c.order.email}</span></span>
                  <span>{c.quantity} × {c.productName} · {c.variantLabel}</span>
                </li>
              ))}
            </ul>
          </Details>
        </div>
      )}
    </>
  );
}
