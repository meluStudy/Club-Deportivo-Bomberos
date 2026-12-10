"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { PRENDA_EN_CLUB, PRENDA_SIN_PEDIR } from "@/lib/estados-tienda";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const volver = (params: Record<string, string>, ancla = "") => {
  revalidatePath("/cuenta");
  revalidatePath("/admin/tienda", "layout");
  redirect(`/cuenta?${new URLSearchParams(params)}${ancla}`);
};
const etiqueta = (v: { size: string | null; color: string | null }) => [v.color, v.size].filter(Boolean).join(" · ");

/**
 * Talla del regalo anual. Mientras no se haya pedido al proveedor se cambia al
 * momento; si ya está en el club o entregado, queda como cambio de talla para la tienda.
 */
export async function elegirTallaRegaloAction(formData: FormData) {
  const user = await requireUser();
  const id = str(formData, "id");
  const variantId = str(formData, "variantId");
  const g = await prisma.giftAssignment.findUnique({ where: { id }, include: { campaign: true } });
  if (!g || g.userId !== user.id) volver({ error: "No encontramos ese regalo." }, "#regalo");
  const variante = await prisma.productVariant.findUnique({ where: { id: variantId } });
  if (!variante || variante.productId !== g!.campaign.productId) volver({ error: "Esa talla no es de la prenda del regalo." }, "#regalo");
  if (g!.variantId === variantId) volver({}, "#regalo");

  if (g!.status === "SIN_TALLA" || g!.status === "PENDIENTE") {
    if (g!.campaign.sizeDeadline && g!.campaign.sizeDeadline < new Date() && g!.status === "PENDIENTE") {
      volver({ error: "El plazo para cambiar la talla del regalo ha terminado. Puedes pedir el cambio cuando lo recojas." }, "#regalo");
    }
    await prisma.giftAssignment.update({ where: { id }, data: { variantId, status: "PENDIENTE" } });
    if (variante!.size) await prisma.user.update({ where: { id: user.id }, data: { shirtSize: variante!.size } });
    volver({ info: "talla-regalo" }, "#regalo");
  }
  if (g!.status === "PEDIDO") volver({ error: "Tu regalo ya está pedido al proveedor. Cuando llegue podrás pedir el cambio de talla." }, "#regalo");
  if (g!.status === "LISTO" || g!.status === "ENTREGADO") {
    await solicitarCambio({ giftAssignmentId: id, fromVariantId: g!.variantId!, toVariantId: variantId });
    volver({ info: "cambio-pedido" }, "#regalo");
  }
  volver({ error: "Este regalo ya no admite cambios." }, "#regalo");
}

/** Cambio de talla de una prenda comprada. */
export async function pedirCambioTallaAction(formData: FormData) {
  const user = await requireUser();
  const id = str(formData, "id");
  const variantId = str(formData, "variantId");
  const item = await prisma.orderItem.findUnique({ where: { id }, include: { order: true, variant: true } });
  if (!item || item.order.userId !== user.id || item.order.status !== "PAID") volver({ error: "No encontramos esa prenda." }, "#ropa");
  const nueva = await prisma.productVariant.findUnique({ where: { id: variantId } });
  if (!nueva || nueva.productId !== item!.variant.productId || nueva.id === item!.variantId) volver({ error: "Elige otra talla de la misma prenda." }, "#ropa");

  if (PRENDA_SIN_PEDIR.includes(item!.status)) {
    // Aún no se ha pedido al proveedor: se cambia sin tocar el stock
    await prisma.$transaction([
      prisma.orderItem.update({ where: { id }, data: { variantId, variantLabel: etiqueta(nueva!) } }),
      prisma.sizeChangeRequest.create({
        data: { orderItemId: id, fromVariantId: item!.variantId, toVariantId: variantId, status: "APROBADO", resolvedAt: new Date(), note: "Cambiado por el cliente antes de pedirla" },
      }),
    ]);
    volver({ info: "talla-cambiada" }, "#ropa");
  }
  if (PRENDA_EN_CLUB.includes(item!.status)) {
    await solicitarCambio({ orderItemId: id, fromVariantId: item!.variantId, toVariantId: variantId });
    volver({ info: "cambio-pedido" }, "#ropa");
  }
  volver({ error: "Esta prenda ya está pedida al proveedor. Cuando llegue podrás pedir el cambio de talla." }, "#ropa");
}

async function solicitarCambio(data: { orderItemId?: string; giftAssignmentId?: string; fromVariantId: string; toVariantId: string }) {
  // Un solo cambio pendiente por prenda: si ya había uno, se sustituye
  await prisma.sizeChangeRequest.deleteMany({
    where: { status: "PENDIENTE", ...(data.orderItemId ? { orderItemId: data.orderItemId } : { giftAssignmentId: data.giftAssignmentId }) },
  });
  await prisma.sizeChangeRequest.create({ data });
}

/**
 * Talla del perfil. Es la que se usa para el regalo anual: si el regalo aún no
 * se ha pedido al proveedor, se actualiza también.
 */
export async function actualizarTallaAction(formData: FormData) {
  const user = await requireUser();
  const talla = str(formData, "shirtSize").toUpperCase();
  if (talla && !/^[A-Z0-9]{1,5}$/.test(talla)) volver({ error: "Talla no válida." });
  await prisma.user.update({ where: { id: user.id }, data: { shirtSize: talla || null } });
  if (talla) {
    const regalos = await prisma.giftAssignment.findMany({ where: { userId: user.id, status: { in: ["SIN_TALLA", "PENDIENTE"] } }, include: { campaign: true } });
    for (const g of regalos) {
      if (g.status === "PENDIENTE" && g.campaign.sizeDeadline && g.campaign.sizeDeadline < new Date()) continue;
      const v = await prisma.productVariant.findFirst({ where: { productId: g.campaign.productId, size: { equals: talla, mode: "insensitive" } } });
      if (v) await prisma.giftAssignment.update({ where: { id: g.id }, data: { variantId: v.id, status: "PENDIENTE" } });
    }
  }
  volver({ info: "talla-perfil" });
}
