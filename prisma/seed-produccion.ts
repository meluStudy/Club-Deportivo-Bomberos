/**
 * Arranque de la web REAL: sin cuentas ni contenidos de ejemplo.
 *
 *   ADMIN_EMAIL="…" ADMIN_PASSWORD="…" ADMIN_NAME="…" npm run db:seed:produccion
 *
 * Crea el primer administrador, las secciones del club con sus responsables y
 * las modalidades de cuota. Se puede ejecutar varias veces: no duplica nada ni
 * toca lo que ya exista (socios, pedidos, noticias…).
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { SECCIONES_CLUB, descripcionSeccion } from "./secciones";

const prisma = new PrismaClient();

// Modalidades de cuota. Los precios hay que confirmarlos con el club antes de abrir las altas.
const CUOTAS = [
  { slug: "bombero", name: "Socio bombero", priceCents: 6000, description: "Para miembros del Cuerpo de Bomberos del Ayuntamiento de Madrid, en activo o jubilados." },
  { slug: "familiar", name: "Socio familiar", priceCents: 4000, description: "Para familiares directos de bomberos socios." },
  { slug: "simpatizante", name: "Socio simpatizante", priceCents: 3000, description: "Para cualquier persona que quiera apoyar y participar en la vida del club." },
];

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 10) {
    throw new Error("Indica ADMIN_EMAIL y ADMIN_PASSWORD (mínimo 10 caracteres) para crear el primer administrador.");
  }

  await prisma.user.upsert({
    where: { email },
    update: { role: "ADMIN" },
    create: { email, name: process.env.ADMIN_NAME?.trim() || "Administración del club", passwordHash: await bcrypt.hash(password, 12), role: "ADMIN" },
  });

  for (const [i, s] of SECCIONES_CLUB.entries()) {
    const existente = await prisma.section.findUnique({ where: { slug: s.slug } });
    if (existente) {
      await prisma.section.update({ where: { slug: s.slug }, data: { name: s.name, coach: s.responsables, order: i, active: true } });
    } else {
      await prisma.section.create({
        data: { slug: s.slug, name: s.name, icon: s.icon, tagline: s.tagline, description: descripcionSeccion(s), schedule: "[]", coach: s.responsables, order: i, coverImage: `/images/sections/${s.slug}.svg` },
      });
    }
  }

  for (const c of CUOTAS) {
    await prisma.membershipPlan.upsert({ where: { slug: c.slug }, update: {}, create: { ...c, benefits: "[]" } });
  }

  console.log(`✅ Web lista para empezar: administrador ${email}, ${SECCIONES_CLUB.length} secciones y ${CUOTAS.length} modalidades de cuota.`);
  console.log("   Siguiente paso: importar la lista de socios desde Admin → Socios.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
