import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, CalendarDays, Clock, Gift, LogOut, Package, RefreshCw, Shirt, Ticket, UserRound } from "lucide-react";
import { Container } from "@/components/ui/container";
import { Reveal } from "@/components/ui/reveal";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership, getPlans } from "@/lib/data";
import { logoutAction } from "@/actions/auth";
import { cancelarDomiciliacionAction, domiciliarCuotaAction, pagarCuotaAction } from "@/actions/socios";
import { temporadaDeAlta } from "@/lib/socios";
import { stripeEnabled } from "@/lib/stripe";
import { cancelRegistrationAction } from "@/actions/events";
import { actualizarTallaAction, elegirTallaRegaloAction, pedirCambioTallaAction } from "@/actions/cuenta-tienda";
import { TALLAS } from "@/lib/validators";
import { contactosTienda } from "@/lib/avisos";
import { Estado } from "@/components/shop/estado";
import { ESTADO_PRENDA, ESTADO_REGALO, PRENDA_EN_CLUB, PRENDA_SIN_PEDIR } from "@/lib/estados-tienda";
import { currentSeason, formatDate, formatPrice, sortVariants } from "@/lib/utils";

const talla = (v: { size: string | null; color: string | null } | null) => (v ? [v.color, v.size].filter(Boolean).join(" · ") || "Única" : "");

export const metadata: Metadata = { title: "Mi cuenta" };
export const dynamic = "force-dynamic";

const statusLabel: Record<string, { label: string; tone: "success" | "warning" | "neutral" }> = {
  PENDING: { label: "Pendiente de pago", tone: "warning" },
  PAID: { label: "Pagado", tone: "success" },
  SHIPPED: { label: "Enviado", tone: "success" },
  DELIVERED: { label: "Entregado", tone: "success" },
  CANCELLED: { label: "Cancelado", tone: "neutral" },
  CONFIRMED: { label: "Confirmada", tone: "success" },
};

