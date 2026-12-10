import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTienda } from "@/lib/auth";
import { AdminHeader, Table, th, td } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/form";
import { formatDate } from "@/lib/utils";

export default async function PedidosProveedor({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTienda();
  const sp = await searchParams;
  const pedidos = await prisma.supplierOrder.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      lines: true,
      _count: { select: { items: { where: { status: "PEDIDA" } }, gifts: { where: { status: "PEDIDO" } } } },
    },
  });

  return (
    <>
      <AdminHeader title="Pedidos al proveedor" description="Cuando llegue un pedido, ábrelo y marca lo que ha llegado: cada cliente recibe un aviso para pasar a recogerlo." />
      {sp.error && <div className="mb-6"><Alert tone="error">{sp.error}</Alert></div>}
      <Table>
        <thead>
          <tr>
            <th className={th}>Nº</th>
            <th className={th}>Fecha</th>
            <th className={th}>Proveedor</th>
            <th className={th}>Clientes</th>
            <th className={th}>Regalos</th>
            <th className={th}>Extra tienda</th>
            <th className={th}>Estado</th>
          </tr>
        </thead>
        <tbody>
          {pedidos.length === 0 && <tr><td className={`${td} text-center text-ink-500`} colSpan={7}>Todavía no hay pedidos. Se crean desde «Productos a pedir».</td></tr>}
          {pedidos.map((p) => {
            const suma = (k: "forCustomers" | "forGifts" | "extra") => p.lines.reduce((n, l) => n + l[k], 0);
            const porLlegar = p._count.items + p._count.gifts + p.lines.reduce((n, l) => n + l.extra - l.extraReceived, 0);
            return (
              <tr key={p.id}>
                <td className={td}><Link href={`/admin/tienda/proveedor/${p.id}`} className="font-bold text-brand-700 underline">{p.number}</Link></td>
                <td className={td}>{formatDate(p.createdAt)}</td>
                <td className={td}>{p.supplier ?? "—"}</td>
                <td className={td}>{suma("forCustomers")}</td>
                <td className={td}>{suma("forGifts")}</td>
                <td className={td}>{suma("extra")}</td>
                <td className={td}>
                  {p.status === "RECIBIDO" ? <Badge tone="success">Recibido</Badge> : <Badge tone="warning">{porLlegar} por llegar</Badge>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </>
  );
}
