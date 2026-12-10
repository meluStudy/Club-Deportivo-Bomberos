import "server-only";
import Stripe from "stripe";
import type { PaymentType } from "@prisma/client";

/**
 * El club cobra en tres cuentas bancarias según el concepto. En Stripe son tres
 * cuentas (cada una con su IBAN): una para las cuotas, otra para los eventos y
 * otra para la ropa. Cada pago se crea en la cuenta que le toca.
 *
 * Claves: STRIPE_SECRET_KEY_CUOTAS, STRIPE_SECRET_KEY_EVENTOS y
 * STRIPE_SECRET_KEY_ROPA. Si falta alguna, se usa STRIPE_SECRET_KEY (útil para
 * empezar con una sola cuenta). Sin ninguna, la web funciona en modo demo.
 */
export type CuentaStripe = "cuotas" | "eventos" | "ropa";
export const CUENTAS_STRIPE: CuentaStripe[] = ["cuotas", "eventos", "ropa"];

export const cuentaDePago = (tipo: PaymentType): CuentaStripe => (tipo === "MEMBERSHIP" ? "cuotas" : tipo === "EVENT" ? "eventos" : "ropa");

const claveDe = (cuenta?: CuentaStripe | null) => (cuenta && process.env[`STRIPE_SECRET_KEY_${cuenta.toUpperCase()}`]) || process.env.STRIPE_SECRET_KEY || "";
/** Secreto de firma del webhook de cada cuenta (o el general). */
export const secretoWebhook = (cuenta?: CuentaStripe | null) =>
  (cuenta && process.env[`STRIPE_WEBHOOK_SECRET_${cuenta.toUpperCase()}`]) || process.env.STRIPE_WEBHOOK_SECRET || "";

export const stripeEnabled = CUENTAS_STRIPE.some((c) => Boolean(claveDe(c)));

const clientes = new Map<string, Stripe>();

/** Cliente de Stripe de una cuenta. Sin cuenta, el de la clave general. */
export function getStripe(cuenta?: CuentaStripe | null) {
  const clave = claveDe(cuenta);
  if (!clave) return null;
  if (!clientes.has(clave)) {
    clientes.set(clave, new Stripe(clave, { apiVersion: "2025-08-27.basil" as Stripe.LatestApiVersion, typescript: true }));
  }
  return clientes.get(clave)!;
}
