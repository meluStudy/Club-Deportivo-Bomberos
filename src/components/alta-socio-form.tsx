"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { altaSocioAction } from "@/actions/socios";
import { Button } from "@/components/ui/button";
import { Alert, Field, inputClass } from "@/components/ui/form";
import { cn, formatPrice } from "@/lib/utils";

type Plan = { id: string; slug: string; name: string; description: string; priceCents: number; gastosCents: number };
const TALLAS = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];

/** Formulario de alta de socio: datos de la cuenta (si no la tiene), datos de socio y modalidad. */
export function AltaSocioForm({
  planes,
  planInicial,
  usuario,
  temporada,
  conTarjetaRecurrente,
}: {
  planes: Plan[];
  planInicial?: string;
  usuario: { name: string; email: string; dni: string | null; phone: string | null; birthDate: string | null; shirtSize: string | null; isFirefighter: boolean } | null;
  temporada: number;
  conTarjetaRecurrente: boolean;
}) {
  const [state, action, pending] = useActionState(altaSocioAction, {});
  const [planId, setPlanId] = useState(planes.find((p) => p.slug === planInicial)?.id ?? planes[0]?.id);
  const plan = planes.find((p) => p.id === planId);
  const err = (k: string) => state.errors?.[k];

  return (
    <form action={action} className="grid gap-10 lg:grid-cols-12">
      <div className="min-w-0 space-y-8 lg:col-span-7">
        <section className="rounded-2xl border border-ink-100 p-6">
          <h2 className="mb-4 text-2xl font-bold uppercase">Modalidad</h2>
          <div className="grid gap-3">
            {planes.map((p) => (
              <label key={p.id} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border-2 p-4 transition", planId === p.id ? "border-brand-600 bg-brand-50" : "border-ink-200 hover:border-ink-400")}>
                <input type="radio" name="planId" value={p.id} checked={planId === p.id} onChange={() => setPlanId(p.id)} className="mt-1 size-5 accent-brand-600" />
                <span className="flex-1">
                  <span className="flex flex-wrap justify-between gap-2 font-semibold"><span>{p.name}</span><span>{formatPrice(p.priceCents)} / año</span></span>
                  <span className="text-sm text-ink-600">{p.description}</span>
                </span>
              </label>
            ))}
          </div>
          {err("planId") && <p className="mt-2 text-sm text-brand-700">{err("planId")![0]}</p>}
        </section>

        {!usuario && (
          <section className="rounded-2xl border border-ink-100 p-6">
            <h2 className="mb-1 text-2xl font-bold uppercase">Tu cuenta</h2>
            <p className="mb-5 text-sm text-ink-600">
              ¿Ya tienes cuenta? <Link href="/login?next=/socios/alta" className="font-semibold text-brand-600 underline">Inicia sesión</Link> y vuelve a este enlace.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nombre y apellidos" name="name" error={err("name")} className="min-w-0 sm:col-span-2">
                <input id="name" name="name" autoComplete="name" required className={inputClass} />
              </Field>
              <Field label="Correo electrónico" name="email" error={err("email")} className="min-w-0 sm:col-span-2">
                <input id="email" name="email" type="email" autoComplete="email" required className={inputClass} />
              </Field>
              <Field label="Contraseña" name="password" error={err("password")}>
                <input id="password" name="password" type="password" autoComplete="new-password" required className={inputClass} />
              </Field>
              <Field label="Repite la contraseña" name="confirmPassword" error={err("confirmPassword")}>
                <input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required className={inputClass} />
              </Field>
            </div>
          </section>
        )}

        <section className="rounded-2xl border border-ink-100 p-6">
          <h2 className="mb-5 text-2xl font-bold uppercase">Datos de socio</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="DNI o NIE" name="dni" error={err("dni")}>
              <input id="dni" name="dni" defaultValue={usuario?.dni ?? ""} required className={inputClass} />
            </Field>
            <Field label="Teléfono" name="phone" error={err("phone")}>
              <input id="phone" name="phone" type="tel" autoComplete="tel" defaultValue={usuario?.phone ?? ""} required className={inputClass} />
            </Field>
            <Field label="Fecha de nacimiento" name="birthDate" error={err("birthDate")}>
              <input id="birthDate" name="birthDate" type="date" defaultValue={usuario?.birthDate ?? ""} required className={inputClass} />
            </Field>
            <Field label="Talla de camiseta" name="shirtSize" hint="Para preparar tu regalo de socio">
              <select id="shirtSize" name="shirtSize" defaultValue={usuario?.shirtSize ?? ""} className={inputClass}>
                <option value="">Sin indicar</option>
                {TALLAS.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="isFirefighter" defaultChecked={usuario?.isFirefighter} className="size-5 accent-brand-600" /> Soy bombero del Ayuntamiento de Madrid
            </label>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="acceptTerms" required className="mt-0.5 size-5 accent-brand-600" />
              <span>
                Acepto los <Link href="/legal/terminos" className="underline">términos</Link>, la <Link href="/legal/privacidad" className="underline">política de privacidad</Link> y los{" "}
                <Link href="/legal/estatutos" className="underline">estatutos del club</Link>.
              </span>
            </label>
            {err("acceptTerms") && <p className="text-sm text-brand-700 sm:col-span-2">{err("acceptTerms")![0]}</p>}
          </div>
        </section>
      </div>

      <aside className="min-w-0 lg:col-span-5">
        <div className="sticky top-24 rounded-2xl bg-ink-950 p-6 text-white">
          <h2 className="mb-4 text-2xl font-bold uppercase">Resumen</h2>
          {plan && (
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-ink-300">Cuota {temporada} · {plan.name}</dt><dd>{formatPrice(plan.priceCents)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-300">Gastos de gestión <span className="block text-xs text-ink-500">Comisión de la pasarela de pago</span></dt><dd>{formatPrice(plan.gastosCents)}</dd></div>
              <div className="flex justify-between border-t border-white/10 pt-3 text-lg"><dt className="font-bold">Total hoy</dt><dd className="font-display text-3xl font-extrabold">{formatPrice(plan.priceCents + plan.gastosCents)}</dd></div>
            </dl>
          )}
          <p className="mt-4 rounded-xl bg-white/5 p-3 text-xs text-ink-300">
            {conTarjetaRecurrente
              ? `La cuota es anual (de enero a diciembre) y se renueva sola cada 1 de enero con la misma tarjeta, por el mismo importe. La próxima será en enero de ${temporada + 1}. Puedes cancelar la renovación desde tu cuenta cuando quieras.`
              : `La cuota es anual, de enero a diciembre de ${temporada}.`}{" "}
            Como socio al corriente tienes derecho al regalo anual del club.
          </p>
          {state.message && <div className="mt-4"><Alert tone="error">{state.message}</Alert></div>}
          {state.errors && Object.keys(state.errors).length > 0 && !state.message && <div className="mt-4"><Alert tone="error">Revisa los datos marcados.</Alert></div>}
          <Button type="submit" loading={pending} size="lg" className="mt-6 w-full"><Lock className="size-4" /> Pagar y hacerme socio</Button>
        </div>
      </aside>
    </form>
  );
}
