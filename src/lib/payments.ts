import "server-only";
import { prisma } from "./prisma";
import { cuentaDePago, getStripe, stripeEnabled, type CuentaStripe } from "./stripe";
import { site } from "./site";
import { gastosDeGestion, tarifaConfigurada } from "./gastos";
import { activarCuota } from "./socios";
import { avisarPagoCompletado } from "./avisos";
import type { PaymentType } from "@prisma/client";

type LineItem = { name: string; description?: string; amountCents: number; quantity: number };

export const conGastos = (importeCents: number) => gastosDeGestion(importeCents, tarifaConfigurada());

/**
 * Crea un pago y devuelve la URL a la que redirigir al usuario.
 * - Con Stripe configurado: Checkout Session real.
 * - Sin Stripe (modo demo): página de confirmación simulada.
 * Siempre se suman los gastos de gestión (la comisión de la pasarela).
 */
export async function startCheckout(opts: {
  type: PaymentType;
  referenceId: string;
  userId?: string | null;
  email: string;
  items: LineItem[];
  successPath: string;
  cancelPath: string;
}) {
  const baseCents = opts.items.reduce((n, i) => n + i.amountCents * i.quantity, 0);
  const feeCents = conGastos(baseCents);
  const amountCents = baseCents + feeCents;

  // Cada concepto se cobra en su cuenta de Stripe (cuotas, eventos o ropa)
  const cuenta = cuentaDePago(opts.type);
  const payment = await prisma.payment.create({
    data: {
      type: opts.type,
      referenceId: opts.referenceId,
      userId: opts.userId ?? null,
      amountCents,
      feeCents,
      provider: stripeEnabled ? "stripe" : "demo",
      stripeAccount: stripeEnabled ? cuenta : null,
    },
  });

  if (amountCents === 0) {
    await fulfillPayment(payment.id, "gratis");
    return `${opts.successPath}${opts.successPath.includes("?") ? "&" : "?"}payment=${payment.id}`;
  }

  if (!stripeEnabled) {
    return `/pago/demo?payment=${payment.id}&next=${encodeURIComponent(opts.successPath)}&cancel=${encodeURIComponent(opts.cancelPath)}`;
  }

  const stripe = getStripe(cuenta);
  if (!stripe) throw new Error(`Falta la clave de Stripe de la cuenta de ${cuenta}`);
  const items = feeCents ? [...opts.items, { name: "Gastos de gestión", description: "Comisión de la pasarela de pago", amountCents: feeCents, quantity: 1 }] : opts.items;
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: opts.email,
    line_items: items.map((i) => ({
      quantity: i.quantity,
      price_data: { currency: "eur", unit_amount: i.amountCents, product_data: { name: i.name, description: i.description } },
    })),
    metadata: { paymentId: payment.id, type: opts.type, referenceId: opts.referenceId, cuenta },
    payment_intent_data: { metadata: { paymentId: payment.id, cuenta } },
    success_url: `${site.url}${opts.successPath}${opts.successPath.includes("?") ? "&" : "?"}payment=${payment.id}`,
    cancel_url: `${site.url}${opts.cancelPath}`,
    locale: "es",
  });

  await prisma.payment.update({ where: { id: payment.id }, data: { providerRef: session.id } });
  return session.url!;
}

/** Marca el pago como completado y actualiza la entidad asociada. Idempotente. */
export async function fulfillPayment(paymentId: string, providerRef?: string, paymentIntentId?: string | null) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new Error("Pago no encontrado");
  if (payment.status === "SUCCEEDED") return payment;

  const now = new Date();
  let cuotaActivada: { userId: string; season: number } | null = null;

  await prisma.$transaction(async (tx) => {
    await tx.payment.update({
      where: { id: paymentId },
      data: { status: "SUCCEEDED", providerRef: providerRef ?? payment.providerRef, paymentIntentId: paymentIntentId ?? payment.paymentIntentId },
    });

    if (payment.type === "MEMBERSHIP") {
      const m = await tx.membership.findUniqueOrThrow({ where: { id: payment.referenceId } });
      await activarCuota(tx, m.id, { paymentMethod: "tarjeta" });
      cuotaActivada = { userId: m.userId, season: m.season };
    } else if (payment.type === "EVENT") {
      await tx.eventRegistration.update({ where: { id: payment.referenceId }, data: { status: "CONFIRMED", paidAt: now } });
    } else if (payment.type === "ORDER") {
      const order = await tx.order.update({ where: { id: payment.referenceId }, data: { status: "PAID" }, include: { items: true } });
      for (const item of order.items) {
        if (item.status !== "LISTA") continue; // las solicitadas sin stock esperan a que el club las acepte
        // Se descuenta del stock solo si sigue habiendo: si otra compra se ha llevado
        // las últimas unidades mientras se pagaba, la prenda pasa a solicitada.
        const descontado = await tx.productVariant.updateMany({
          where: { id: item.variantId, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } },
        });
        if (descontado.count === 1) {
          await tx.stockMovement.create({ data: { variantId: item.variantId, delta: -item.quantity, type: "VENTA", note: `Pedido ${order.id.slice(-8).toUpperCase()}` } });
          await tx.orderItem.update({ where: { id: item.id }, data: { readyAt: now } });
        } else {
          await tx.orderItem.update({ where: { id: item.id }, data: { status: "SOLICITADA" } });
        }
      }
    }
  });

  // El regalo anual se asigna fuera de la transacción: no debe impedir que el pago quede registrado
  if (cuotaActivada) {
    const { asegurarRegalo } = await import("./regalos");
    const { userId, season } = cuotaActivada as { userId: string; season: number };
    await asegurarRegalo(userId, season).catch((e) => console.error("No se pudo asignar el regalo anual:", e));
  }
  await avisarPagoCompletado(paymentId).catch((e) => console.error("No se pudo enviar el justificante:", e));

  return prisma.payment.findUnique({ where: { id: paymentId } });
}

export async function failPayment(paymentId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status !== "PENDING") return;
  await prisma.$transaction(async (tx) => {
    await tx.payment.update({ where: { id: paymentId }, data: { status: "FAILED" } });
    if (payment.type === "ORDER") await tx.order.update({ where: { id: payment.referenceId }, data: { status: "CANCELLED" } });
    if (payment.type === "EVENT") await tx.eventRegistration.update({ where: { id: payment.referenceId }, data: { status: "CANCELLED" } });
  });
}

/**
 * Devuelve parte o todo un pago. Con Stripe se hace el reembolso real a la tarjeta;
 * en modo demo solo se anota. Devuelve lo reembolsado.
 */
export async function reembolsar(paymentId: string, importeCents: number, motivo: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status === "PENDING" || payment.status === "FAILED") throw new Error("El pago no se puede reembolsar");
  const disponible = payment.amountCents - payment.refundedCents;
  const importe = Math.min(importeCents, disponible);
  if (importe <= 0) return 0;

  if (payment.provider === "stripe") {
    // El reembolso sale de la misma cuenta que cobró
    const stripe = getStripe((payment.stripeAccount as CuentaStripe | null) ?? cuentaDePago(payment.type));
    if (!stripe || !payment.paymentIntentId) throw new Error("No se encuentra el cobro en Stripe para reembolsarlo");
    await stripe.refunds.create({ payment_intent: payment.paymentIntentId, amount: importe, metadata: { paymentId, motivo: motivo.slice(0, 450) } });
  }

  const refundedCents = payment.refundedCents + importe;
  await prisma.payment.update({
    where: { id: paymentId },
    data: { refundedCents, status: refundedCents >= payment.amountCents ? "REFUNDED" : payment.status },
  });
  return importe;
}
