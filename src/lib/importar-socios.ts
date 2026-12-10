import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { hashPassword } from "./auth";
import { activarCuota, cuotaParaTemporada } from "./socios";
import { asegurarRegalo } from "./regalos";

/** Lee un CSV de Excel (separado por «;» o «,», con comillas) y devuelve filas con cabeceras normalizadas. */
export function leerCsv(texto: string) {
  const limpio = texto.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const primera = limpio.split("\n", 1)[0] ?? "";
  const sep = (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ";" : ",";

  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = "";
  let comillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (comillas) {
      if (c === '"' && limpio[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ""; }
    else if (c === "\n") { fila.push(campo); filas.push(fila); fila = []; campo = ""; }
    else campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }

  const normaliza = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[º°.]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const [cabecera, ...datos] = filas.filter((f) => f.some((c) => c.trim()));
  if (!cabecera) return [];
  const claves = cabecera.map(normaliza);
  return datos.map((f) => Object.fromEntries(claves.map((k, i) => [k, (f[i] ?? "").trim()])));
}

const SINONIMOS: Record<string, string[]> = {
  nombre: ["nombre", "nombre_completo", "nombre_y_apellidos", "socio"],
  apellidos: ["apellidos", "apellido"],
  email: ["email", "correo", "correo_electronico", "e_mail", "mail"],
  dni: ["dni", "nif", "dni_nie", "nie"],
  telefono: ["telefono", "movil", "tlf", "telefono_movil", "tel"],
  nacimiento: ["fecha_nacimiento", "fecha_de_nacimiento", "nacimiento"],
  numero: ["numero_socio", "n_socio", "num_socio", "numero", "n"],
  modalidad: ["modalidad", "tipo", "tipo_de_socio", "cuota", "plan"],
  bombero: ["bombero", "es_bombero"],
  talla: ["talla", "talla_camiseta"],
  perfil: ["perfil", "rol", "responsable", "cargo"],
};
const campo = (fila: Record<string, string>, nombre: string) => SINONIMOS[nombre].map((k) => fila[k]).find((v) => v) ?? "";

function fecha(v: string) {
  const m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/) ?? null;
  if (m) return new Date(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T12:00:00`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00`);
  return null;
}
const siNo = (v: string) => /^(s[ií]|x|1|true|verdadero)$/i.test(v.trim());
const sinTildes = (v: string) => v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^seccion de\s+/, "").trim();

/**
 * Columna «perfil»: «administrador», «tienda» y/o el nombre de la sección que
 * dirige (separados por comas). Ej.: «tienda, montaña».
 */
function leerPerfil(valor: string, secciones: { id: string; slug: string; name: string }[]) {
  const res: { admin: boolean; tienda: boolean; seccionId: string | null; desconocidos: string[] } = { admin: false, tienda: false, seccionId: null, desconocidos: [] };
  for (const parte of valor.split(/[,;+/]| y responsable de /i).map(sinTildes).filter(Boolean)) {
    if (/^admin/.test(parte)) res.admin = true;
    else if (/tienda/.test(parte)) res.tienda = true;
    else if (/^socio/.test(parte)) continue;
    else {
      // Primero coincidencia exacta («fútbol» no debe acabar en «fútbol sala»), luego por el principio del nombre
      const s =
        secciones.find((x) => x.slug === parte.replace(/\s+/g, "-") || sinTildes(x.name) === parte) ??
        secciones.find((x) => sinTildes(x.name).startsWith(parte));
      if (s && !res.seccionId) res.seccionId = s.id;
      else res.desconocidos.push(parte);
    }
  }
  return res;
}

export type ResultadoImportacion = { creados: number; actualizados: number; alCorriente: number; errores: string[] };

/**
 * Importa socios al corriente de una temporada: crea la cuenta si no existe (sin
 * contraseña: se la crean con el enlace del correo de bienvenida), marca la cuota
 * como pagada y les asigna el regalo anual si ya hay campaña.
 */
