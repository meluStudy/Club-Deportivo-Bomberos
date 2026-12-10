import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { MailWarning, Send } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { AdminHeader, Details, Stat, Table, th, td, smallBtn, smallInput } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Alert, Field, inputClass } from "@/components/ui/form";
import { ExportButton } from "@/components/admin/export-button";
import { enviarAvisosRenovacionAction, sociosPendientesDeRenovar } from "@/actions/renewals";
import {
  crearSocioAction,
  desmarcarAlCorrienteAction,
  enviarInvitacionesAction,
  importarSociosAction,
  marcarAlCorrienteAction,
  reenviarBienvenidaAction,
} from "@/actions/socios";
import { mailConfigurado } from "@/lib/mail";
import { site } from "@/lib/site";
import { cn, currentSeason, formatDate } from "@/lib/utils";

const METODO: Record<string, string> = { tarjeta: "tarjeta", transferencia: "transferencia", importacion: "lista importada" };

export default async function AdminMembers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  await requireAdmin();
  const season = Number(sp.temporada) || currentSeason();
  const q = (sp.q ?? "").trim();
  const estado = sp.estado === "al-corriente" || sp.estado === "pendiente" ? sp.estado : undefined;

  const busqueda: Prisma.UserWhereInput = q
    ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { dni: { contains: q, mode: "insensitive" } }] }
    : {};
  // Socios de esta temporada y de la anterior (los que aún no han pagado esta), más quien tenga perfil de socio
  const [usuarios, plans, seasons, alCorriente, conTarjeta, invitacionesPendientes] = await Promise.all([
    prisma.user.findMany({
      where: { AND: [{ OR: [{ memberships: { some: { season: { in: [season, season - 1] } } } }, { role: "SOCIO" }] }, busqueda] },
      include: { memberships: { where: { season: { in: [season, season - 1] } }, include: { plan: true }, orderBy: { season: "desc" } } },
      orderBy: { name: "asc" },
      take: 2000,
    }),
    prisma.membershipPlan.findMany({ orderBy: { priceCents: "desc" } }),
    prisma.membership.findMany({ distinct: ["season"], select: { season: true }, orderBy: { season: "desc" } }),
    prisma.membership.count({ where: { season, status: "ACTIVE" } }),
    prisma.user.count({ where: { stripeSubscriptionId: { not: null } } }),
    prisma.user.count({ where: { invitePending: true } }),
  ]);
  const filas = usuarios
    .map((u) => {
      const actual = u.memberships.find((m) => m.season === season);
      return { u, actual, referencia: actual ?? u.memberships[0], alDia: actual?.status === "ACTIVE" };
    })
    .filter((f) => (estado === "al-corriente" ? f.alDia : estado === "pendiente" ? !f.alDia : true));
  const pendientes = usuarios.filter((u) => u.memberships.find((m) => m.season === season)?.status !== "ACTIVE").length;
  const temporadas = [...new Set([currentSeason() + 1, currentSeason(), ...seasons.map((s) => s.season)])].sort((a, b) => b - a);
  const pendientesRenovar = await sociosPendientesDeRenovar(season);
  const sinAvisar = pendientesRenovar.filter((m) => !m.renewalReminderAt).length;
  const enlace = (extra: Record<string, string | undefined>) =>
    `/admin/socios?${new URLSearchParams(Object.entries({ temporada: String(season), q: q || undefined, estado, ...extra }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <>
      <AdminHeader
        title="Socios"
        description="Quién está al corriente de la cuota en cada temporada. Las cuotas pagadas por transferencia las marca un administrador; las de tarjeta se marcan solas."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {temporadas.map((s) => (
              <Link key={s} href={`/admin/socios?temporada=${s}`} className={`rounded-full px-4 py-2 text-sm font-bold ${s === season ? "bg-brand-600 text-white" : "bg-white text-ink-700"}`}>{s}</Link>
            ))}
            <ExportButton href={`/api/export/socios?temporada=${season}`}>Descargar para Excel</ExportButton>
          </div>
        }
      />

      <div className="mb-6 space-y-3">
        {sp.error && <Alert tone="error">{sp.error}</Alert>}
        {sp.marcado && <Alert tone="success">Cuota marcada como pagada. Si hay regalo anual, ya tiene el suyo.</Alert>}
        {sp.desmarcado && <Alert>Cuota desmarcada: vuelve a estar pendiente.</Alert>}
        {sp.creado === "1" && <Alert tone="success">Socio creado.</Alert>}
        {sp.existente === "1" && <Alert>Ya había una cuenta con ese correo: se ha usado esa.</Alert>}
        {sp.importados && (
          <Alert tone={sp.errores && sp.errores !== "0" ? "info" : "success"}>
            Importación terminada: {sp.importados} socios al corriente ({sp.creados} cuentas nuevas, {sp.actualizados} ya existentes).
            {sp.errores && sp.errores !== "0" && <> Filas con problemas: {sp.errores}. {sp.detalle}</>}
          </Alert>
        )}
        {sp.invitaciones && <Alert tone="success">Enviados {sp.invitaciones} correos de bienvenida. Quedan {sp.quedan}.</Alert>}
        {sp.reenviado && <Alert tone="success">Correo de bienvenida reenviado.</Alert>}
        {sp.avisos && <Alert tone="success">Avisos de renovación enviados: {sp.avisos} de {sp.total}.</Alert>}
        {!mailConfigurado() && (
          <Alert>
            <MailWarning className="mr-1 inline size-4" /> No hay proveedor de correo configurado: los correos se registran en «Correos» pero no salen.
          </Alert>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link href={enlace({ estado: "al-corriente" })}><Stat label={`Al corriente ${season}`} value={alCorriente} accent /></Link>
        <Link href={enlace({ estado: "pendiente" })}><Stat label="Pendientes de pago" value={pendientes} sub={`socios de ${season - 1} o ${season}`} /></Link>
        <Stat label="Renovación con tarjeta" value={conTarjeta} sub="se cobran solos cada 1 de enero" />
        <Stat label="Bienvenidas por enviar" value={invitacionesPendientes} />
      </div>

      <div className="mt-8 space-y-4">
        <Details summary="Importar la lista de socios al corriente (CSV)">
          <form action={importarSociosAction} className="grid gap-4 sm:grid-cols-2">
            <p className="text-sm text-ink-600 sm:col-span-2">
              Guarda la lista de Excel como «CSV (delimitado por punto y coma)». Columnas reconocidas: nombre, apellidos, email, dni, teléfono, fecha de nacimiento,
              número de socio, modalidad, bombero, talla y perfil. Solo son obligatorias <strong>nombre</strong> y <strong>email</strong>. En «perfil» se puede
              poner <em>administrador</em>, <em>tienda</em> y/o la sección que dirige (por ejemplo «tienda, montaña»).{" "}
              <a href="/plantillas/plantilla-socios.csv" className="font-semibold text-brand-700 underline" download>Descargar plantilla</a>. Si ya existe la cuenta, se actualizan sus datos; si no, se crea.
            </p>
            <Field label="Archivo CSV" name="archivo"><input id="archivo" name="archivo" type="file" accept=".csv,text/csv" required className={`${inputClass} pt-2`} /></Field>
            <Field label="Temporada que tienen pagada" name="season"><input id="season" name="season" type="number" defaultValue={season} required className={inputClass} /></Field>
            <Field label="Modalidad si no viene en el archivo" name="planId">
              <select id="planId" name="planId" className={inputClass}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            </Field>
            <label className="flex items-center gap-2 self-end pb-3 text-sm">
              <input type="checkbox" name="invitar" defaultChecked className="size-5 accent-brand-600" /> Enviar a las cuentas nuevas el correo para crear su contraseña
            </label>
            <div className="sm:col-span-2">
              <button className={`${smallBtn} h-11 px-5`}>Importar</button>
              <p className="mt-2 text-xs text-ink-500">Los correos de bienvenida salen por tandas (la tarea diaria envía hasta 150 al día, o puedes enviarlos tú abajo).</p>
            </div>
          </form>
        </Details>

        <Details summary="Añadir un socio a mano">
          <form action={crearSocioAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <input type="hidden" name="season" value={season} />
            <Field label="Nombre y apellidos" name="name"><input id="m-name" name="name" required className={inputClass} /></Field>
            <Field label="Correo" name="email"><input id="m-email" name="email" type="email" required className={inputClass} /></Field>
            <Field label="Teléfono" name="phone"><input id="m-phone" name="phone" className={inputClass} /></Field>
            <Field label="DNI" name="dni"><input id="m-dni" name="dni" className={inputClass} /></Field>
            <Field label="Modalidad" name="planId">
              <select id="m-plan" name="planId" className={inputClass}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            </Field>
            <div className="flex flex-col justify-end gap-2 pb-1 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" name="isFirefighter" className="size-4 accent-brand-600" /> Bombero</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="alCorriente" defaultChecked className="size-4 accent-brand-600" /> Al corriente en {season}</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="invitar" defaultChecked className="size-4 accent-brand-600" /> Enviarle el correo de bienvenida</label>
            </div>
            <div className="lg:col-span-3"><button className={smallBtn}>Añadir socio</button></div>
          </form>
        </Details>

        <section className="rounded-2xl bg-white p-6 shadow-card">
          <h2 className="mb-1 text-xl font-bold uppercase">Enlace de alta para socios nuevos</h2>
          <p className="mb-3 text-sm text-ink-600">Pásalo a quien quiera hacerse socio: rellena sus datos, paga la cuota con tarjeta y queda al corriente. Se renueva sola cada 1 de enero.</p>
          <code className="block break-all rounded-xl bg-ink-50 px-4 py-3 text-sm font-semibold">{site.url}/socios/alta</code>
        </section>

        {invitacionesPendientes > 0 && (
          <form action={enviarInvitacionesAction} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-6 shadow-card">
            <p className="flex-1 text-sm text-ink-700"><strong>{invitacionesPendientes}</strong> cuentas importadas esperan su correo de bienvenida.</p>
            <button className={smallBtn}>Enviar los siguientes 40</button>
          </form>
        )}

        <Details summary={`Avisos de renovación a socios de ${season} sin pagar ${season + 1} (${pendientesRenovar.length})`}>
          <p className="mb-4 text-sm text-ink-600">
            <Send className="mr-1 inline size-4 text-brand-600" /> Correo para recordar que paguen la temporada {season + 1}. Quien tiene la renovación con tarjeta no lo necesita: se cobra sola.
            {sinAvisar < pendientesRenovar.length && ` Ya avisados: ${pendientesRenovar.length - sinAvisar}.`}
          </p>
          <form action={enviarAvisosRenovacionAction} className="flex flex-wrap items-center gap-4">
            <input type="hidden" name="temporada" value={season} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="soloSinAviso" defaultChecked className="size-4 accent-brand-600" /> Solo a quien no haya recibido aviso</label>
            <button className={smallBtn} disabled={pendientesRenovar.length === 0}>Enviar avisos</button>
          </form>
        </Details>
      </div>

      <form className="mb-4 mt-8 flex flex-wrap gap-2" action="/admin/socios">
        <input type="hidden" name="temporada" value={season} />
        {estado && <input type="hidden" name="estado" value={estado} />}
        <input name="q" defaultValue={q} placeholder="Buscar por nombre, correo o DNI" className={`${smallInput} h-11 min-w-64 flex-1`} aria-label="Buscar socio" />
        <button className={`${smallBtn} h-11 px-5`}>Buscar</button>
        {(["al-corriente", "pendiente"] as const).map((e) => (
          <Link key={e} href={enlace({ estado: estado === e ? undefined : e })} className={cn("self-center rounded-full px-4 py-2 text-sm font-semibold", estado === e ? "bg-ink-950 text-white" : "bg-white shadow-card")}>
            {e === "al-corriente" ? "Al corriente" : "Pendientes"}
          </Link>
        ))}
      </form>

      <Table>
        <thead><tr><th className={th}>Nº</th><th className={th}>Socio</th><th className={th}>Contacto</th><th className={th}>Cuota {season}</th><th className={th}>Acción</th></tr></thead>
        <tbody>
          {filas.length === 0 && <tr><td className={`${td} text-center text-ink-500`} colSpan={5}>No hay socios con este filtro.</td></tr>}
          {filas.map(({ u, actual, referencia, alDia }) => (
            <tr key={u.id}>
              <td className={td}><strong>{referencia?.memberNumber ?? "—"}</strong></td>
              <td className={td}>
                {u.name}
                {u.isFirefighter && <Badge tone="soft" className="ml-2">Bombero</Badge>}
                {u.stripeSubscriptionId && <Badge tone="dark" className="ml-2">Renueva con tarjeta</Badge>}
                {u.invitePending && <span className="block text-xs text-amber-700">Bienvenida pendiente de enviar</span>}
              </td>
              <td className={td}><span className="block">{u.email}</span><span className="text-ink-500">{[u.phone, u.dni, u.shirtSize && `talla ${u.shirtSize}`].filter(Boolean).join(" · ")}</span></td>
              <td className={td}>
                {alDia ? (
                  <>
                    <Badge tone="success">Al corriente</Badge>
                    <span className="mt-1 block text-xs text-ink-500">{actual!.plan.name} · {METODO[actual!.paymentMethod ?? ""] ?? "pagada"}{actual!.paidAt ? ` · ${formatDate(actual!.paidAt)}` : ""}</span>
                  </>
                ) : (
                  <Badge tone="warning">Pendiente</Badge>
                )}
              </td>
              <td className={td}>
                {!alDia ? (
                  <form action={marcarAlCorrienteAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="userId" value={u.id} /><input type="hidden" name="season" value={season} /><input type="hidden" name="q" value={q} /><input type="hidden" name="estado" value={estado ?? ""} />
                    <select name="planId" defaultValue={referencia?.planId ?? plans[0]?.id} className={smallInput} aria-label="Modalidad">
                      {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <button className={smallBtn}>Marcar pagada</button>
                  </form>
                ) : actual!.paymentMethod !== "tarjeta" ? (
                  <form action={desmarcarAlCorrienteAction}>
                    <input type="hidden" name="membershipId" value={actual!.id} /><input type="hidden" name="q" value={q} /><input type="hidden" name="estado" value={estado ?? ""} />
                    <button className="text-xs text-ink-500 underline">Desmarcar</button>
                  </form>
                ) : null}
                {(u.invitedAt || u.invitePending) && (
                  <form action={reenviarBienvenidaAction} className="mt-1">
                    <input type="hidden" name="userId" value={u.id} /><input type="hidden" name="season" value={season} /><input type="hidden" name="q" value={q} />
                    <button className="text-xs text-ink-500 underline">{u.invitedAt ? "Reenviar bienvenida" : "Enviar bienvenida ya"}</button>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
