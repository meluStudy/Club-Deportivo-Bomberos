import { prisma } from "@/lib/prisma";
import { requireTienda } from "@/lib/auth";
import { AdminHeader, Table, th, td, smallBtn } from "@/components/admin/ui";
import { Alert, Field, inputClass } from "@/components/ui/form";
import { borrarHorarioAction, crearHorarioAction } from "@/actions/tienda";
import { site } from "@/lib/site";
import { formatDate } from "@/lib/utils";

export default async function Horarios({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTienda();
  const sp = await searchParams;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const horarios = await prisma.pickupSlot.findMany({ where: { date: { gte: hoy } }, orderBy: [{ date: "asc" }, { startTime: "asc" }] });

  return (
    <>
      <AdminHeader title="Horarios de recogida" description="Días y horas en que se puede pasar por el club a recoger ropa o el regalo anual. Se muestran en la cuenta de cada socio y en los correos de aviso." />
      {sp.error && <div className="mb-6"><Alert tone="error">{sp.error}</Alert></div>}
      {sp.creados && <div className="mb-6"><Alert tone="success">{sp.creados === "1" ? "Horario añadido." : `${sp.creados} horarios añadidos.`}</Alert></div>}

      <form action={crearHorarioAction} className="mb-8 grid gap-4 rounded-2xl bg-white p-6 shadow-card sm:grid-cols-2 lg:grid-cols-6">
        <Field label="Día" name="date" className="lg:col-span-1"><input id="date" name="date" type="date" required className={inputClass} /></Field>
        <Field label="Desde" name="startTime"><input id="startTime" name="startTime" type="time" required defaultValue="18:00" className={inputClass} /></Field>
        <Field label="Hasta" name="endTime"><input id="endTime" name="endTime" type="time" required defaultValue="20:00" className={inputClass} /></Field>
        <Field label="Lugar" name="place" className="sm:col-span-2 lg:col-span-2"><input id="place" name="place" required defaultValue={site.address.line} className={inputClass} /></Field>
        <Field label="Repetir" name="semanas" hint="El mismo día de la semana">
          <select id="semanas" name="semanas" className={inputClass} defaultValue="1">
            {[1, 2, 3, 4, 6, 8, 12].map((n) => <option key={n} value={n}>{n === 1 ? "Solo ese día" : `${n} semanas`}</option>)}
          </select>
        </Field>
        <Field label="Nota (opcional)" name="notes" className="sm:col-span-2 lg:col-span-5"><input id="notes" name="notes" placeholder="Por ejemplo: preguntar en la entrada del parque" className={inputClass} /></Field>
        <div className="flex items-end"><button className={`${smallBtn} h-11 w-full px-5`}>Añadir</button></div>
      </form>

      <Table>
        <thead><tr><th className={th}>Día</th><th className={th}>Horario</th><th className={th}>Lugar</th><th className={th}>Nota</th><th className={th}></th></tr></thead>
        <tbody>
          {horarios.length === 0 && <tr><td className={`${td} text-center text-ink-500`} colSpan={5}>No hay horarios próximos. Añade al menos uno para que la gente sepa cuándo pasar.</td></tr>}
          {horarios.map((h) => (
            <tr key={h.id}>
              <td className={`${td} font-semibold capitalize`}>{formatDate(h.date, { weekday: "long", day: "numeric", month: "long" })}</td>
              <td className={td}>{h.startTime} – {h.endTime}</td>
              <td className={td}>{h.place}</td>
              <td className={td}>{h.notes ?? "—"}</td>
              <td className={td}>
                <form action={borrarHorarioAction}><input type="hidden" name="id" value={h.id} /><button className="text-xs font-semibold text-brand-700 underline">Quitar</button></form>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
