"use server";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { cuotaAlCorriente } from "@/lib/socios";
import { conGastos, startCheckout } from "@/lib/payments";
import { checkoutSchema } from "@/lib/validators";

export type CheckoutResult = { ok: true; url: string } | { ok: false; message: string; errors?: Record<string, string[]> };

export type LineaResumen = {
  variantId: string;
  productName: string;
  variantLabel: string;
  unitPriceCents: number;
  enStock: number;
  porEncargo: number;
};
export type ResumenPedido =
  | { ok: true; lineas: LineaResumen[]; envioCents: number; importeCents: number; gastosCents: number; totalCents: number; socio: boolean }
  | { ok: false; message: string };

const ENVIO_CENTS = 495;
type ItemCarrito = { variantId: string; quantity: number };

/**
 * Reparte el carrito entre lo que hay en stock y lo que se solicita (sin stock),
 * con precio de socio solo para socios al corriente de la cuota.
 */
async function repartirCarrito(items: ItemCarrito[], shippingMethod: "recogida" | "envio"): Promise<ResumenPedido> {
  const user = await getCurrentUser();
  const socio = user ? Boolean(await cuotaAlCorriente(user.id)) : false;
  const variants = await prisma.productVariant.findMany({ where: { id: { in: items.map((i) => i.variantId) } }, include: { product: true } });

  const lineas: LineaResumen[] = [];
  for (const item of items) {
    const v = variants.find((x) => x.id === item.variantId);
    if (!v || !v.product.active) return { ok: false, message: "Alguno de los productos ya no está disponible. Quítalo del carrito para seguir." };
    const etiqueta = [v.color, v.size].filter(Boolean).join(" · ");
    const enStock = Math.min(item.quantity, Math.max(0, v.stock));
    const porEncargo = item.quantity - enStock;
    if (porEncargo > 0 && !v.product.allowRequests) {
      return { ok: false, message: `No hay stock suficiente de "${v.product.name} (${etiqueta})" y no se puede solicitar. Quedan ${v.stock}.` };
    }
    const unitPriceCents = socio && v.product.memberPriceCents != null ? v.product.memberPriceCents : v.product.priceCents;
    lineas.push({ variantId: v.id, productName: v.product.name, variantLabel: etiqueta, unitPriceCents, enStock, porEncargo });
  }

  const envioCents = shippingMethod === "envio" ? ENVIO_CENTS : 0;
  const importeCents = lineas.reduce((n, l) => n + (l.enStock + l.porEncargo) * l.unitPriceCents, 0) + envioCents;
  const gastosCents = conGastos(importeCents);
  return { ok: true, lineas, envioCents, importeCents, gastosCents, totalCents: importeCents + gastosCents, socio };
}

/** Resumen que ve el cliente antes de pagar: qué sale del stock, qué se encarga y los gastos de gestión. */
export async function resumenPedidoAction(items: ItemCarrito[], shippingMethod: "recogida" | "envio"): Promise<ResumenPedido> {
  const limpios = items.filter((i) => typeof i.variantId === "string" && Number.isInteger(i.quantity) && i.quantity > 0 && i.quantity <= 20).slice(0, 50);
  if (!limpios.length) return { ok: false, message: "El carrito está vacío." };
  return repartirCarrito(limpios, shippingMethod === "envio" ? "envio" : "recogida");
}

export async function createOrderAction(input: unknown): Promise<CheckoutResult> {
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Revisa los datos del formulario.", errors: parsed.error.flatten().fieldErrors as Record<string, string[]> };
  const data = parsed.data;
  if (data.shippingMethod === "envio" && (!data.address || !data.city || !data.postalCode)) {
    return { ok: false, message: "Indica la dirección completa de envío.", errors: { address: ["Dirección obligatoria para envío"] } };
  }

  const resumen = await repartirCarrito(data.items, data.shippingMethod);
  if (!resumen.ok) return resumen;
  const user = await getCurrentUser();

  // Cada prenda en su línea: lo que hay en stock queda listo para recoger;
  // lo que falta se solicita y el club decide si lo pide al proveedor.
  const lineas = resumen.lineas.flatMap((l) => {
    const base = { variantId: l.variantId, productName: l.productName, variantLabel: l.variantLabel, unitPriceCents: l.unitPriceCents };
    return [
      ...(l.enStock > 0 ? [{ ...base, quantity: l.enStock, status: "LISTA" as const }] : []),
      ...(l.porEncargo > 0 ? [{ ...base, quantity: l.porEncargo, status: "SOLICITADA" as const }] : []),
    ];
  });

  const order = await prisma.order.create({
    data: {
      userId: user?.id ?? null,
      email: data.email,
      fullName: data.fullName,
      phone: data.phone || null,
      totalCents: resumen.totalCents,
      feeCents: resumen.gastosCents,
      shippingMethod: data.shippingMethod,
      address: data.shippingMethod === "envio" ? JSON.stringify({ address: data.address, city: data.city, postalCode: data.postalCode }) : null,
      items: { create: lineas },
    },
  });

  const items = lineas.map((l) => ({
    name: l.productName,
    description: `${l.variantLabel}${l.status === "SOLICITADA" ? " · por encargo" : ""}`,
    amountCents: l.unitPriceCents,
    quantity: l.quantity,
  }));
  if (resumen.envioCents) items.push({ name: "Gastos de envío", description: "Península", amountCents: resumen.envioCents, quantity: 1 });

  const url = await startCheckout({
    type: "ORDER",
    referenceId: order.id,
    userId: user?.id,
    email: data.email,
    items,
    successPath: `/tienda/pedido/${order.id}`,
    cancelPath: "/checkout?cancelado=1",
  });
  return { ok: true, url };
}
