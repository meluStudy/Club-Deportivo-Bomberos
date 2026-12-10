import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isAdmin, requireStaff } from "@/lib/auth";
import { AdminHeader, Details, smallBtn } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Field, inputClass, textareaClass } from "@/components/ui/form";
import { ImageField } from "@/components/admin/image-field";
import { updateSectionAction } from "@/actions/admin";
import { parseJson } from "@/lib/utils";

type Seccion = Awaited<ReturnType<typeof prisma.section.findMany>>[number];

export default async function AdminSecciones() {
  const staff = await requireStaff();
  const admin = isAdmin(staff);
  if (!admin && !staff.managedSectionId) redirect("/admin");
  const secciones = await prisma.section.findMany({
    where: admin ? {} : { id: staff.managedSectionId! },
    orderBy: { order: "asc" },
    include: { managers: { select: { name: true } } },
  });

  return (
    <>
      <AdminHeader
        title={admin ? "Secciones" : "Mi sección"}
        description={
          admin
            ? "La página de cada sección. Cada responsable puede editar la suya desde su cuenta."
            : "Lo que se ve en la página de tu sección: presentación, horarios, lugares y contacto. Los eventos y las noticias se crean en sus apartados."
        }
      />
      {admin ? (
        <div className="space-y-4">
          {secciones.map((s) => (
            <Details key={s.id} summary={`${s.name}${s.active ? "" : " (oculta)"} · ${s.managers.map((m) => m.name).join(", ") || "sin responsable con cuenta"}`}>
              <FormSeccion seccion={s} admin />
            </Details>
          ))}
        </div>
      ) : (
        secciones[0] && (
          <section className="rounded-2xl bg-white p-6 shadow-card">
            <FormSeccion seccion={secciones[0]} admin={false} />
          </section>
        )
      )}
    </>
  );
}

function FormSeccion({ seccion, admin }: { seccion: Seccion; admin: boolean }) {
  const horarios = parseJson<{ day: string; time: string; place: string }[]>(seccion.schedule, [])
    .map((h) => [h.day, h.time, h.place].join(" | "))
    .join("\n");
  return (
    <form action={updateSectionAction} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="id" value={seccion.id} />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Link href={`/secciones/${seccion.slug}`} target="_blank" className="text-sm font-semibold text-brand-700 underline">Ver la página de la sección</Link>
        {!seccion.active && <Badge tone="neutral">Oculta en la web</Badge>}
      </div>
      {admin && (
        <Field label="Nombre" name="name"><input id={`name-${seccion.id}`} name="name" defaultValue={seccion.name} className={inputClass} /></Field>
      )}
      <Field label="Frase de presentación" name="tagline" className={admin ? "" : "sm:col-span-2"}>
        <input id={`tagline-${seccion.id}`} name="tagline" defaultValue={seccion.tagline} maxLength={160} className={inputClass} />
      </Field>
      <Field label="Presentación (## títulos, **negrita**, listas con -)" name="description" className="sm:col-span-2">
        <textarea id={`description-${seccion.id}`} name="description" defaultValue={seccion.description} className={`${textareaClass} min-h-56`} />
      </Field>
      <Field label="Horarios y lugares (uno por línea: Día | Hora | Lugar)" name="schedule" className="sm:col-span-2" hint="Ejemplo: Martes | 19:00 - 20:30 | Pista de Vallehermoso">
        <textarea id={`schedule-${seccion.id}`} name="schedule" defaultValue={horarios} className={textareaClass} placeholder={"Martes | 19:00 - 20:30 | Pista de Vallehermoso\nSábado | 09:00 | Casa de Campo"} />
      </Field>
      <Field label="Responsables o equipo técnico" name="coach"><input id={`coach-${seccion.id}`} name="coach" defaultValue={seccion.coach ?? ""} className={inputClass} /></Field>
      <Field label="Correo de contacto de la sección (opcional)" name="contactEmail">
        <input id={`contactEmail-${seccion.id}`} name="contactEmail" type="email" defaultValue={seccion.contactEmail ?? ""} className={inputClass} />
      </Field>
      <ImageField name="image" label="Imagen de la sección" defaultValue={seccion.coverImage} aspect="aspect-[3/4]" />
      {admin && (
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" name="active" defaultChecked={seccion.active} className="size-5 accent-brand-600" /> Mostrar en la web
        </label>
      )}
      <div className="sm:col-span-2"><button className={`${smallBtn} h-11 px-5`}>Guardar la sección</button></div>
    </form>
  );
}
