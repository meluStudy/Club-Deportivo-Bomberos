import type { StockMovementType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { AdminHeader, Table, th, td } from "@/components/admin/ui";
import { formatDateTime } from "@/lib/utils";

const TIPO: Record<StockMovementType, string> = {
  VENTA: "Venta",
  ENTRADA_PEDIDO: "Entrada de pedido",
  REGALO: "Regalo del club",
  REGALO_ANUAL: "Regalo anual desde stock",
  REGALO_NO_RECOGIDO: "Regalo no recogido",
  CAMBIO_TALLA: "Cambio de talla",
  AJUSTE: "Ajuste manual",
};

export default async function Movimientos() {
  await requireAdmin();
  const movimientos = await prisma.stockMovement.findMany({
    orderBy: { createdAt: "desc" },
    take: 300,
    include: { variant: { include: { product: { select: { name: true } } } } },
  });
  const autores = await prisma.user.findMany({ where: { id: { in: [...new Set(movimientos.map((m) => m.userId).filter(Boolean))] as string[] } }, select: { id: true, name: true } });
  const autor = new Map(autores.map((a) => [a.id, a.name]));

  return (
    <>
      <AdminHeader title="Movimientos de stock" description="Las últimas 300 entradas y salidas: ventas, pedidos recibidos, regalos, cambios de talla y ajustes." />
      <Table>
        <thead>
          <tr><th className={th}>Fecha</th><th className={th}>Prenda</th><th className={th}>Unidades</th><th className={th}>Tipo</th><th className={th}>Detalle</th><th className={th}>Quién</th></tr>
        </thead>
        <tbody>
          {movimientos.length === 0 && <tr><td className={`${td} text-center text-ink-500`} colSpan={6}>Todavía no hay movimientos.</td></tr>}
          {movimientos.map((m) => (
            <tr key={m.id}>
              <td className={td}>{formatDateTime(m.createdAt)}</td>
              <td className={td}>{m.variant.product.name} <span className="text-ink-500">· {[m.variant.color, m.variant.size].filter(Boolean).join(" · ")}</span></td>
              <td className={`${td} font-bold ${m.delta > 0 ? "text-emerald-700" : "text-brand-700"}`}>{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
              <td className={td}>{TIPO[m.type]}</td>
              <td className={td}>{m.note ?? "—"}</td>
              <td className={td}>{m.userId ? (autor.get(m.userId) ?? "—") : "Automático"}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
