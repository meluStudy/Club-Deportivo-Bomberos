import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { site } from "./site";
import { avisarCuentaCreada } from "./avisos";

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
/** Validez del enlace de bienvenida para crear la contraseña. */
export const DIAS_BIENVENIDA = 14;
/** Pausa entre correos de una tanda, para no pasar del límite del proveedor (2 por segundo en Resend). */
const PAUSA_MS = 600;

/** Enlace de un solo uso para que un socio cree su contraseña (usa el mismo mecanismo que «he olvidado mi contraseña»). */
export async function enlaceBienvenida(userId: string) {
  await prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
  const token = randomBytes(32).toString("base64url");
  await prisma.passwordResetToken.create({
    data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + DIAS_BIENVENIDA * 24 * 60 * 60 * 1000) },
  });
  return `${site.url}/restablecer-contrasena?token=${token}&bienvenida=1`;
}

export async function enviarBienvenida(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  await avisarCuentaCreada({ email: user.email, nombre: user.name, url: await enlaceBienvenida(user.id), diasValidez: DIAS_BIENVENIDA });
  await prisma.user.update({ where: { id: userId }, data: { invitePending: false, invitedAt: new Date() } });
}

/** Envía una tanda de correos de bienvenida pendientes. Devuelve cuántos se enviaron y cuántos quedan. */
export async function enviarInvitacionesPendientes(maximo = 40) {
  const pendientes = await prisma.user.findMany({ where: { invitePending: true }, orderBy: { createdAt: "asc" }, take: maximo, select: { id: true } });
  let enviados = 0;
  for (const u of pendientes) {
    await enviarBienvenida(u.id);
    enviados++;
    await new Promise((r) => setTimeout(r, PAUSA_MS));
  }
  const quedan = await prisma.user.count({ where: { invitePending: true } });
  return { enviados, quedan };
}
