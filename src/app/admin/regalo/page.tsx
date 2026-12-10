import Link from "next/link";
import type { GiftStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isAdmin, requireTienda } from "@/lib/auth";
import { AdminHeader, Details, Stat, Table, th, td, smallBtn } from "@/components/admin/ui";
import { Alert, Field, inputClass, textareaClass } from "@/components/ui/form";
import { Estado } from "@/components/shop/estado";
import { caducarRegalosAction, completarRegalosAction, crearCampaniaAction, editarCampaniaAction, recordarTallasAction } from "@/actions/regalo";
import { regaloDesdeStockAction } from "@/actions/tienda";
import { ESTADO_REGALO } from "@/lib/estados-tienda";
import { cn, currentSeason, formatDate, sortVariants } from "@/lib/utils";

const iso = (d: Date | null | undefined) => (d ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : "");
const talla = (v: { size: string | null; color: string | null } | null) => (v ? [v.color, v.size].filter(Boolean).join(" · ") || "Única" : "—");

export default async function RegaloAnual({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireTienda();
  const admin = isAdmin(staff);
  const sp = await searchParams;
  const campanias = await prisma.giftCampaign.findMany({ orderBy: { season: "desc" }, select: { season: true } });
  const season = Number(sp.temporada) || campanias[0]?.season || currentSeason();
  const filtro = (Object.keys(ESTADO_REGALO) as GiftStatus[]).find((s) => s === sp.estado);

  const campania = await prisma.giftCampaign.findUnique({ where: { season }, include: { product: { include: { variants: true } } } });
  const [productos, porEstado, porTalla, regalos, sociosAlCorriente] = await Promise.all([
    campania ? [] : prisma.product.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    campania ? prisma.giftAssignment.groupBy({ by: ["status"], where: { campaignId: campania.id }, _count: { _all: true } }) : [],
    campania ? prisma.giftAssignment.groupBy({ by: ["variantId", "status"], where: { campaignId: campania.id }, _count: { _all: true } }) : [],
    campania
      ? prisma.giftAssignment.findMany({
          where: { campaignId: campania.id, ...(filtro ? { status: filtro } : {}) },
          include: { user: true, variant: true },
          orderBy: { user: { name: "asc" } },
          take: 1000,
        })
      : [],
    prisma.membership.count({ where: { season, status: "ACTIVE" } }),
  ]);
  const cuenta = (s: GiftStatus) => porEstado.find((e) => e.status === s)?._count._all ?? 0;
  const total = porEstado.reduce((n, e) => n + e._count._all, 0);

  // Recuento por talla de lo que hay que pedir y lo que hay en el club
  const tallas = campania
    ? sortVariants(campania.product.variants).map((v) => ({
        v,
        pedir: porTalla.filter((g) => g.variantId === v.id && g.status === "PENDIENTE").reduce((n, g) => n + g._count._all, 0),
        total: porTalla.filter((g) => g.variantId === v.id && g.status !== "CADUCADO").reduce((n, g) => n + g._count._all, 0),
      }))
    : [];

  return (
    <>
      <AdminHeader
        title="Regalo anual"
        description="Un regalo para cada socio al corriente de la cuota. Quien se hace socio con la campaña avanzada también tiene derecho, con su propio plazo para recogerlo."
        action={
          campanias.length > 1 ? (
            <div className="flex gap-2">
              {campanias.map((c) => (
                <Link key={c.season} href={`/admin/regalo?temporada=${c.season}`} className={cn("rounded-full px-4 py-2 text-sm font-semibold", c.season === season ? "bg-ink-950 text-white" : "bg-white shadow-card")}>
                  {c.season}
                </Link>
              ))}
            </div>
          ) : undefined
        }
      />
      <div className="mb-6 space-y-3">
        {sp.error && <Alert tone="error">{sp.error}</Alert>}
        {sp.creada && <Alert tone="success">Regalo creado: {sp.creada} socios al corriente ya tienen el suyo asignado y pueden elegir talla en su cuenta.</Alert>}
        {sp.guardada && <Alert tone="success">Cambios guardados.</Alert>}
        {sp.completados && <Alert tone="success">{sp.completados} socios más con regalo asignado.</Alert>}
        {sp.recordados && <Alert tone="success">Recordatorio enviado a {sp.recordados} socios sin talla.</Alert>}
        {sp.caducados && <Alert tone="success">{sp.caducados} regalos fuera de plazo; {sp.alStock} prendas han pasado al stock de la tienda.</Alert>}
        {sp.servido && <Alert tone="success">Regalo servido desde el stock y socio avisado.</Alert>}
      </div>

      {!campania ? (
        admin ? (
          <form action={crearCampaniaAction} className="grid gap-4 rounded-2xl bg-white p-6 shadow-card sm:grid-cols-2">
            <h2 className="text-2xl font-bold uppercase sm:col-span-2">Crear el regalo de {season}</h2>
            <p className="text-sm text-ink-600 sm:col-span-2">
              Ahora mismo hay <strong>{sociosAlCorriente}</strong> socios al corriente en {season}. Al crearlo, cada uno recibe su regalo en la cuenta para elegir talla.
              Crea antes la prenda en la tienda (puede estar oculta).
            </p>
            <Field label="Temporada" name="season"><input id="season" name="season" type="number" defaultValue={season} required className={inputClass} /></Field>
            <Field label="Prenda" name="productId">
              <select id="productId" name="productId" required className={inputClass} defaultValue="">
                <option value="" disabled>Elige la prenda…</option>
                {productos.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Nombre" name="name"><input id="name" name="name" defaultValue={`Regalo de socio ${season}`} className={inputClass} /></Field>
            <Field label="Fecha límite para elegir talla" name="sizeDeadline" hint="Antes de hacer el pedido al proveedor"><input id="sizeDeadline" name="sizeDeadline" type="date" className={inputClass} /></Field>
            <Field label="Fecha límite de recogida" name="pickupDeadline" hint="Lo no recogido pasa a la tienda"><input id="pickupDeadline" name="pickupDeadline" type="date" required className={inputClass} /></Field>
            <Field label="Plazo para altas tardías (días)" name="lateJoinDays" hint="Quien se haga socio cerca o después de la fecha"><input id="lateJoinDays" name="lateJoinDays" type="number" min={7} defaultValue={60} className={inputClass} /></Field>
            <Field label="Descripción (opcional)" name="description" className="sm:col-span-2"><textarea id="description" name="description" className={textareaClass} /></Field>
            <div className="sm:col-span-2"><button className={`${smallBtn} h-11 px-5`}>Crear regalo y asignarlo</button></div>
          </form>
        ) : (
          <p className="rounded-2xl bg-white p-8 text-center text-ink-500 shadow-card">Todavía no hay regalo para {season}.</p>
        )
      ) : (
        <>
          <div className="mb-8 grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Con derecho" value={total} sub={`${campania.product.name}`} accent />
            <Stat label="Sin talla" value={cuenta("SIN_TALLA")} />
            <Stat label="Por pedir" value={cuenta("PENDIENTE")} />
            <Stat label="Pedidos" value={cuenta("PEDIDO")} />
            <Stat label="Por entregar" value={cuenta("LISTO")} />
            <Stat label="Entregados" value={cuenta("ENTREGADO")} sub={cuenta("CADUCADO") ? `${cuenta("CADUCADO")} no recogidos` : undefined} />
          </div>

          <section className="mb-8 rounded-2xl bg-white p-6 shadow-card">
            <h2 className="mb-1 text-xl font-bold uppercase">Tallas</h2>
            <p className="mb-4 text-sm text-ink-600">
              Elegir talla hasta: <strong>{campania.sizeDeadline ? formatDate(campania.sizeDeadline) : "sin fecha"}</strong> · Recoger hasta: <strong>{formatDate(campania.pickupDeadline)}</strong>. Los de «por pedir» entran en el próximo pedido al proveedor desde{" "}
              <Link href="/admin/tienda/a-pedir" className="underline">Productos a pedir</Link>.
            </p>
            <div className="flex flex-wrap gap-3">
              {tallas.map(({ v, pedir, total: t }) => (
                <div key={v.id} className="min-w-24 rounded-xl bg-ink-50 px-4 py-3 text-center">
                  <p className="font-display text-lg font-bold">{talla(v)}</p>
                  <p className="text-sm">{t} socios</p>
                  {pedir > 0 && <p className="text-xs font-semibold text-amber-700">{pedir} por pedir</p>}
                  <p className="text-xs text-ink-500">stock tienda {v.stock}</p>
                </div>
              ))}
            </div>
          </section>

          {admin && (
            <div className="mb-8 space-y-4">
              <div className="flex flex-wrap gap-3">
                <form action={recordarTallasAction}><input type="hidden" name="id" value={campania.id} /><button className={smallBtn} disabled={!cuenta("SIN_TALLA")}>Recordar la talla a quien no la ha elegido ({cuenta("SIN_TALLA")})</button></form>
                <form action={completarRegalosAction}><input type="hidden" name="id" value={campania.id} /><button className={smallBtn}>Asignar a socios al corriente que falten</button></form>
                <form action={caducarRegalosAction}><input type="hidden" name="season" value={season} /><button className={`${smallBtn} bg-brand-700`}>Pasar a la tienda lo no recogido en plazo</button></form>
              </div>
              <Details summary="Editar fechas y textos">
                <form action={editarCampaniaAction} className="grid gap-4 sm:grid-cols-2">
                  <input type="hidden" name="id" value={campania.id} />
                  <Field label="Nombre" name="name"><input id="name" name="name" defaultValue={campania.name} className={inputClass} /></Field>
                  <Field label="Fecha límite para elegir talla" name="sizeDeadline"><input id="sizeDeadline" name="sizeDeadline" type="date" defaultValue={iso(campania.sizeDeadline)} className={inputClass} /></Field>
                  <Field label="Fecha límite de recogida" name="pickupDeadline" hint="Se aplica a todos los que tenían la fecha general"><input id="pickupDeadline" name="pickupDeadline" type="date" defaultValue={iso(campania.pickupDeadline)} className={inputClass} /></Field>
                  <Field label="Plazo para altas tardías (días)" name="lateJoinDays"><input id="lateJoinDays" name="lateJoinDays" type="number" min={7} defaultValue={campania.lateJoinDays} className={inputClass} /></Field>
                  <Field label="Descripción" name="description" className="sm:col-span-2"><textarea id="description" name="description" defaultValue={campania.description ?? ""} className={textareaClass} /></Field>
                  <div className="sm:col-span-2"><button className={smallBtn}>Guardar</button></div>
                </form>
              </Details>
            </div>
          )}

          <div className="mb-4 flex flex-wrap gap-2">
            <Link href={`/admin/regalo?temporada=${season}`} className={cn("rounded-full px-4 py-2 text-sm font-semibold", !filtro ? "bg-ink-950 text-white" : "bg-white shadow-card")}>Todos</Link>
            {(Object.keys(ESTADO_REGALO) as GiftStatus[]).map((s) => (
              <Link key={s} href={`/admin/regalo?temporada=${season}&estado=${s}`} className={cn("rounded-full px-4 py-2 text-sm font-semibold", filtro === s ? "bg-ink-950 text-white" : "bg-white shadow-card")}>
                {ESTADO_REGALO[s].panel} ({cuenta(s)})
              </Link>
            ))}
          </div>
          <Table>
            <thead><tr><th className={th}>Socio</th><th className={th}>Talla</th><th className={th}>Estado</th><th className={th}>Recoger antes del</th><th className={th}></th></tr></thead>
            <tbody>
              {regalos.length === 0 && <tr><td className={`${td} text-center text-ink-500`} colSpan={5}>Nada en esta lista.</td></tr>}
              {regalos.map((g) => (
                <tr key={g.id}>
                  <td className={td}><p className="font-semibold">{g.user.name}</p><p className="text-xs text-ink-500">{g.user.email}</p></td>
                  <td className={td}>{talla(g.variant)}</td>
                  <td className={td}><Estado texto={ESTADO_REGALO[g.status].panel} tono={ESTADO_REGALO[g.status].tono} /></td>
                  <td className={td}>{formatDate(g.deadline)}{g.deadline > campania.pickupDeadline && <span className="block text-xs text-ink-500">plazo de alta tardía</span>}</td>
                  <td className={td}>
                    {g.status === "PENDIENTE" && g.variant && g.variant.stock > 0 && (
                      <form action={regaloDesdeStockAction}>
                        <input type="hidden" name="id" value={g.id} />
                        <button className="text-xs font-bold text-emerald-800 underline">Servir del stock ({g.variant.stock})</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </>
      )}
    </>
  );
}
