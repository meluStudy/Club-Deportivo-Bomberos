"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { isAdmin, requireAdmin, requireStaff } from "@/lib/auth";
import { slugify } from "@/lib/utils";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const num = (fd: FormData, k: string) => Number(String(fd.get(k) ?? "0").replace(",", "."));
const cents = (fd: FormData, k: string) => Math.round(num(fd, k) * 100);
const optCents = (fd: FormData, k: string) => (str(fd, k) === "" ? null : cents(fd, k));

function refresh() {
  revalidatePath("/", "layout");
}

// ─── Stock ───
export async function updateStockAction(formData: FormData) {
  const admin = await requireAdmin();
  const id = str(formData, "variantId");
  const stock = Math.max(0, Math.floor(num(formData, "stock")));
  const antes = await prisma.productVariant.findUnique({ where: { id }, select: { stock: true } });
  if (!antes || antes.stock === stock) return;
  await prisma.$transaction([
    prisma.productVariant.update({ where: { id }, data: { stock } }),
    prisma.stockMovement.create({ data: { variantId: id, delta: stock - antes.stock, type: "AJUSTE", note: "Ajuste manual del stock", userId: admin.id } }),
  ]);
  refresh();
}

export async function toggleProductAction(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "id");
  const p = await prisma.product.findUnique({ where: { id } });
  if (p) await prisma.product.update({ where: { id }, data: { active: !p.active } });
  refresh();
}

