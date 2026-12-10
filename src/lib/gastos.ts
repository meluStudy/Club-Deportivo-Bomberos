/**
 * Gastos de gestión: la comisión de la pasarela de pago la paga quien compra.
 *
 * Se calcula para que, después de que Stripe se quede su comisión, al club le
 * llegue el importe íntegro de lo vendido. Con la tarifa estándar de Stripe en
 * España para tarjetas europeas (1,5 % + 0,25 €), un pago de 20 € lleva 0,56 €
 * de gastos de gestión.
 *
 * La tarifa se puede cambiar sin tocar el código con STRIPE_FEE_PERCENT y
 * STRIPE_FEE_FIXED_CENTS. No usa nada del servidor: también se puede mostrar
 * en el navegador pasándole la tarifa.
 */
export type Tarifa = { porcentaje: number; fijoCents: number };

export const TARIFA_POR_DEFECTO: Tarifa = { porcentaje: 1.5, fijoCents: 25 };

export function tarifaConfigurada(): Tarifa {
  const porcentaje = Number(process.env.STRIPE_FEE_PERCENT);
  const fijoCents = Number(process.env.STRIPE_FEE_FIXED_CENTS);
  return {
    porcentaje: Number.isFinite(porcentaje) && porcentaje >= 0 && porcentaje < 50 ? porcentaje : TARIFA_POR_DEFECTO.porcentaje,
    fijoCents: Number.isFinite(fijoCents) && fijoCents >= 0 ? Math.round(fijoCents) : TARIFA_POR_DEFECTO.fijoCents,
  };
}

/**
 * Las cuotas con renovación automática se cobran con Stripe Billing, que suma su
 * propio porcentaje (0,7 % en la tarifa estándar). Configurable con STRIPE_BILLING_PERCENT.
 */
export function tarifaSuscripciones(): Tarifa {
  const base = tarifaConfigurada();
  const extra = Number(process.env.STRIPE_BILLING_PERCENT);
  return { ...base, porcentaje: base.porcentaje + (Number.isFinite(extra) && extra >= 0 && extra < 10 ? extra : 0.7) };
}

/** Gastos de gestión, en céntimos, que hay que sumar a un importe para cubrir la comisión. */
export function gastosDeGestion(importeCents: number, tarifa: Tarifa = TARIFA_POR_DEFECTO) {
  if (importeCents <= 0) return 0;
  const total = Math.ceil((importeCents + tarifa.fijoCents) / (1 - tarifa.porcentaje / 100));
  return total - importeCents;
}

/** Parte de los gastos de gestión que corresponde a una parte del importe (para reembolsos parciales). */
export function gastosProporcionales(parteCents: number, importeCents: number, gastosCents: number) {
  if (importeCents <= 0 || parteCents <= 0) return 0;
  return Math.min(gastosCents, Math.round((gastosCents * parteCents) / importeCents));
}
