import { prisma } from "@/lib/prisma";
import { isAdmin, requireTienda } from "@/lib/auth";
import { TiendaTabs, type PestanaTienda } from "@/components/admin/tienda-tabs";

export const dynamic = "force-dynamic";

export default async function TiendaLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireTienda();
  const admin = isAdmin(staff);
  const [solicitudes, aPedirClientes, aPedirRegalos, porEntregar, regalosPorEntregar, cambios] = await Promise.all([
    prisma.orderItem.count({ where: { status: "SOLICITADA", order: { status: "PAID" } } }),
    prisma.orderItem.count({ where: { status: "ACEPTADA", supplierOrderId: null } }),
    prisma.giftAssignment.count({ where: { status: "PENDIENTE", supplierOrderId: null } }),
    prisma.orderItem.count({ where: { status: "LISTA", order: { status: "PAID" } } }),
    prisma.giftAssignment.count({ where: { status: "LISTO" } }),
    prisma.sizeChangeRequest.count({ where: { status: "PENDIENTE" } }),
  ]);

  const pestanas: (PestanaTienda & { solo?: boolean })[] = [
    { href: "/admin/tienda", label: "Stock", solo: true },
    { href: "/admin/tienda/solicitudes", label: "Solicitudes", aviso: solicitudes, solo: true },
    { href: "/admin/tienda/a-pedir", label: "Productos a pedir", aviso: aPedirClientes + aPedirRegalos },
    { href: "/admin/tienda/proveedor", label: "Pedidos al proveedor" },
    { href: "/admin/tienda/entregas", label: "Entregas", aviso: porEntregar + regalosPorEntregar },
    { href: "/admin/tienda/cambios", label: "Cambios de talla", aviso: cambios },
    { href: "/admin/tienda/horarios", label: "Horarios de recogida" },
    { href: "/admin/tienda/movimientos", label: "Movimientos", solo: true },
  ];

  return (
    <>
      <TiendaTabs pestanas={pestanas.filter((p) => admin || !p.solo).map(({ href, label, aviso }) => ({ href, label, aviso }))} />
      {children}
    </>
  );
}