export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const [membership, history, registrations, orders, plans] = await Promise.all([
    getActiveMembership(user.id),
    prisma.membership.findMany({ where: { userId: user.id }, orderBy: { season: "desc" }, include: { plan: true } }),
    prisma.eventRegistration.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, include: { event: true } }),
    prisma.order.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, include: { items: true } }),
    getPlans(),
  ]);
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const [regalo, ropa, horarios] = await Promise.all([
    prisma.giftAssignment.findFirst({
      where: { userId: user.id },
      orderBy: { campaign: { season: "desc" } },
      include: { variant: true, campaign: { include: { product: { include: { variants: true } } } }, sizeChanges: { where: { status: "PENDIENTE" } } },
    }),
    prisma.orderItem.findMany({
      where: { order: { userId: user.id, status: "PAID" } },
      orderBy: { order: { createdAt: "desc" } },
      include: { variant: { include: { product: { include: { variants: true } } } }, sizeChanges: { where: { status: "PENDIENTE" } } },
    }),
    prisma.pickupSlot.findMany({ where: { date: { gte: hoy } }, orderBy: { date: "asc" }, take: 6 }),
  ]);
  const responsables = await contactosTienda();
  const hayQueRecoger = ropa.some((i) => i.status === "LISTA") || regalo?.status === "LISTO";
  const season = currentSeason();
  const temporadaPago = temporadaDeAlta();
  const pagadaTemporadaPago = history.some((m) => m.season === temporadaPago && m.status === "ACTIVE");
  const nextSeasonPaid = history.some((m) => m.season === season + 1 && m.status === "ACTIVE");
  const ultimoPlan = history[0]?.plan.slug;

  return (
    <Container className="py-12 sm:py-16">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-display text-sm font-semibold uppercase tracking-[0.2em] text-brand-600">Mi cuenta</p>
          <h1 className="text-5xl font-extrabold uppercase">Hola, {user.name.split(" ")[0]}</h1>
        </div>
        <div className="flex gap-2">
          {user.role === "ADMIN" && <ButtonLink href="/admin" variant="dark" size="sm">Panel de administración</ButtonLink>}
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="sm"><LogOut className="size-4" /> Cerrar sesión</Button>
          </form>
        </div>
      </div>

      <div className="mb-8 space-y-3">
        {sp.pago === "socio" && <Alert tone="success">¡Bienvenido al club! Tu cuota de socio se ha registrado correctamente.</Alert>}
        {sp.pago === "renovacion" && <Alert tone="success">Renovación completada. ¡Gracias por seguir un año más!</Alert>}
        {sp.info === "ya-socio" && <Alert>Ya tienes una cuota activa para esta temporada.</Alert>}
        {sp.info === "domiciliada" && <Alert tone="success">Listo: tu cuota se renovará sola cada 1 de enero con tu tarjeta.</Alert>}
        {sp.info === "domiciliacion-cancelada" && <Alert>Renovación automática cancelada. Tu cuota actual sigue en vigor.</Alert>}
        {sp.info === "inscripcion-cancelada" && <Alert>Inscripción cancelada.</Alert>}
        {sp.cancelado && <Alert tone="error">El pago se ha cancelado.</Alert>}
        {sp.error && <Alert tone="error">{sp.error}</Alert>}
        {sp.info === "talla-regalo" && <Alert tone="success">Talla del regalo guardada (también en tu perfil).</Alert>}
        {sp.info === "talla-perfil" && <Alert tone="success">Talla guardada. Es la que usaremos para tu regalo de socio.</Alert>}
        {sp.info === "talla-cambiada" && <Alert tone="success">Talla cambiada.</Alert>}
        {sp.info === "cambio-pedido" && <Alert tone="success">Hemos recibido tu petición de cambio de talla. La tienda la hará si hay stock y te avisaremos por correo.</Alert>}
      </div>

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Carné */}
        <Reveal className="min-w-0 lg:col-span-5">
          <div className="relative overflow-hidden rounded-3xl bg-ink-950 p-7 text-white shadow-glow">
            <div className="absolute inset-0 bg-stripes" aria-hidden />
            <div className="absolute -right-16 -top-16 size-56 rounded-full bg-brand-600/40 blur-2xl" aria-hidden />
            <div className="relative">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-display text-xs font-semibold uppercase tracking-[0.3em] text-brand-400">Club Deportivo Bomberos de Madrid</p>
                  <h2 className="mt-2 text-3xl font-extrabold uppercase leading-none">{membership ? "Carné de socio" : "Sin cuota activa"}</h2>
                </div>
                {membership && <BadgeCheck className="size-8 text-brand-500" />}
              </div>
              <p className="mt-6 text-2xl font-bold">{user.name}</p>
              {membership ? (
                <dl className="mt-4 grid grid-cols-3 gap-4 text-sm">
                  <div><dt className="text-ink-400">Nº socio</dt><dd className="font-display text-2xl font-bold">{membership.memberNumber}</dd></div>
                  <div><dt className="text-ink-400">Temporada</dt><dd className="font-display text-2xl font-bold">{membership.season}</dd></div>
                  <div><dt className="text-ink-400">Modalidad</dt><dd className="font-semibold">{membership.plan.name}</dd></div>
                </dl>
              ) : (
                <p className="mt-3 text-ink-300">Hazte socio para acceder a todas las secciones, descuentos y seguro deportivo.</p>
              )}
              <div className="mt-6 flex flex-wrap gap-2">
                {!membership && !history.length && <ButtonLink href="/socios/alta" size="sm">Hazte socio</ButtonLink>}
                {history.length > 0 && !pagadaTemporadaPago && (
                  <form action={pagarCuotaAction} className="flex flex-wrap items-center gap-2">
                    <select name="planId" defaultValue={plans.find((p) => p.slug === ultimoPlan)?.id ?? plans[0]?.id} className="h-9 rounded-full border border-white/20 bg-ink-900 px-3 text-sm" aria-label="Modalidad">
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} · {formatPrice(p.priceCents)}</option>
                      ))}
                    </select>
                    <Button type="submit" size="sm"><RefreshCw className="size-4" /> Pagar la cuota {temporadaPago}</Button>
                  </form>
                )}
                {nextSeasonPaid && <Badge tone="success">Temporada {season + 1} pagada</Badge>}
              </div>
              {membership && user.stripeSubscriptionId && (
                <div className="mt-4 text-xs text-ink-300">
                  Tu cuota se renueva sola cada 1 de enero con tu tarjeta.
                  <form action={cancelarDomiciliacionAction} className="inline"> <button className="underline hover:text-white">Cancelar la renovación automática</button></form>
                </div>
              )}
              {membership && !user.stripeSubscriptionId && stripeEnabled && (
                <form action={domiciliarCuotaAction} className="mt-4">
                  <button className="text-xs text-ink-300 underline hover:text-white">Renovar automáticamente cada enero con tarjeta</button>
                </form>
              )}
              <p className={`mt-5 inline-flex rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${membership ? "bg-emerald-500/15 text-emerald-300" : "bg-brand-600/20 text-brand-300"}`}>
                {membership ? `Al corriente de la cuota ${membership.season}` : history.length ? `Cuota ${season} pendiente de pago` : "Sin cuota de socio"}
              </p>
              {membership && <p className="mt-2 text-xs text-ink-400">Válido hasta el {formatDate(membership.expiresAt)}</p>}
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-ink-100 p-6">
            <h3 className="mb-3 flex items-center gap-2 text-xl font-bold uppercase"><UserRound className="size-5 text-brand-600" /> Datos personales</h3>
            <dl className="space-y-1 text-sm text-ink-700">
              <div className="flex justify-between"><dt className="text-ink-500">Correo</dt><dd>{user.email}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-500">Teléfono</dt><dd>{user.phone ?? "—"}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-500">Perfil</dt><dd>{user.role === "ADMIN" ? "Administrador" : user.role === "SOCIO" ? "Socio" : "Participante"}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-500">Bombero</dt><dd>{user.isFirefighter ? "Sí" : "No"}</dd></div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink-500">Talla</dt>
                <dd>
                  <form action={actualizarTallaAction} className="flex items-center gap-2">
                    <select name="shirtSize" defaultValue={user.shirtSize ?? ""} className="h-9 rounded-lg border border-ink-200 px-2 text-sm font-semibold" aria-label="Tu talla">
                      <option value="">Sin indicar</option>
                      {TALLAS.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <button className="text-xs font-bold uppercase text-brand-700 underline">Guardar</button>
                  </form>
                </dd>
              </div>
            </dl>
          </div>

          {history.length > 0 && (
            <div className="mt-6 rounded-2xl border border-ink-100 p-6">
              <h3 className="mb-3 text-xl font-bold uppercase">Historial de cuotas</h3>
              <ul className="divide-y divide-ink-100 text-sm">
                {history.map((m) => (
                  <li key={m.id} className="flex items-center justify-between py-2">
                    <span>Temporada {m.season} · {m.plan.name}</span>
                    <span className="flex items-center gap-2">{formatPrice(m.amountCents)} <Badge tone={m.status === "ACTIVE" ? "success" : m.status === "PENDING" ? "warning" : "neutral"}>{m.status === "ACTIVE" ? "Pagada" : m.status === "PENDING" ? "Pendiente" : "Caducada"}</Badge></span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Reveal>

        <div className="min-w-0 space-y-8 lg:col-span-7">
          {regalo && (
            <Reveal className="scroll-mt-24 rounded-2xl border border-ink-100 p-6" id="regalo">
              <h2 className="mb-1 flex items-center gap-2 text-2xl font-bold uppercase"><Gift className="size-5 text-brand-600" /> Mi regalo de socio {regalo.campaign.season}</h2>
              <p className="mb-4 text-ink-600">{regalo.campaign.name}: <strong>{regalo.campaign.product.name}</strong>{regalo.campaign.description ? `. ${regalo.campaign.description}` : ""}</p>
              <div className="flex flex-wrap items-center gap-3">
                <Estado texto={ESTADO_REGALO[regalo.status].cliente} tono={ESTADO_REGALO[regalo.status].tono} />
                {regalo.variant && <span className="text-sm">Talla: <strong>{talla(regalo.variant)}</strong></span>}
                {regalo.sizeChanges[0] && <Estado texto="Cambio de talla pendiente" tono="ambar" />}
              </div>
              {regalo.status === "ENTREGADO" && regalo.deliveredAt && (
                <p className="mt-3 text-sm text-emerald-800">
                  Recogido el {formatDate(regalo.deliveredAt, { day: "numeric", month: "long", year: "numeric" })}{regalo.pickedUpBy ? ` por ${regalo.pickedUpBy}` : ""}.
                </p>
              )}
              {["SIN_TALLA", "PENDIENTE", "PEDIDO", "LISTO"].includes(regalo.status) && (
                <p className="mt-3 text-sm text-ink-600">
                  {regalo.status === "SIN_TALLA" && regalo.campaign.sizeDeadline ? `Elige tu talla antes del ${formatDate(regalo.campaign.sizeDeadline)}. ` : ""}
                  Recógelo antes del <strong>{formatDate(regalo.deadline)}</strong>: después pasará a la tienda del club.
                </p>
              )}
              {["SIN_TALLA", "PENDIENTE", "LISTO", "ENTREGADO"].includes(regalo.status) && regalo.campaign.product.variants.length > 1 && (
                <form action={elegirTallaRegaloAction} className="mt-4 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={regalo.id} />
                  <select name="variantId" defaultValue={regalo.variantId ?? ""} required className="h-11 rounded-xl border border-ink-200 px-3 font-semibold" aria-label="Talla del regalo">
                    <option value="" disabled>Elige talla…</option>
                    {sortVariants(regalo.campaign.product.variants).map((v) => <option key={v.id} value={v.id}>{talla(v)}</option>)}
                  </select>
                  <Button type="submit" size="sm" variant={regalo.status === "SIN_TALLA" ? "primary" : "outline"}>
                    {regalo.status === "SIN_TALLA" ? "Guardar mi talla" : regalo.status === "PENDIENTE" ? "Cambiar talla" : "Pedir cambio de talla"}
                  </Button>
                </form>
              )}
            </Reveal>
          )}

          {ropa.length > 0 && (
            <Reveal className="scroll-mt-24 rounded-2xl border border-ink-100 p-6" id="ropa">
              <h2 className="mb-4 flex items-center gap-2 text-2xl font-bold uppercase"><Shirt className="size-5 text-brand-600" /> Mi ropa</h2>
              <ul className="divide-y divide-ink-100">
                {ropa.map((i) => {
                  const cambiable = (PRENDA_SIN_PEDIR.includes(i.status) || PRENDA_EN_CLUB.includes(i.status)) && i.variant.product.variants.length > 1;
                  return (
                    <li key={i.id} className="py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">{i.quantity} × {i.productName} <span className="font-normal text-ink-500">· {i.variantLabel}</span></span>
                        <Estado texto={ESTADO_PRENDA[i.status].cliente} tono={ESTADO_PRENDA[i.status].tono} />
                      </div>
                      {i.status === "RECHAZADA" && i.rejectReason && <p className="mt-1 text-sm text-ink-500">Motivo: {i.rejectReason}. Te devolvimos {formatPrice(i.refundedCents)}.</p>}
                      {i.status === "ENTREGADA" && i.deliveredAt && (
                        <p className="mt-1 text-sm text-emerald-800">Recogida el {formatDate(i.deliveredAt, { day: "numeric", month: "long" })}{i.pickedUpBy ? ` por ${i.pickedUpBy}` : ""}.</p>
                      )}
                      {i.sizeChanges[0] && <p className="mt-1 text-sm text-amber-800">Has pedido cambio de talla: la tienda lo hará si hay stock.</p>}
                      {cambiable && !i.sizeChanges[0] && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-sm font-semibold text-brand-700">Cambiar de talla</summary>
                          <form action={pedirCambioTallaAction} className="mt-2 flex flex-wrap items-center gap-2">
                            <input type="hidden" name="id" value={i.id} />
                            <select name="variantId" required defaultValue="" className="h-10 rounded-xl border border-ink-200 px-3 text-sm font-semibold" aria-label="Talla nueva">
                              <option value="" disabled>Talla nueva…</option>
                              {sortVariants(i.variant.product.variants).filter((v) => v.id !== i.variantId).map((v) => <option key={v.id} value={v.id}>{talla(v)}</option>)}
                            </select>
                            <Button type="submit" size="sm" variant="outline">{PRENDA_SIN_PEDIR.includes(i.status) ? "Cambiar" : "Pedir el cambio"}</Button>
                          </form>
                          {PRENDA_EN_CLUB.includes(i.status) && <p className="mt-1 text-xs text-ink-500">Se hace si hay stock de la talla nueva{i.status === "ENTREGADA" ? ", al devolver la prenda en el club" : ""}.</p>}
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Reveal>
          )}

          {hayQueRecoger && (
            <Reveal className="rounded-2xl bg-ink-950 p-6 text-white">
              <h2 className="mb-3 flex items-center gap-2 text-2xl font-bold uppercase"><Clock className="size-5 text-brand-500" /> Cuándo recogerlo</h2>
              {horarios.length > 0 && (
                <ul className="space-y-1.5 text-sm">
                  {horarios.map((h) => (
                    <li key={h.id}><span className="font-semibold capitalize">{formatDate(h.date, { weekday: "long", day: "numeric", month: "long" })}</span>, de {h.startTime} a {h.endTime} · <span className="text-ink-300">{h.place}</span></li>
                  ))}
                </ul>
              )}
              {responsables.length > 0 && (
                <>
                  <p className={`${horarios.length ? "mt-5" : ""} mb-2 text-sm text-ink-300`}>Escribe a cualquiera de los responsables de tienda para quedar:</p>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {responsables.map((r) => {
                      const tel = r.shopContactPhone?.replace(/[^\d+]/g, "");
                      return (
                        <li key={r.id} className="rounded-xl bg-white/5 p-3 text-sm">
                          <p className="font-semibold">{r.name}</p>
                          {r.shopContactPhone && (
                            <p className="mt-0.5 flex flex-wrap gap-x-3">
                              <a href={`tel:${tel}`} className="text-brand-400 underline">{r.shopContactPhone}</a>
                              <a href={`https://wa.me/${tel?.replace(/^\+/, "").replace(/^(?=[67]\d{8}$)/, "34")}`} className="text-brand-400 underline" target="_blank" rel="noopener noreferrer">WhatsApp</a>
                            </p>
                          )}
                          {r.shopContactNote && <p className="text-xs text-ink-400">{r.shopContactNote}</p>}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              {horarios.length === 0 && responsables.length === 0 && <p className="text-ink-300">El club publicará pronto cómo y cuándo recogerlo. Te avisaremos por correo.</p>}
            </Reveal>
          )}
          <Reveal className="rounded-2xl border border-ink-100 p-6" delay={0.1}>
            <h2 className="mb-4 flex items-center gap-2 text-2xl font-bold uppercase"><Ticket className="size-5 text-brand-600" /> Mis inscripciones</h2>
            {registrations.length === 0 ? (
              <p className="text-ink-500">Todavía no te has inscrito en ningún evento. <Link href="/eventos" className="text-brand-600 underline">Ver eventos</Link></p>
            ) : (
              <ul className="divide-y divide-ink-100">
                {registrations.map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <Link href={`/${r.event.slug}`} className="font-semibold hover:text-brand-600">{r.event.title}</Link>
                      <p className="flex items-center gap-1 text-sm text-ink-500"><CalendarDays className="size-3.5" /> {formatDate(r.event.startsAt, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge tone={statusLabel[r.status]?.tone ?? "neutral"}>{statusLabel[r.status]?.label ?? r.status}</Badge>
                      {r.status !== "CANCELLED" && r.event.startsAt > new Date() && (
                        <form action={cancelRegistrationAction}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className="text-xs text-ink-500 underline hover:text-brand-600">Cancelar</button>
                        </form>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Reveal>

          <Reveal className="rounded-2xl border border-ink-100 p-6" delay={0.2}>
            <h2 className="mb-4 flex items-center gap-2 text-2xl font-bold uppercase"><Package className="size-5 text-brand-600" /> Mis pedidos</h2>
            {orders.length === 0 ? (
              <p className="text-ink-500">Aún no has realizado ningún pedido. <Link href="/tienda" className="text-brand-600 underline">Ir a la tienda</Link></p>
            ) : (
              <ul className="divide-y divide-ink-100">
                {orders.map((o) => (
                  <li key={o.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <Link href={`/tienda/pedido/${o.id}`} className="font-semibold hover:text-brand-600">Pedido {o.id.slice(-8).toUpperCase()}</Link>
                      <p className="text-sm text-ink-500">{formatDate(o.createdAt)} · {o.items.reduce((n, i) => n + i.quantity, 0)} artículos · {o.shippingMethod === "envio" ? "Envío" : "Recogida"}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-display text-xl font-bold">{formatPrice(o.totalCents)}</span>
                      <Badge tone={statusLabel[o.status]?.tone ?? "neutral"}>{statusLabel[o.status]?.label ?? o.status}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Reveal>
        </div>
      </div>
    </Container>
  );
}