export async function upsertProductAction(formData: FormData) {
  const admin = await requireAdmin();
  const id = str(formData, "id");
  const name = str(formData, "name");
  const data = {
    name,
    slug: str(formData, "slug") || slugify(name),
    category: str(formData, "category") || "General",
    description: str(formData, "description"),
    priceCents: cents(formData, "price"),
    memberPriceCents: optCents(formData, "memberPrice"),
    images: JSON.stringify(str(formData, "image") ? [str(formData, "image")] : []),
    featured: formData.get("featured") === "on",
    allowRequests: formData.get("allowRequests") === "on",
    active: formData.get("active") !== "off",
  };
  const variantsRaw = str(formData, "variants"); // líneas "Talla|Color|Stock"
  const product = id ? await prisma.product.update({ where: { id }, data }) : await prisma.product.create({ data });
  if (variantsRaw) {
    for (const line of variantsRaw.split("\n")) {
      const [size, color, stock] = line.split("|").map((s) => s?.trim());
      if (!size && !color) continue;
      const sku = `${product.slug}-${color || "unico"}-${size || "unica"}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const nuevo = Math.max(0, Number(stock) || 0);
      const previa = await prisma.productVariant.findUnique({ where: { sku }, select: { stock: true } });
      const v = await prisma.productVariant.upsert({
        where: { sku },
        update: { stock: nuevo, size: size || null, color: color || null },
        create: { productId: product.id, sku, size: size || null, color: color || null, stock: nuevo },
      });
      const delta = nuevo - (previa?.stock ?? 0);
      if (delta) await prisma.stockMovement.create({ data: { variantId: v.id, delta, type: "AJUSTE", note: previa ? "Ajuste desde la ficha del producto" : "Alta de la talla", userId: admin.id } });
    }
  }
  refresh();
}

// ─── Pedidos ───
export async function updateOrderStatusAction(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "id");
  const status = str(formData, "status") as "PENDING" | "PAID" | "SHIPPED" | "DELIVERED" | "CANCELLED";
  await prisma.order.update({ where: { id }, data: { status } });
  refresh();
}

// ─── Noticias ───
/**
 * Noticias: el administrador publica en cualquier sección o como noticia general
 * del club; los responsables de sección, en la suya o como general; los de
 * tienda, como generales. Cada uno edita lo suyo.
 */
const puedePublicarEn = (staff: Awaited<ReturnType<typeof requireStaff>>, sectionId: string | null) =>
  isAdmin(staff) || sectionId === null || sectionId === staff.managedSectionId;
const puedeEditar = (staff: Awaited<ReturnType<typeof requireStaff>>, post: { sectionId: string | null; authorId: string | null }) =>
  isAdmin(staff) || post.authorId === staff.id || (Boolean(post.sectionId) && post.sectionId === staff.managedSectionId);

export async function upsertPostAction(formData: FormData) {
  const admin = await requireStaff();
  const id = str(formData, "id");
  const title = str(formData, "title");
  const sectionId = str(formData, "sectionId") || null;
  if (!puedePublicarEn(admin, sectionId)) return;
  if (id) {
    const current = await prisma.post.findUnique({ where: { id } });
    if (!current || !puedeEditar(admin, current)) return;
  }
  const data = {
    title,
    slug: str(formData, "slug") || slugify(title),
    excerpt: str(formData, "excerpt"),
    content: str(formData, "content"),
    coverImage: str(formData, "image") || null,
    sectionId,
    featured: formData.get("featured") === "on",
    publishedAt: formData.get("published") === "on" ? new Date() : null,
  };
  if (id) {
    const existing = await prisma.post.findUnique({ where: { id } });
    await prisma.post.update({ where: { id }, data: { ...data, publishedAt: data.publishedAt ? existing?.publishedAt ?? data.publishedAt : null } });
  } else await prisma.post.create({ data: { ...data, authorId: admin.id } });
  refresh();
}

export async function deletePostAction(formData: FormData) {
  const staff = await requireStaff();
  const post = await prisma.post.findUnique({ where: { id: str(formData, "id") } });
  if (!post || !puedeEditar(staff, post)) return;
  await prisma.post.delete({ where: { id: post.id } });
  refresh();
}

// ─── Socios / usuarios ───
export async function setUserRoleAction(formData: FormData) {
  const admin = await requireAdmin();
  const id = str(formData, "id");
  const role = str(formData, "role") as "ADMIN" | "SOCIO" | "PARTICIPANTE";
  const managedSectionId = str(formData, "managedSectionId") || null;
  const shopManager = formData.get("shopManager") === "on";
  if (id === admin.id) return;
  await prisma.user.update({ where: { id }, data: { role, managedSectionId, shopManager } });
  refresh();
}


export async function markMessageReadAction(formData: FormData) {
  await requireAdmin();
  await prisma.contactMessage.update({ where: { id: str(formData, "id") }, data: { read: true } });
  refresh();
}

// ─── Secciones ───

/**
 * Página de una sección: el responsable edita la suya; el administrador, todas
 * (y además el nombre y si se muestra en la web).
 */
export async function updateSectionAction(formData: FormData) {
  const staff = await requireStaff();
  const id = str(formData, "id");
  const section = await prisma.section.findUnique({ where: { id } });
  if (!section || !(isAdmin(staff) || staff.managedSectionId === id)) return;

  // Horarios: una línea por horario, «Día | Hora | Lugar»
  const schedule = str(formData, "schedule")
    .split("\n")
    .map((l) => l.split("|").map((x) => x.trim()))
    .filter(([day]) => day)
    .slice(0, 20)
    .map(([day, time = "", place = ""]) => ({ day, time, place }));
  const email = str(formData, "contactEmail").toLowerCase();

  await prisma.section.update({
    where: { id },
    data: {
      tagline: str(formData, "tagline").slice(0, 160) || section.tagline,
      description: str(formData, "description").slice(0, 20000) || section.description,
      schedule: JSON.stringify(schedule),
      coach: str(formData, "coach").slice(0, 200) || null,
      contactEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
      coverImage: str(formData, "image") || section.coverImage,
      ...(isAdmin(staff) ? { name: str(formData, "name") || section.name, active: formData.get("active") === "on" } : {}),
    },
  });
  revalidatePath(`/secciones/${section.slug}`);
  refresh();
}
