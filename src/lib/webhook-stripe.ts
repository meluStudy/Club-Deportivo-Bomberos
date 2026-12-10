import "server-only";
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { CUENTAS_STRIPE, getStripe, secretoWebhook, type CuentaStripe } from "./stripe";
import { prisma } from "./prisma";
import { failPayment, fulfillPayment } from "./payments";
import { guardarSuscripcion, renovacionCobrada, renovacionFallida } from "./suscripciones";

/**
 * Avisos de Stripe de una cuenta (cuotas, eventos o ropa). En cada cuenta de
 * Stripe se crea un webhook a /api/webhooks/stripe/<cuenta> con los eventos:
 * checkout.session.completed, checkout.session.async_payment_succeeded,
 * checkout.session.async_payment_failed, checkout.session.expired,
 * invoice.paid, invoice.payment_failed y customer.subscription.deleted.
 */
export async function procesarWebhookStripe(req: Request, cuenta?: CuentaStripe) {
  const stripe = getStripe(cuenta) ?? CUENTAS_STRIPE.map((c) => getStripe(c)).find(Boolean);
  const secret = secretoWebhook(cuenta);
  if (!stripe || !secret) return NextResponse.json({ error: "Stripe no configurado" }, { status: 503 });

  const sig = req.headers.get("stripe-signature");
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig ?? "", secret);
  } catch (err) {
    return NextResponse.json({ error: `Firma inválida: ${(err as Error).message}` }, { status: 400 });
  }

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === "subscription") await guardarSuscripcion(session);
      const paymentId = session.metadata?.paymentId;
      const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);
      if (paymentId && session.payment_status === "paid") await fulfillPayment(paymentId, session.id, paymentIntent);
      break;
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.metadata?.paymentId) await failPayment(session.metadata.paymentId);
      break;
    }
    case "invoice.paid": {
      const invoice = event.data.object as Stripe.Invoice;
      // Solo las renovaciones de enero: el alta ya se registra con el checkout
      if (invoice.billing_reason === "subscription_cycle" && invoice.amount_paid > 0) await renovacionCobrada(invoice);
      break;
    }
    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      if (invoice.billing_reason === "subscription_cycle") await renovacionFallida(invoice);
      break;
    }
    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      await prisma.user.updateMany({ where: { stripeSubscriptionId: sub.id }, data: { stripeSubscriptionId: null } });
      break;
    }
  }

  return NextResponse.json({ received: true });
}
