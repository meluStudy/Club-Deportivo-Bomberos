import { requireStaff, isAdmin, puedeTienda } from "@/lib/auth";
import { AdminNav } from "@/components/admin/admin-nav";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  const admin = isAdmin(staff);
  const tienda = puedeTienda(staff);
  const links = [
    { href: "/admin", label: "Resumen", icon: "BarChart3", show: admin },
    { href: "/admin/socios", label: "Socios", icon: "Users", show: admin },
    { href: admin ? "/admin/tienda" : "/admin/tienda/entregas", label: "Tienda", icon: "ShoppingBag", show: tienda },
    { href: "/admin/pedidos", label: "Pedidos", icon: "Package", show: admin },
    { href: "/admin/regalo", label: "Regalo anual", icon: "Gift", show: tienda },
    { href: "/admin/secciones", label: admin ? "Secciones" : "Mi sección", icon: "LayoutGrid", show: admin || Boolean(staff.managedSectionId) },
    { href: "/admin/eventos", label: "Eventos", icon: "CalendarDays", show: admin || Boolean(staff.managedSectionId) },
    { href: "/admin/noticias", label: "Noticias", icon: "Newspaper", show: true },
    { href: "/admin/mensajes", label: "Mensajes", icon: "MessageSquare", show: admin },
    { href: "/admin/correos", label: "Correos", icon: "Mail", show: admin },
    { href: "/admin/usuarios", label: "Usuarios", icon: "UserCog", show: admin },
  ].filter((l) => l.show);
  return (
    <div className="flex flex-1 flex-col bg-ink-50 lg:flex-row">
      <AdminNav
        links={links}
        subtitle={admin ? "Administración general" : [staff.managedSection && `Responsable · ${staff.managedSection.name}`, staff.shopManager && "Responsable de tienda"].filter(Boolean).join(" · ")}
      />
      <div className="flex-1 px-4 py-8 sm:px-6 lg:px-10">{children}</div>
    </div>
  );
}
