import { NextResponse } from "next/server";
import { CUENTAS_STRIPE, type CuentaStripe } from "@/lib/stripe";
import { procesarWebhookStripe } from "@/lib/webhook-stripe";

/** Webhook de cada cuenta de Stripe: /api/webhooks/stripe/cuotas, /eventos y /ropa. */
export async function POST(req: Request, { params }: { params: Promise<{ cuenta: string }> }) {
  const { cuenta } = await params;
  if (!CUENTAS_STRIPE.includes(cuenta as CuentaStripe)) return NextResponse.json({ error: "Cuenta desconocida" }, { status: 404 });
  return procesarWebhookStripe(req, cuenta as CuentaStripe);
}
