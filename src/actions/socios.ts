"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSession, getCurrentUser, hashPassword, requireAdmin, requireUser } from "@/lib/auth";
import { activarCuota, cuotaParaTemporada } from "@/lib/socios";
import { asegurarRegalo } from "@/lib/regalos";
import { importarSocios } from "@/lib/importar-socios";
import { enviarBienvenida, enviarInvitacionesPendientes } from "@/lib/cuentas";
import { cancelarDomiciliacion, domiciliarCuota, iniciarCuotaConTarjeta } from "@/lib/suscripciones";
import { consumirIntento, ipDelCliente, minutosRestantes } from "@/lib/rate-limit";
import type { FormState } from "@/lib/validators";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const volverPanel = (params: Record<string, string | number>) => {
  revalidatePath("/admin/socios");
  revalidatePath("/admin/regalo");
  redirect(`/admin/socios?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`);
};

// ─── Panel: marcar quién está al corriente ───

/** La cuota se ha pagado por transferencia: el administrador la marca. */
export async function marcarAlCorrienteAction(formData: FormData) {
  const admin = await requireAdmin();
  const userId = str(formData, "userId");
  const season = Number(str(formData, "season"));
  const plan = await prisma.membershipPlan.findUnique({ where: { id: str(formData, "planId") } });
  if (!plan || !season) volverPanel({ temporada: season, error: "Elige la modalidad de la cuota." });
  await prisma.$transaction(async (tx) => {
    const m = await cuotaParaTemporada(tx, { userId, season, planId: plan!.id, amountCents: plan!.priceCents });
    if (m.status === "ACTIVE") return;
    await activarCuota(tx, m.id, { paymentMethod: "transferencia", markedById: admin.id });
    await tx.payment.create({ data: { type: "MEMBERSHIP", referenceId: m.id, userId, amountCents: plan!.priceCents, status: "SUCCEEDED", provider: "transferencia" } });
  });
  await asegurarRegalo(userId, season);
  volverPanel({ temporada: season, q: str(formData, "q"), estado: str(formData, "estado"), marcado: 1 });
}

/** Por si se marcó por error. El regalo se retira si aún no se había pedido ni entregado. */
export async function desmarcarAlCorrienteAction(formData: FormData) {
  await requireAdmin();
  const m = await prisma.membership.findUnique({ where: { id: str(formData, "membershipId") } });
  if (!m) volverPanel({ error: "Cuota no encontrada." });
  if (m!.paymentMethod === "tarjeta") volverPanel({ temporada: m!.season, error: "Esa cuota se pagó con tarjeta: si hay que devolverla, hazlo desde Stripe." });
  await prisma.$transaction([
    prisma.membership.update({ where: { id: m!.id }, data: { status: "PENDING", paidAt: null, paymentMethod: null, markedById: null } }),
    prisma.payment.deleteMany({ where: { type: "MEMBERSHIP", referenceId: m!.id, provider: { in: ["transferencia", "manual"] } } }),
    prisma.giftAssignment.deleteMany({ where: { userId: m!.userId, campaign: { season: m!.season }, status: { in: ["SIN_TALLA", "PENDIENTE"] } } }),
  ]);
  volverPanel({ temporada: m!.season, q: str(formData, "q"), estado: str(formData, "estado"), desmarcado: 1 });
}

const socioManual = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().max(20).optional(),
  dni: z.string().trim().max(20).optional(),
});

/** Alta manual de un socio desde el panel (crea la cuenta y le envía el correo para crear su contraseña). */
export async function crearSocioAction(formData: FormData) {
  const admin = await requireAdmin();
  const season = Number(str(formData, "season"));
  const parsed = socioManual.safeParse({ name: str(formData, "name"), email: str(formData, "email"), phone: str(formData, "phone") || undefined, dni: str(formData, "dni") || undefined });
  const plan = await prisma.membershipPlan.findUnique({ where: { id: str(formData, "planId") } });
  if (!parsed.success || !plan) volverPanel({ temporada: season, error: "Revisa el nombre, el correo y la modalidad." });
  const d = parsed.data!;
  let user = await prisma.user.findUnique({ where: { email: d.email } });
  const nuevo = !user;
  if (!user) {
    const { randomBytes } = await import("node:crypto");
    user = await prisma.user.create({
      data: { name: d.name, email: d.email, phone: d.phone, dni: d.dni?.toUpperCase(), isFirefighter: formData.get("isFirefighter") === "on", role: "SOCIO", passwordHash: await hashPassword(randomBytes(24).toString("base64url")) },
    });
  }
  if (formData.get("alCorriente") === "on") {
    await prisma.$transaction(async (tx) => {
      const m = await cuotaParaTemporada(tx, { userId: user!.id, season, planId: plan!.id, amountCents: plan!.priceCents });
      if (m.status !== "ACTIVE") await activarCuota(tx, m.id, { paymentMethod: "transferencia", markedById: admin.id });
    });
    await asegurarRegalo(user.id, season);
  }
  if (nuevo && formData.get("invitar") === "on") await enviarBienvenida(user.id);
  volverPanel({ temporada: season, q: d.email, creado: nuevo ? 1 : 0, existente: nuevo ? 0 : 1 });
}

