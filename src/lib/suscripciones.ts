import "server-only";
import type Stripe from "stripe";
import { prisma } from "./prisma";
import { getStripe, stripeEnabled } from "./stripe";
import { site } from "./site";
import { startCheckout } from "./payments";
import { gastosDeGestion, tarifaSuscripciones } from "./gastos";
import { activarCuota, cuotaParaTemporada, temporadaDeAlta } from "./socios";
import { enviarCorreo } from "./mail";

/**
 * Cuota de socio con tarjeta: el alta paga la temporada en curso y deja una
 * suscripción anual en Stripe que se cobra sola cada 1 de enero. Quien entra en
 * junio paga junio y vuelve a pagar en enero, y tiene derecho al regalo de ese año.
 */

/** Las cuotas (altas y renovaciones) van siempre a la cuenta de Stripe de cuotas. */
function cuotas() {
  const s = getStripe("cuotas");
  if (!s) throw new Error("Falta la clave de Stripe de la cuenta de cuotas");
  return s;
}

/** 1 de enero de una temporada, a la 01:00 (hora de Madrid en invierno), en segundos. */
const primeroDeEnero = (season: number) => Math.floor(Date.UTC(season, 0, 1, 0, 0, 0) / 1000);

async function clienteStripe(stripe: Stripe, user: { id: string; email: string; name: string; stripeCustomerId: string | null }) {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const c = await stripe.customers.create({ email: user.email, name: user.name, metadata: { userId: user.id } });
  await prisma.user.update({ where: { id: user.id }, data: { stripeCustomerId: c.id } });
  return c.id;
}

/** Alta (o pago de la temporada) de un socio. Devuelve la URL de pago. */
export async function iniciarCuotaConTarjeta(userId: string, planId: string, opts: { cancelPath: string }) {
  const [user, plan] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    prisma.membershipPlan.findUniqueOrThrow({ where: { id: planId } }),
  ]);
  const season = temporadaDeAlta();
  const membership = await prisma.$transaction((tx) => cuotaParaTemporada(tx, { userId, season, planId, amountCents: plan.priceCents }));
  if (membership.status === "ACTIVE") return "/cuenta?info=ya-socio";

  // Sin Stripe (demo) o si ya tiene la renovación automática: pago único de la temporada
  if (!stripeEnabled || user.stripeSubscriptionId) {
    return startCheckout({
      type: "MEMBERSHIP",
      referenceId: membership.id,
      userId,
      email: user.email,
      items: [{ name: `Cuota de socio ${season} · ${plan.name}`, description: site.name, amountCents: plan.priceCents, quantity: 1 }],
      successPath: "/cuenta?pago=socio",
      cancelPath: opts.cancelPath,
    });
  }

  const stripe = cuotas();
  const gastos = gastosDeGestion(plan.priceCents, tarifaSuscripciones());
  const payment = await prisma.payment.create({
    data: { type: "MEMBERSHIP", referenceId: membership.id, userId, amountCents: plan.priceCents + gastos, feeCents: gastos, provider: "stripe", stripeAccount: "cuotas" },
  });
  const anual = { currency: "eur", recurring: { interval: "year" as const } };
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: await clienteStripe(stripe, user),
    line_items: [
      // Lo que se cobra ahora: la temporada en curso
      { quantity: 1, price_data: { currency: "eur", unit_amount: plan.priceCents, product_data: { name: `Cuota de socio ${season} · ${plan.name}` } } },
      { quantity: 1, price_data: { currency: "eur", unit_amount: gastos, product_data: { name: "Gastos de gestión" } } },
      // Lo que se renueva cada 1 de enero
      { quantity: 1, price_data: { ...anual, unit_amount: plan.priceCents, product_data: { name: `Cuota anual de socio · ${plan.name}` } } },
      { quantity: 1, price_data: { ...anual, unit_amount: gastos, product_data: { name: "Gastos de gestión (renovación)" } } },
    ],
    subscription_data: {
      trial_end: primeroDeEnero(season + 1),
      metadata: { userId, planId },
      description: `Cuota de socio del ${site.name}. Se renueva cada 1 de enero.`,
    },
    metadata: { paymentId: payment.id, type: "MEMBERSHIP", referenceId: membership.id },
    success_url: `${site.url}/cuenta?pago=socio&payment=${payment.id}`,
    cancel_url: `${site.url}${opts.cancelPath}`,
    locale: "es",
  });
  await prisma.payment.update({ where: { id: payment.id }, data: { providerRef: session.id } });
  return session.url!;
}

