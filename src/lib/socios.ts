import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

type Tx = Prisma.TransactionClient;

/**
 * La cuota de socio es anual (de enero a diciembre). Quien se da de alta en
 * diciembre paga ya la temporada siguiente, para no pagar un año entero por
 * unos días.
 */
export function temporadaDeAlta(fecha = new Date()) {
  return fecha.getMonth() === 11 ? fecha.getFullYear() + 1 : fecha.getFullYear();
}

export const inicioTemporada = (season: number) => new Date(`${season}-01-01T00:00:00`);
export const finTemporada = (season: number) => new Date(`${season}-12-31T23:59:59`);

/** El socio conserva su número de una temporada a otra; los nuevos reciben el siguiente libre. */
export async function numeroDeSocio(tx: Tx, userId: string) {
  const anterior = await tx.membership.findFirst({ where: { userId }, orderBy: { season: "desc" }, select: { memberNumber: true } });
  if (anterior) return anterior.memberNumber;
  const ultimo = await tx.membership.findFirst({ orderBy: { memberNumber: "desc" }, select: { memberNumber: true } });
  return (ultimo?.memberNumber ?? 1000) + 1;
}

/** Crea (o reutiliza) la cuota de un socio para una temporada, pendiente de pago. */
export async function cuotaParaTemporada(tx: Tx, opts: { userId: string; season: number; planId: string; amountCents: number; memberNumber?: number }) {
  const existente = await tx.membership.findUnique({ where: { userId_season: { userId: opts.userId, season: opts.season } } });
  if (existente) {
    if (existente.status === "ACTIVE") return existente;
    return tx.membership.update({ where: { id: existente.id }, data: { planId: opts.planId, amountCents: opts.amountCents, status: "PENDING" } });
  }
  return tx.membership.create({
    data: {
      userId: opts.userId,
      season: opts.season,
      planId: opts.planId,
      amountCents: opts.amountCents,
      memberNumber: opts.memberNumber ?? (await numeroDeSocio(tx, opts.userId)),
      startsAt: inicioTemporada(opts.season),
      expiresAt: finTemporada(opts.season),
    },
  });
}

/** Marca una cuota como pagada. El usuario pasa a ser socio (salvo que ya sea administrador). */
export async function activarCuota(tx: Tx, membershipId: string, opts: { paymentMethod: "tarjeta" | "transferencia" | "importacion"; markedById?: string | null }) {
  const m = await tx.membership.update({
    where: { id: membershipId },
    data: { status: "ACTIVE", paidAt: new Date(), paymentMethod: opts.paymentMethod, markedById: opts.markedById ?? null },
  });
  await tx.user.updateMany({ where: { id: m.userId, role: "PARTICIPANTE" }, data: { role: "SOCIO" } });
  return m;
}

/** Cuota en vigor (pagada y no caducada). Es lo que hace a alguien «socio al corriente». */
export function cuotaAlCorriente(userId: string) {
  return prisma.membership.findFirst({
    where: { userId, status: "ACTIVE", expiresAt: { gte: new Date() } },
    include: { plan: true },
    orderBy: { expiresAt: "desc" },
  });
}