export async function importarSocios(texto: string, opts: { season: number; planId: string; invitar: boolean; adminId: string }): Promise<ResultadoImportacion> {
  const filas = leerCsv(texto);
  const planes = await prisma.membershipPlan.findMany();
  const secciones = await prisma.section.findMany({ select: { id: true, slug: true, name: true } });
  const res: ResultadoImportacion = { creados: 0, actualizados: 0, alCorriente: 0, errores: [] };
  // Una contraseña aleatoria que nadie conoce, igual para todas las cuentas nuevas: cifrarla una sola vez ahorra minutos
  const sinContrasena = await hashPassword(randomBytes(24).toString("base64url"));

  for (const [i, fila] of filas.entries()) {
    const linea = i + 2;
    const email = campo(fila, "email").toLowerCase();
    const nombre = [campo(fila, "nombre"), campo(fila, "apellidos")].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { res.errores.push(`Fila ${linea}: correo no válido («${email || "vacío"}»)`); continue; }
    if (nombre.length < 2) { res.errores.push(`Fila ${linea}: falta el nombre`); continue; }

    const modalidad = campo(fila, "modalidad").toLowerCase();
    const plan = (modalidad && planes.find((p) => p.slug === modalidad || p.name.toLowerCase().includes(modalidad))) || planes.find((p) => p.id === opts.planId);
    if (!plan) { res.errores.push(`Fila ${linea}: modalidad «${modalidad}» desconocida`); continue; }

    const datos = {
      phone: campo(fila, "telefono") || undefined,
      dni: campo(fila, "dni").toUpperCase() || undefined,
      birthDate: fecha(campo(fila, "nacimiento")) ?? undefined,
      shirtSize: campo(fila, "talla").toUpperCase() || undefined,
      ...(campo(fila, "bombero") ? { isFirefighter: siNo(campo(fila, "bombero")) } : {}),
    };

    const perfilTexto = campo(fila, "perfil");
    const perfil = perfilTexto ? leerPerfil(perfilTexto, secciones) : null;
    if (perfil?.desconocidos.length) res.errores.push(`Fila ${linea}: perfil «${perfil.desconocidos.join(", ")}» no reconocido (se importa como socio)`);
    const permisos = perfil
      ? { shopManager: perfil.tienda, managedSectionId: perfil.seccionId, ...(perfil.admin ? { role: "ADMIN" as const } : {}) }
      : {};

    try {
      const existente = await prisma.user.findUnique({ where: { email } });
      const user = existente
        ? await prisma.user.update({ where: { id: existente.id }, data: { ...datos, ...permisos } })
        : await prisma.user.create({ data: { email, name: nombre, passwordHash: sinContrasena, role: "SOCIO", invitePending: opts.invitar, ...datos, ...permisos } });
      if (existente) res.actualizados++;
      else res.creados++;

      const numero = Number(campo(fila, "numero")) || undefined;
      const libre = numero ? !(await prisma.membership.findFirst({ where: { season: opts.season, memberNumber: numero, NOT: { userId: user.id } } })) : false;
      await prisma.$transaction(async (tx) => {
        const m = await cuotaParaTemporada(tx, { userId: user.id, season: opts.season, planId: plan.id, amountCents: plan.priceCents, memberNumber: libre ? numero : undefined });
        if (m.status !== "ACTIVE") await activarCuota(tx, m.id, { paymentMethod: "importacion", markedById: opts.adminId });
      });
      if (numero && !libre) res.errores.push(`Fila ${linea}: el nº de socio ${numero} ya lo tenía otra persona; se ha asignado otro`);
      res.alCorriente++;
      await asegurarRegalo(user.id, opts.season, { tardio: false });
    } catch (e) {
      res.errores.push(`Fila ${linea}: ${e instanceof Error ? e.message.split("\n").pop() : String(e)}`);
    }
  }
  return res;
}