/** Socio al corriente (p. ej. pagó por transferencia) que quiere que la cuota se cobre sola cada enero. */
export async function domiciliarCuota(userId: string) {
  if (!stripeEnabled) throw new Error("La renovación automática necesita la pasarela de pago configurada.");
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.stripeSubscriptionId) return "/cuenta?info=ya-domiciliada";
  const ultima = await prisma.membership.findFirst({ where: { userId, status: "ACTIVE" }, orderBy: { season: "desc" }, include: { plan: true } });
  if (!ultima) throw new Error("No tienes una cuota pagada.");
  const stripe = cuotas();
  const gastos = gastosDeGestion(ultima.plan.priceCents, tarifaSuscripciones());
  const anual = { currency: "eur", recurring: { interval: "year" as const } };
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: await clienteStripe(stripe, user),
    line_items: [
      { quantity: 1, price_data: { ...anual, unit_amount: ultima.plan.priceCents, product_data: { name: `Cuota anual de socio · ${ultima.plan.name}` } } },
      { quantity: 1, price_data: { ...anual, unit_amount: gastos, product_data: { name: "Gastos de gestión (renovación)" } } },
    ],
    subscription_data: { trial_end: primeroDeEnero(ultima.season + 1), metadata: { userId, planId: ultima.planId } },
    metadata: { tipo: "domiciliacion", userId },
    success_url: `${site.url}/cuenta?info=domiciliada`,
    cancel_url: `${site.url}/cuenta`,
    locale: "es",
  });
  return session.url!;
}

export async function cancelarDomiciliacion(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.stripeSubscriptionId && stripeEnabled) await cuotas().subscriptions.cancel(user.stripeSubscriptionId);
  await prisma.user.update({ where: { id: userId }, data: { stripeSubscriptionId: null } });
}

/** Al completar el alta o la domiciliación: guardamos la suscripción en el socio. */
export async function guardarSuscripcion(session: Stripe.Checkout.Session) {
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
  const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
  if (!subscriptionId) return;
  const userId = session.metadata?.userId ?? (customerId ? (await prisma.user.findUnique({ where: { stripeCustomerId: customerId } }))?.id : undefined);
  if (userId) await prisma.user.update({ where: { id: userId }, data: { stripeSubscriptionId: subscriptionId, ...(customerId ? { stripeCustomerId: customerId } : {}) } });
}

/** Renovación de enero cobrada por Stripe: cuota de la nueva temporada pagada. */
export async function renovacionCobrada(invoice: Stripe.Invoice) {
  const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  const user = customerId ? await prisma.user.findUnique({ where: { stripeCustomerId: customerId } }) : null;
  if (!user) return;
  const inicio = invoice.lines.data[0]?.period?.start ?? invoice.period_end;
  const season = new Date((inicio + 3 * 24 * 60 * 60) * 1000).getUTCFullYear();
  const anterior = await prisma.membership.findFirst({ where: { userId: user.id }, orderBy: { season: "desc" }, include: { plan: true } });
  if (!anterior) return;

  const ya = await prisma.payment.findUnique({ where: { providerRef: invoice.id } });
  if (ya) return; // idempotente: Stripe puede repetir el aviso

  const m = await prisma.$transaction(async (tx) => {
    const cuota = await cuotaParaTemporada(tx, { userId: user.id, season, planId: anterior.planId, amountCents: anterior.plan.priceCents });
    if (cuota.status !== "ACTIVE") await activarCuota(tx, cuota.id, { paymentMethod: "tarjeta" });
    await tx.payment.create({
      data: {
        type: "MEMBERSHIP",
        referenceId: cuota.id,
        userId: user.id,
        amountCents: invoice.amount_paid,
        feeCents: Math.max(0, invoice.amount_paid - anterior.plan.priceCents),
        status: "SUCCEEDED",
        provider: "stripe",
        stripeAccount: "cuotas",
        providerRef: invoice.id,
      },
    });
    return cuota;
  });
  const { asegurarRegalo } = await import("./regalos");
  await asegurarRegalo(user.id, season);
  await enviarCorreo({
    to: user.email,
    subject: `Cuota de socio ${season} renovada`,
    template: "cuota-renovada",
    text: `Hola ${user.name.split(" ")[0]}:\n\nHemos cobrado la renovación de tu cuota de socio para la temporada ${season}. Sigues al corriente; tu número de socio es el ${m.memberNumber}.\n\nSi quieres dejar de renovarla automáticamente, puedes hacerlo desde tu cuenta.`,
    action: { label: "Ver mi carné", url: `${site.url}/cuenta` },
  });
}

/** Stripe no ha podido cobrar la renovación (lo reintentará unos días). */
export async function renovacionFallida(invoice: Stripe.Invoice) {
  const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  const user = customerId ? await prisma.user.findUnique({ where: { stripeCustomerId: customerId } }) : null;
  if (!user || (invoice.attempt_count ?? 1) > 1) return; // solo avisamos al primer intento
  await enviarCorreo({
    to: user.email,
    subject: "No hemos podido cobrar tu cuota de socio",
    template: "cuota-fallida",
    text: `Hola ${user.name.split(" ")[0]}:\n\nHemos intentado cobrar la renovación anual de tu cuota de socio y el banco la ha rechazado. Volveremos a intentarlo en los próximos días.\n\nSi has cambiado de tarjeta, puedes pagar la cuota desde tu cuenta o por transferencia al club.`,
    action: { label: "Ir a mi cuenta", url: `${site.url}/cuenta` },
  });
}
