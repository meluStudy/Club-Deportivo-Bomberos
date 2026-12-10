import "server-only";
import { prisma } from "./prisma";
import { avisarListoParaRecoger, recordarRegalo, recordarTallaRegalo } from "./avisos";

const DIA = 24 * 60 * 60 * 1000;
/** Días antes de la fecha límite en que se avisa al socio para que recoja el regalo. */
export const AVISOS_RECOGIDA = [14, 7, 2];
/** Días antes de la fecha límite para elegir talla en que se le recuerda. */
export const AVISOS_TALLA = [7, 2];

const etiqueta = (v: { size: string | null; color: string | null } | null) => (v ? [v.color, v.size].filter(Boolean).join(" · ") : "");
export const nombrePrenda = (producto: string, v: { size: string | null; color: string | null } | null) =>
  `${producto}${v ? ` (${etiqueta(v)})` : ""}`;

/** Si el socio dio su talla en el perfil y la prenda la tiene, se la dejamos preseleccionada. */
async function tallaPreferida(userId: string, productId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { shirtSize: true } });
  if (!user?.shirtSize) return null;
  const variantes = await prisma.productVariant.findMany({ where: { productId }, select: { id: true, size: true } });
  return variantes.find((v) => v.size?.toUpperCase() === user.shirtSize!.toUpperCase())?.id ?? null;
}

/**
 * Da derecho al regalo de la temporada a un socio al corriente. Se llama al
 * pagar la cuota, al marcarla como pagada y al importar socios. Quien se hace
 * socio con la campaña avanzada tiene un plazo propio para recogerlo.
 */
export async function asegurarRegalo(userId: string, season: number, opts: { tardio?: boolean } = { tardio: true }) {
  const campania = await prisma.giftCampaign.findUnique({ where: { season } });
  if (!campania) return null;
  const existente = await prisma.giftAssignment.findUnique({ where: { campaignId_userId: { campaignId: campania.id, userId } } });
  if (existente) return existente;

  const plazoTardio = new Date(Date.now() + campania.lateJoinDays * DIA);
  const deadline = opts.tardio && plazoTardio > campania.pickupDeadline ? plazoTardio : campania.pickupDeadline;
  const variantId = await tallaPreferida(userId, campania.productId);
  return prisma.giftAssignment.create({
    data: { campaignId: campania.id, userId, variantId, status: variantId ? "PENDIENTE" : "SIN_TALLA", deadline },
  });
}

/** Al crear una campaña: un regalo para cada socio al corriente de esa temporada. */
export async function crearRegalosDeCampania(campaignId: string) {
  const campania = await prisma.giftCampaign.findUniqueOrThrow({ where: { id: campaignId } });
  const socios = await prisma.membership.findMany({ where: { season: campania.season, status: "ACTIVE" }, select: { userId: true } });
  let creados = 0;
  for (const s of socios) {
    const antes = await prisma.giftAssignment.findUnique({ where: { campaignId_userId: { campaignId, userId: s.userId } } });
    if (antes) continue;
    await asegurarRegalo(s.userId, campania.season, { tardio: false });
    creados++;
  }
  return creados;
}

/** Marca regalos como recibidos en el club y avisa a cada socio. */
export async function regalosRecibidos(ids: string[]) {
  const ahora = new Date();
  const regalos = await prisma.giftAssignment.findMany({
    where: { id: { in: ids }, status: { in: ["PENDIENTE", "PEDIDO"] } },
    include: { user: true, variant: true, campaign: { include: { product: true } } },
  });
  for (const g of regalos) {
    await prisma.giftAssignment.update({ where: { id: g.id }, data: { status: "LISTO", readyAt: ahora, remindersSent: 0 } });
    await avisarListoParaRecoger({ email: g.user.email, nombre: g.user.name, prendas: [nombrePrenda(g.campaign.product.name, g.variant)], esRegalo: true, deadline: g.deadline });
  }
  return regalos.length;
}

/**
 * Regalos cuya fecha límite ha pasado sin recogerse: los que estaban en el
 * club pasan al stock de la tienda. Devuelve cuántas prendas pasaron al stock.
 */
export async function caducarRegalos(ahora = new Date(), userId?: string) {
  const vencidos = await prisma.giftAssignment.findMany({
    where: { deadline: { lt: ahora }, status: { in: ["SIN_TALLA", "PENDIENTE", "PEDIDO", "LISTO"] } },
    include: { user: { select: { name: true } } },
  });
  let alStock = 0;
  for (const g of vencidos) {
    await prisma.$transaction(async (tx) => {
      await tx.giftAssignment.update({ where: { id: g.id }, data: { status: "CADUCADO" } });
      if (g.status === "LISTO" && g.variantId) {
        await tx.productVariant.update({ where: { id: g.variantId }, data: { stock: { increment: 1 } } });
        await tx.stockMovement.create({ data: { variantId: g.variantId, delta: 1, type: "REGALO_NO_RECOGIDO", note: `Regalo no recogido · ${g.user.name}`, userId } });
        alStock++;
      }
    });
  }
  return { caducados: vencidos.length, alStock };
}

const diasHasta = (fecha: Date, ahora: Date) => Math.ceil((fecha.getTime() - ahora.getTime()) / DIA);
/** Cuántos avisos tocan ya, según los días que faltan: con 14 días, el 1.º; con 7, el 2.º… */
const avisosQueTocan = (dias: number, umbrales: number[]) => umbrales.filter((u) => dias <= u).length;

/** Envía los recordatorios que tocan hoy. Se puede llamar varias veces al día sin repetir avisos. */
export async function enviarRecordatoriosRegalo(ahora = new Date()) {
  let enviados = 0;

  const listos = await prisma.giftAssignment.findMany({
    where: { status: "LISTO", deadline: { gte: ahora } },
    include: { user: true, variant: true, campaign: { include: { product: true } } },
  });
  for (const g of listos) {
    const dias = diasHasta(g.deadline, ahora);
    const tocan = avisosQueTocan(dias, AVISOS_RECOGIDA);
    if (tocan > g.remindersSent) {
      await recordarRegalo({ email: g.user.email, nombre: g.user.name, prenda: nombrePrenda(g.campaign.product.name, g.variant), deadline: g.deadline, dias });
      await prisma.giftAssignment.update({ where: { id: g.id }, data: { remindersSent: tocan, lastReminderAt: ahora } });
      enviados++;
    }
  }

  const sinTalla = await prisma.giftAssignment.findMany({
    where: { status: "SIN_TALLA", campaign: { sizeDeadline: { gte: ahora } } },
    include: { user: true, campaign: { include: { product: true } } },
  });
  for (const g of sinTalla) {
    const limite = g.campaign.sizeDeadline!;
    const tocan = avisosQueTocan(diasHasta(limite, ahora), AVISOS_TALLA);
    if (tocan > g.remindersSent) {
      await recordarTallaRegalo({ email: g.user.email, nombre: g.user.name, prenda: g.campaign.product.name, deadline: limite });
      await prisma.giftAssignment.update({ where: { id: g.id }, data: { remindersSent: tocan, lastReminderAt: ahora } });
      enviados++;
    }
  }
  return enviados;
}
