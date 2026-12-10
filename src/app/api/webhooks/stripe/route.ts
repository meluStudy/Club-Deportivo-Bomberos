import { procesarWebhookStripe } from "@/lib/webhook-stripe";

/** Webhook general: para cuando el club empieza con una sola cuenta de Stripe (STRIPE_WEBHOOK_SECRET). */
export async function POST(req: Request) {
  return procesarWebhookStripe(req);
}