export async function importarSociosAction(formData: FormData) {
  const admin = await requireAdmin();
  const season = Number(str(formData, "season"));
  const archivo = formData.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) volverPanel({ temporada: season, error: "Elige el archivo CSV con la lista de socios." });
  if ((archivo as File).size > 5 * 1024 * 1024) volverPanel({ temporada: season, error: "El archivo es demasiado grande (máximo 5 MB)." });
  const buffer = Buffer.from(await (archivo as File).arrayBuffer());
  // Excel en español guarda a veces en Windows-1252: si no es UTF-8 válido, se lee como latin1
  const utf8 = buffer.toString("utf8");
  const texto = utf8.includes("�") ? buffer.toString("latin1") : utf8;
  const r = await importarSocios(texto, { season, planId: str(formData, "planId"), invitar: formData.get("invitar") === "on", adminId: admin.id });
  volverPanel({
    temporada: season,
    importados: r.alCorriente,
    creados: r.creados,
    actualizados: r.actualizados,
    errores: r.errores.length,
    detalle: r.errores.slice(0, 8).join(" | "),
  });
}

export async function enviarInvitacionesAction() {
  await requireAdmin();
  const { enviados, quedan } = await enviarInvitacionesPendientes(40);
  volverPanel({ invitaciones: enviados, quedan });
}

export async function reenviarBienvenidaAction(formData: FormData) {
  await requireAdmin();
  await enviarBienvenida(str(formData, "userId"));
  volverPanel({ temporada: str(formData, "season"), q: str(formData, "q"), reenviado: 1 });
}

// ─── Socio: pagar la cuota con tarjeta ───

const altaSchema = z.object({
  planId: z.string().min(1, "Elige una modalidad"),
  dni: z.string().trim().min(5, "Indica tu DNI o NIE").max(20),
  phone: z.string().trim().min(9, "Indica un teléfono").max(20),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Indica tu fecha de nacimiento"),
  shirtSize: z.string().trim().max(5).optional(),
  isFirefighter: z.boolean(),
  acceptTerms: z.literal(true, { message: "Debes aceptar los términos y la política de privacidad" }),
});
const cuentaSchema = z
  .object({
    name: z.string().trim().min(2, "Introduce tu nombre completo").max(120),
    email: z.string().trim().email("Correo electrónico no válido").toLowerCase(),
    password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(100),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, { message: "Las contraseñas no coinciden", path: ["confirmPassword"] });

/**
 * Alta de un socio nuevo desde el enlace del club: crea la cuenta (si no la tiene)
 * con los mismos datos que los socios actuales y le lleva a pagar la cuota con tarjeta.
 */
export async function altaSocioAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const datos = altaSchema.safeParse({
    planId: str(formData, "planId"),
    dni: str(formData, "dni"),
    phone: str(formData, "phone"),
    birthDate: str(formData, "birthDate"),
    shirtSize: str(formData, "shirtSize") || undefined,
    isFirefighter: formData.get("isFirefighter") === "on",
    acceptTerms: formData.get("acceptTerms") === "on",
  });
  let user = await getCurrentUser();
  const cuenta = user ? null : cuentaSchema.safeParse({ name: str(formData, "name"), email: str(formData, "email"), password: String(formData.get("password") ?? ""), confirmPassword: String(formData.get("confirmPassword") ?? "") });
  if (!datos.success || (cuenta && !cuenta.success)) {
    return { errors: { ...(datos.success ? {} : datos.error.flatten().fieldErrors), ...(cuenta && !cuenta.success ? cuenta.error.flatten().fieldErrors : {}) } as Record<string, string[]> };
  }
  const plan = await prisma.membershipPlan.findUnique({ where: { id: datos.data.planId } });
  if (!plan || !plan.active) return { errors: { planId: ["Esa modalidad no está disponible"] } };

  const perfil = {
    dni: datos.data.dni.toUpperCase(),
    phone: datos.data.phone,
    birthDate: new Date(`${datos.data.birthDate}T12:00:00`),
    shirtSize: datos.data.shirtSize?.toUpperCase() || null,
    isFirefighter: datos.data.isFirefighter,
  };

  if (!user) {
    const ip = await ipDelCliente();
    const limite = await consumirIntento(`registro:ip:${ip}`, 5, 60, 30);
    if (!limite.permitido) return { message: `Demasiadas altas desde aquí. Inténtalo de nuevo dentro de ${minutosRestantes(limite.bloqueadoHasta!)} minutos.` };
    const c = cuenta!.data!;
    if (await prisma.user.findUnique({ where: { email: c.email } })) {
      return { errors: { email: ["Ya hay una cuenta con este correo: inicia sesión y vuelve a este enlace."] } };
    }
    const creado = await prisma.user.create({ data: { name: c.name, email: c.email, passwordHash: await hashPassword(c.password), role: "PARTICIPANTE", ...perfil } });
    await createSession({ id: creado.id, name: creado.name, email: creado.email, role: creado.role });
    user = await getCurrentUser();
  } else {
    await prisma.user.update({ where: { id: user.id }, data: perfil });
  }

  const url = await iniciarCuotaConTarjeta(user!.id, plan.id, { cancelPath: "/socios/alta?cancelado=1" });
  redirect(url);
}

/** Socio que ya tiene cuenta y paga su cuota (o la de la temporada siguiente en diciembre) con tarjeta. */
export async function pagarCuotaAction(formData: FormData) {
  const user = await requireUser();
  const url = await iniciarCuotaConTarjeta(user.id, str(formData, "planId"), { cancelPath: "/cuenta?cancelado=1" });
  redirect(url);
}

export async function domiciliarCuotaAction() {
  const user = await requireUser();
  let url: string;
  try {
    url = await domiciliarCuota(user.id);
  } catch (e) {
    redirect(`/cuenta?error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo activar la renovación automática.")}`);
  }
  redirect(url);
}

export async function cancelarDomiciliacionAction() {
  const user = await requireUser();
  await cancelarDomiciliacion(user.id);
  revalidatePath("/cuenta");
  redirect("/cuenta?info=domiciliacion-cancelada");
}
