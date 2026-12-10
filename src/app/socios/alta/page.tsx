import type { Metadata } from "next";
import { Container } from "@/components/ui/container";
import { ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { AltaSocioForm } from "@/components/alta-socio-form";
import { getCurrentUser } from "@/lib/auth";
import { getPlans } from "@/lib/data";
import { gastosDeGestion, tarifaConfigurada, tarifaSuscripciones } from "@/lib/gastos";
import { cuotaAlCorriente, temporadaDeAlta } from "@/lib/socios";
import { stripeEnabled } from "@/lib/stripe";

export const metadata: Metadata = { title: "Hazte socio", description: "Alta de socio del Club Deportivo Bomberos de Madrid." };
export const dynamic = "force-dynamic";

export default async function AltaSocio({ searchParams }: { searchParams: Promise<{ plan?: string; cancelado?: string }> }) {
  const sp = await searchParams;
  const [user, planes] = await Promise.all([getCurrentUser(), getPlans()]);
  const temporada = temporadaDeAlta();
  const cuota = user ? await cuotaAlCorriente(user.id) : null;
  const yaSocio = cuota && cuota.season >= temporada;
  // Con tarjeta y renovación automática la comisión incluye la de Stripe Billing
  const tarifa = stripeEnabled && !user?.stripeSubscriptionId ? tarifaSuscripciones() : tarifaConfigurada();

  return (
    <Container className="py-12 sm:py-16">
      <p className="font-display text-sm font-semibold uppercase tracking-[0.2em] text-brand-600">Alta de socio · temporada {temporada}</p>
      <h1 className="mb-3 text-5xl font-extrabold uppercase">Hazte socio</h1>
      <p className="mb-8 max-w-2xl text-ink-600">Rellena tus datos, elige la modalidad y paga la cuota con tarjeta. En cuanto se confirme el pago ya eres socio al corriente.</p>
      {sp.cancelado && <div className="mb-6"><Alert tone="error">El pago se ha cancelado. Puedes intentarlo de nuevo.</Alert></div>}
      {yaSocio ? (
        <div className="rounded-2xl border border-ink-100 p-8">
          <Alert tone="success">Ya eres socio al corriente de la temporada {cuota.season}.</Alert>
          <div className="mt-6"><ButtonLink href="/cuenta">Ver mi carné</ButtonLink></div>
        </div>
      ) : (
        <AltaSocioForm
          planes={planes.map((p) => ({ id: p.id, slug: p.slug, name: p.name, description: p.description, priceCents: p.priceCents, gastosCents: gastosDeGestion(p.priceCents, tarifa) }))}
          planInicial={sp.plan}
          usuario={
            user
              ? { name: user.name, email: user.email, dni: user.dni, phone: user.phone, birthDate: user.birthDate ? user.birthDate.toISOString().slice(0, 10) : null, shirtSize: user.shirtSize, isFirefighter: user.isFirefighter }
              : null
          }
          temporada={temporada}
          conTarjetaRecurrente={stripeEnabled}
        />
      )}
    </Container>
  );
}
