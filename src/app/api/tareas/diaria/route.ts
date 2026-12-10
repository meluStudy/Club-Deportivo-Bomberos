import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { caducarRegalos, enviarRecordatoriosRegalo } from "@/lib/regalos";
import { enviarInvitacionesPendientes } from "@/lib/cuentas";

export const dynamic = "force-dynamic";

/**
 * Tarea programada diaria (en Coolify: «Scheduled Tasks», una vez al día):
 *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<dominio>/api/tareas/diaria
 *
 * - Recordatorios del regalo anual: elegir talla y recogerlo antes de la fecha límite.
 * - Regalos no recogidos a tiempo: pasan al stock de la tienda.
 * - Correos de bienvenida pendientes de socios importados (por tandas).
 * Se puede ejecutar varias veces: no repite avisos ni mueve el stock dos veces.
 */
function autorizada(req: Request) {
  const clave = process.env.CRON_SECRET;
  if (!clave || clave.length < 16) return false;
  const recibida = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(recibida);
  const b = Buffer.from(clave);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function ejecutar(req: Request) {
  if (!autorizada(req)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const ahora = new Date();
  const caducidad = await caducarRegalos(ahora);
  const recordatorios = await enviarRecordatoriosRegalo(ahora);
  const invitaciones = await enviarInvitacionesPendientes(150);
  return NextResponse.json({
    ok: true,
    fecha: ahora.toISOString(),
    recordatorios,
    regalosCaducados: caducidad.caducados,
    prendasAlStock: caducidad.alStock,
    invitacionesEnviadas: invitaciones.enviados,
    invitacionesPendientes: invitaciones.quedan,
  });
}

export const GET = ejecutar;
export const POST = ejecutar;
