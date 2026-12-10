"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { caducarRegalos, crearRegalosDeCampania } from "@/lib/regalos";
import { recordarTallaRegalo } from "@/lib/avisos";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const fecha = (v: string, finDelDia = true) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T${finDelDia ? "23:59:59" : "00:00:00"}`) : null);
const volver = (season: number | string, params: Record<string, string | number>) => {
  revalidatePath("/admin/regalo");
  revalidatePath("/cuenta");
  redirect(`/admin/regalo?${new URLSearchParams({ temporada: String(season), ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })}`);
};

/** Crea la campaña del regalo de una temporada y da derecho a todos los socios al corriente. */
export async function crearCampaniaAction(formData: FormData) {
  await requireAdmin();
  const season = Number(str(formData, "season"));
  const productId = str(formData, "productId");
  const pickupDeadline = fecha(str(formData, "pickupDeadline"));
  if (!season || !productId || !pickupDeadline) volver(season || "", { error: "Indica temporada, prenda y fecha límite de recogida." });
  if (await prisma.giftCampaign.findUnique({ where: { season } })) volver(season, { error: "Ya hay un regalo para esa temporada." });

  const c = await prisma.giftCampaign.create({
    data: {
      season,
      productId,
      name: str(formData, "name") || `Regalo de socio ${season}`,
      description: str(formData, "description") || null,
      sizeDeadline: fecha(str(formData, "sizeDeadline")),
      pickupDeadline: pickupDeadline!,
      lateJoinDays: Math.min(365, Math.max(7, Number(str(formData, "lateJoinDays")) || 60)),
    },
  });
  const creados = await crearRegalosDeCampania(c.id);
  volver(season, { creada: creados });
}

export async function editarCampaniaAction(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "id");
  const c = await prisma.giftCampaign.findUnique({ where: { id } });
  if (!c) redirect("/admin/regalo");
  const pickupDeadline = fecha(str(formData, "pickupDeadline")) ?? c.pickupDeadline;
  await prisma.$transaction([
    prisma.giftCampaign.update({
      where: { id },
      data: {
        name: str(formData, "name") || c.name,
        description: str(formData, "description") || null,
        sizeDeadline: fecha(str(formData, "sizeDeadline")),
        pickupDeadline,
        lateJoinDays: Math.min(365, Math.max(7, Number(str(formData, "lateJoinDays")) || c.lateJoinDays)),
      },
    }),
    // La nueva fecha se aplica a quien tenía la general (no a los plazos propios de altas tardías más largos)
    prisma.giftAssignment.updateMany({
      where: { campaignId: id, deadline: c.pickupDeadline, status: { in: ["SIN_TALLA", "PENDIENTE", "PEDIDO", "LISTO"] } },
      data: { deadline: pickupDeadline },
    }),
  ]);
  volver(c.season, { guardada: 1 });
}

/** Por si se han dado de alta socios antes de crear la campaña o se marcaron pagos después. */
export async function completarRegalosAction(formData: FormData) {
  await requireAdmin();
  const c = await prisma.giftCampaign.findUnique({ where: { id: str(formData, "id") } });
  if (!c) redirect("/admin/regalo");
  const creados = await crearRegalosDeCampania(c.id);
  volver(c.season, { completados: creados });
}

export async function recordarTallasAction(formData: FormData) {
  await requireAdmin();
  const c = await prisma.giftCampaign.findUnique({ where: { id: str(formData, "id") }, include: { product: true } });
  if (!c) redirect("/admin/regalo");
  const sinTalla = await prisma.giftAssignment.findMany({ where: { campaignId: c.id, status: "SIN_TALLA" }, include: { user: true } });
  const limite = c.sizeDeadline ?? c.pickupDeadline;
  for (const g of sinTalla) await recordarTallaRegalo({ email: g.user.email, nombre: g.user.name, prenda: c.product.name, deadline: limite });
  await prisma.giftAssignment.updateMany({ where: { id: { in: sinTalla.map((g) => g.id) } }, data: { lastReminderAt: new Date() } });
  volver(c.season, { recordados: sinTalla.length });
}

/** Pasa ahora al stock los regalos cuya fecha límite ya ha pasado (lo hace también la tarea diaria). */
export async function caducarRegalosAction(formData: FormData) {
  const admin = await requireAdmin();
  const { caducados, alStock } = await caducarRegalos(new Date(), admin.id);
  volver(str(formData, "season"), { caducados, alStock });
}
