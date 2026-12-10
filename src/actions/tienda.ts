"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireTienda } from "@/lib/auth";
import { reembolsar } from "@/lib/payments";
import { gastosProporcionales } from "@/lib/gastos";
import { avisarCambioTalla, avisarEntrega, avisarListoParaRecoger, avisarRechazo } from "@/lib/avisos";
import { nombrePrenda, regalosRecibidos } from "@/lib/regalos";
import { MOTIVOS_RECHAZO } from "@/lib/estados-tienda";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const entero = (fd: FormData, k: string) => Math.max(0, Math.floor(Number(fd.get(k)) || 0));
const volver = (ruta: string, params: Record<string, string | number>) => {
  revalidatePath("/admin/tienda", "layout");
  revalidatePath("/cuenta");
  redirect(`${ruta}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`);
};
const etiquetaPrenda = (i: { productName: string; variantLabel: string; quantity: number }) => `${i.quantity} × ${i.productName} (${i.variantLabel})`;

// ─── Solicitudes sin stock ───

export async function aceptarSolicitudesAction(formData: FormData) {
  const admin = await requireAdmin();
  const ids = formData.getAll("id").map(String);
  const { count } = await prisma.orderItem.updateMany({
    where: { id: { in: ids }, status: "SOLICITADA", order: { status: "PAID" } },
    data: { status: "ACEPTADA", decidedAt: new Date(), decidedById: admin.id },
  });
  volver("/admin/tienda/solicitudes", { aceptadas: count });
}

/** Rechaza una solicitud: devuelve lo pagado por esa prenda (con su parte de gastos de gestión) y avisa al cliente. */
export async function rechazarSolicitudAction(formData: FormData) {
  const admin = await requireAdmin();
  const id = str(formData, "id");
  const elegido = str(formData, "motivo");
  const otro = str(formData, "otroMotivo");
  const motivo = elegido === "Otro motivo" ? otro : elegido;
  if (!MOTIVOS_RECHAZO.includes(elegido as (typeof MOTIVOS_RECHAZO)[number]) || !motivo) {
    volver("/admin/tienda/solicitudes", { error: "Elige un motivo (y escríbelo si es «Otro motivo»)." });
  }

  const item = await prisma.orderItem.findUnique({ where: { id }, include: { order: true } });
  if (!item || !["SOLICITADA", "ACEPTADA"].includes(item.status)) volver("/admin/tienda/solicitudes", { error: "Esa solicitud ya no se puede rechazar." });

  const pago = await prisma.payment.findFirst({ where: { type: "ORDER", referenceId: item!.orderId, status: { in: ["SUCCEEDED", "REFUNDED"] } } });
  const importe = item!.unitPriceCents * item!.quantity;
  let devuelto = 0;
  if (pago) {
    const parteGastos = gastosProporcionales(importe, pago.amountCents - pago.feeCents, pago.feeCents);
    try {
      devuelto = await reembolsar(pago.id, importe + parteGastos, `Solicitud rechazada: ${motivo}`);
    } catch (e) {
      volver("/admin/tienda/solicitudes", { error: `No se pudo hacer el reembolso: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  await prisma.orderItem.update({
    where: { id },
    data: { status: "RECHAZADA", rejectReason: motivo, decidedAt: new Date(), decidedById: admin.id, refundedCents: devuelto },
  });
  await avisarRechazo({ email: item!.order.email, nombre: item!.order.fullName, prenda: etiquetaPrenda(item!), motivo, reembolsoCents: devuelto, orderId: item!.orderId });
  volver("/admin/tienda/solicitudes", { rechazada: 1 });
}

// ─── Pedidos al proveedor ───

/**
 * Crea el pedido al proveedor con todo lo que hay en «Productos a pedir»
 * (solicitudes aceptadas y regalos con talla) más las unidades extra para la tienda.
 */
export async function crearPedidoProveedorAction(formData: FormData) {
  const admin = await requireAdmin();
  const [clientes, regalos] = await Promise.all([
    prisma.orderItem.findMany({ where: { status: "ACEPTADA", supplierOrderId: null } }),
    prisma.giftAssignment.findMany({ where: { status: "PENDIENTE", supplierOrderId: null, variantId: { not: null } } }),
  ]);

  // Unidades extra: una casilla por variante («extra_<variantId>») y una línea libre
  const extras = new Map<string, number>();
  for (const [k, v] of formData.entries()) {
    if (!k.startsWith("extra_")) continue;
    const n = Math.max(0, Math.floor(Number(v) || 0));
    if (n) extras.set(k.slice(6), (extras.get(k.slice(6)) ?? 0) + n);
  }
  const libre = str(formData, "nuevaVariante");
  const libreCantidad = entero(formData, "nuevaCantidad");
  if (libre && libreCantidad) extras.set(libre, (extras.get(libre) ?? 0) + libreCantidad);

  if (!clientes.length && !regalos.length && !extras.size) volver("/admin/tienda/a-pedir", { error: "No hay nada que pedir." });

  const lineas = new Map<string, { forCustomers: number; forGifts: number; extra: number }>();
  const linea = (variantId: string) => lineas.get(variantId) ?? lineas.set(variantId, { forCustomers: 0, forGifts: 0, extra: 0 }).get(variantId)!;
  for (const c of clientes) linea(c.variantId).forCustomers += c.quantity;
  for (const g of regalos) linea(g.variantId!).forGifts += 1;
  for (const [variantId, n] of extras) linea(variantId).extra += n;

  const ultimo = await prisma.supplierOrder.findFirst({ orderBy: { number: "desc" }, select: { number: true } });
  const pedido = await prisma.$transaction(async (tx) => {
    const p = await tx.supplierOrder.create({
      data: {
        number: (ultimo?.number ?? 0) + 1,
        supplier: str(formData, "supplier") || null,
        notes: str(formData, "notes") || null,
        createdById: admin.id,
        lines: { create: [...lineas].map(([variantId, l]) => ({ variantId, ...l })) },
      },
    });
    await tx.orderItem.updateMany({ where: { id: { in: clientes.map((c) => c.id) } }, data: { status: "PEDIDA", supplierOrderId: p.id } });
    await tx.giftAssignment.updateMany({ where: { id: { in: regalos.map((g) => g.id) } }, data: { status: "PEDIDO", supplierOrderId: p.id } });
    return p;
  });
  volver(`/admin/tienda/proveedor/${pedido.id}`, { creado: 1 });
}

/**
 * Llegada (total o parcial) de un pedido al proveedor: las prendas de clientes y
 * los regalos marcados pasan a «listo para recoger» y se avisa a cada uno; las
 * unidades extra recibidas entran en el stock de la tienda.
 */
export async function recibirPedidoProveedorAction(formData: FormData) {
  const staff = await requireTienda();
  const id = str(formData, "id");
  const pedido = await prisma.supplierOrder.findUnique({ where: { id }, include: { lines: { include: { variant: { include: { product: true } } } } } });
  if (!pedido) volver("/admin/tienda/proveedor", { error: "Pedido no encontrado." });
  const ahora = new Date();

  const itemIds = formData.getAll("item").map(String);
  const regaloIds = formData.getAll("regalo").map(String);

  // Prendas de clientes
  const items = await prisma.orderItem.findMany({ where: { id: { in: itemIds }, supplierOrderId: id, status: "PEDIDA" }, include: { order: true } });
  for (const it of items) await prisma.orderItem.update({ where: { id: it.id }, data: { status: "LISTA", readyAt: ahora } });
  const porCliente = new Map<string, { email: string; nombre: string; prendas: string[] }>();
  for (const it of items) {
    const c = porCliente.get(it.order.email) ?? { email: it.order.email, nombre: it.order.fullName, prendas: [] };
    c.prendas.push(etiquetaPrenda(it));
    porCliente.set(it.order.email, c);
  }
  for (const c of porCliente.values()) await avisarListoParaRecoger(c);

  // Regalos: los caducados mientras llegaban van directos al stock
  const regalos = await prisma.giftAssignment.findMany({ where: { id: { in: regaloIds }, supplierOrderId: id } });
  const vigentes = regalos.filter((g) => g.status === "PEDIDO").map((g) => g.id);
  await regalosRecibidos(vigentes);
  for (const g of regalos.filter((g) => g.status === "CADUCADO" && g.variantId)) {
    await prisma.$transaction([
      prisma.productVariant.update({ where: { id: g.variantId! }, data: { stock: { increment: 1 } } }),
      prisma.stockMovement.create({ data: { variantId: g.variantId!, delta: 1, type: "REGALO_NO_RECOGIDO", note: `Regalo caducado recibido en el pedido nº ${pedido!.number}`, userId: staff.id } }),
      prisma.giftAssignment.update({ where: { id: g.id }, data: { supplierOrderId: null } }),
    ]);
  }

  // Unidades extra para la tienda
  for (const l of pedido!.lines) {
    const recibidas = Math.min(entero(formData, `extra_${l.id}`), l.extra - l.extraReceived);
    if (recibidas <= 0) continue;
    await prisma.$transaction([
      prisma.supplierOrderLine.update({ where: { id: l.id }, data: { extraReceived: { increment: recibidas } } }),
      prisma.productVariant.update({ where: { id: l.variantId }, data: { stock: { increment: recibidas } } }),
      prisma.stockMovement.create({ data: { variantId: l.variantId, delta: recibidas, type: "ENTRADA_PEDIDO", note: `Pedido al proveedor nº ${pedido!.number}`, userId: staff.id } }),
    ]);
  }

  // Si ya no queda nada por llegar, el pedido se da por recibido
  const [pendItems, pendRegalos, lineas] = await Promise.all([
    prisma.orderItem.count({ where: { supplierOrderId: id, status: "PEDIDA" } }),
    prisma.giftAssignment.count({ where: { supplierOrderId: id, status: { in: ["PEDIDO", "CADUCADO"] } } }),
    prisma.supplierOrderLine.findMany({ where: { supplierOrderId: id } }),
  ]);
  const completo = !pendItems && !pendRegalos && lineas.every((l) => l.extraReceived >= l.extra);
  if (completo) await prisma.supplierOrder.update({ where: { id }, data: { status: "RECIBIDO", receivedAt: ahora } });

  volver(`/admin/tienda/proveedor/${id}`, { recibidas: items.length + regalos.length, completo: completo ? 1 : 0 });
}

/** Lo que no ha llegado vuelve a «Productos a pedir» para incluirlo en otro pedido. */
export async function devolverAPedirAction(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "id");
  await prisma.$transaction([
    prisma.orderItem.updateMany({ where: { supplierOrderId: id, status: "PEDIDA" }, data: { status: "ACEPTADA", supplierOrderId: null } }),
    prisma.giftAssignment.updateMany({ where: { supplierOrderId: id, status: "PEDIDO" }, data: { status: "PENDIENTE", supplierOrderId: null } }),
    prisma.giftAssignment.updateMany({ where: { supplierOrderId: id, status: "CADUCADO" }, data: { supplierOrderId: null } }),
    prisma.supplierOrder.update({ where: { id }, data: { status: "RECIBIDO", receivedAt: new Date() } }),
  ]);
  volver(`/admin/tienda/proveedor/${id}`, { devuelto: 1 });
}

// ─── Entregas ───

/**
 * Entrega en el mostrador de una o varias prendas y regalos (alguien puede
 * recoger lo de varias personas). Cada titular recibe un correo con la entrega.
 */
export async function entregarAction(formData: FormData) {
  const staff = await requireTienda();
  const prendas = formData.getAll("prenda").map(String);
  const regalosIds = formData.getAll("regalo").map(String);
  const pickedUpBy = str(formData, "pickedUpBy").slice(0, 120) || null;
  const ahora = new Date();
  const vista = str(formData, "vista") || (regalosIds.length && !prendas.length ? "regalos" : "ropa");
  if (!prendas.length && !regalosIds.length) volver("/admin/tienda/entregas", { vista, q: str(formData, "q"), error: "Marca lo que vas a entregar." });

  const items = await prisma.orderItem.findMany({ where: { id: { in: prendas }, status: "LISTA" }, include: { order: true } });
  const regalos = await prisma.giftAssignment.findMany({
    where: { id: { in: regalosIds }, status: "LISTO" },
    include: { user: true, variant: true, campaign: { include: { product: true } } },
  });
  await prisma.$transaction([
    prisma.orderItem.updateMany({ where: { id: { in: items.map((i) => i.id) } }, data: { status: "ENTREGADA", deliveredAt: ahora, deliveredById: staff.id, pickedUpBy } }),
    prisma.giftAssignment.updateMany({ where: { id: { in: regalos.map((g) => g.id) } }, data: { status: "ENTREGADO", deliveredAt: ahora, deliveredById: staff.id, pickedUpBy } }),
  ]);

  // Un correo por titular y tipo
  const porTitular = new Map<string, { email: string; nombre: string; prendas: string[]; esRegalo: boolean }>();
  for (const it of items) {
    const k = `ropa:${it.order.email}`;
    const t = porTitular.get(k) ?? { email: it.order.email, nombre: it.order.fullName, prendas: [], esRegalo: false };
    t.prendas.push(etiquetaPrenda(it));
    porTitular.set(k, t);
  }
  for (const g of regalos) porTitular.set(`regalo:${g.user.email}`, { email: g.user.email, nombre: g.user.name, prendas: [nombrePrenda(g.campaign.product.name, g.variant)], esRegalo: true });
  for (const t of porTitular.values()) await avisarEntrega({ ...t, pickedUpBy, entregadoPor: staff.name });

  volver("/admin/tienda/entregas", { vista, entregado: items.length + regalos.length, q: str(formData, "q") });
}

/** Contacto del responsable de tienda que ven los socios para quedar con él. */
export async function guardarContactoTiendaAction(formData: FormData) {
  const staff = await requireTienda();
  await prisma.user.update({
    where: { id: staff.id },
    data: { shopContactPhone: str(formData, "phone").slice(0, 30) || null, shopContactNote: str(formData, "note").slice(0, 160) || null },
  });
  volver("/admin/tienda/entregas", { contacto: 1 });
}

/** Por si se marca una entrega por error. */
export async function deshacerEntregaAction(formData: FormData) {
  await requireTienda();
  const id = str(formData, "id");
  if (str(formData, "tipo") === "regalo") {
    await prisma.giftAssignment.updateMany({ where: { id, status: "ENTREGADO" }, data: { status: "LISTO", deliveredAt: null, deliveredById: null, pickedUpBy: null } });
  } else {
    await prisma.orderItem.updateMany({ where: { id, status: "ENTREGADA" }, data: { status: "LISTA", deliveredAt: null, deliveredById: null, pickedUpBy: null } });
  }
  volver("/admin/tienda/entregas", { vista: str(formData, "vista") || "ropa", q: str(formData, "q") });
}

/** Entrega un regalo anual pendiente sacando la prenda del stock de la tienda (p. ej. socios que se dan de alta tarde). */
export async function regaloDesdeStockAction(formData: FormData) {
  const staff = await requireTienda();
  const id = str(formData, "id");
  const g = await prisma.giftAssignment.findUnique({ where: { id }, include: { user: true, variant: true, campaign: { include: { product: true } } } });
  if (!g || !g.variantId || !["PENDIENTE", "SIN_TALLA"].includes(g.status)) volver("/admin/regalo", { error: "Ese regalo no se puede servir desde el stock." });
  const descontado = await prisma.productVariant.updateMany({ where: { id: g!.variantId!, stock: { gte: 1 } }, data: { stock: { decrement: 1 } } });
  if (!descontado.count) volver("/admin/regalo", { error: "No queda stock de esa talla." });
  await prisma.$transaction([
    prisma.stockMovement.create({ data: { variantId: g!.variantId!, delta: -1, type: "REGALO_ANUAL", note: `Regalo anual · ${g!.user.name}`, userId: staff.id } }),
    prisma.giftAssignment.update({ where: { id }, data: { status: "LISTO", readyAt: new Date(), remindersSent: 0 } }),
  ]);
  await avisarListoParaRecoger({ email: g!.user.email, nombre: g!.user.name, prendas: [nombrePrenda(g!.campaign.product.name, g!.variant)], esRegalo: true, deadline: g!.deadline });
  volver("/admin/regalo", { servido: 1 });
}

// ─── Stock ───

/** Prenda que regala el club: sale del stock y queda anotado a quién y por qué. */
/** Lo pueden hacer los administradores y los responsables de tienda. */
export async function regalarPrendaAction(formData: FormData) {
  const staff = await requireTienda();
  // Vuelve a la pantalla desde la que se regaló (stock para admins, entregas para la tienda)
  const desde = str(formData, "desde") === "entregas" ? "/admin/tienda/entregas" : "/admin/tienda";
  const variantId = str(formData, "variantId");
  const cantidad = Math.max(1, entero(formData, "cantidad"));
  const destinatario = str(formData, "destinatario");
  const motivo = str(formData, "motivo");
  if (!variantId) volver(desde, { error: "Elige la prenda y la talla." });
  if (!destinatario) volver(desde, { error: "Indica a quién se regala." });
  const descontado = await prisma.productVariant.updateMany({ where: { id: variantId, stock: { gte: cantidad } }, data: { stock: { decrement: cantidad } } });
  if (!descontado.count) volver(desde, { error: "No hay stock suficiente para regalar esa cantidad." });
  await prisma.stockMovement.create({
    data: { variantId, delta: -cantidad, type: "REGALO", note: `Regalo a ${destinatario}${motivo ? ` · ${motivo}` : ""}`, userId: staff.id },
  });
  volver(desde, { regalado: cantidad });
}

// ─── Horarios de recogida ───

export async function crearHorarioAction(formData: FormData) {
  await requireTienda();
  const fecha = str(formData, "date");
  const startTime = str(formData, "startTime");
  const endTime = str(formData, "endTime");
  const place = str(formData, "place");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime) || !place) {
    volver("/admin/tienda/horarios", { error: "Indica día, hora de inicio y fin, y lugar." });
  }
  // Repetir semanalmente: crea el mismo horario varias semanas seguidas
  const semanas = Math.min(26, Math.max(1, entero(formData, "semanas") || 1));
  const base = new Date(`${fecha}T12:00:00`);
  await prisma.pickupSlot.createMany({
    data: Array.from({ length: semanas }, (_, i) => ({
      date: new Date(base.getTime() + i * 7 * 24 * 60 * 60 * 1000),
      startTime,
      endTime,
      place,
      notes: str(formData, "notes") || null,
    })),
  });
  volver("/admin/tienda/horarios", { creados: semanas });
}

export async function borrarHorarioAction(formData: FormData) {
  await requireTienda();
  await prisma.pickupSlot.deleteMany({ where: { id: str(formData, "id") } });
  volver("/admin/tienda/horarios", { borrado: 1 });
}

// ─── Cambios de talla ───

/**
 * Aprueba o rechaza un cambio de talla. Si la prenda ya está en el club (o entregada
 * y la traen para cambiarla), la talla nueva sale del stock y la antigua vuelve a él.
 */
export async function resolverCambioTallaAction(formData: FormData) {
  const staff = await requireTienda();
  const id = str(formData, "id");
  const aprobar = str(formData, "decision") === "aprobar";
  const nota = str(formData, "nota") || null;
  const c = await prisma.sizeChangeRequest.findUnique({
    where: { id },
    include: {
      orderItem: { include: { order: true } },
      giftAssignment: { include: { user: true, campaign: { include: { product: true } } } },
    },
  });
  if (!c || c.status !== "PENDIENTE") volver("/admin/tienda/cambios", { error: "Ese cambio ya está resuelto." });
  const [desde, hasta] = await Promise.all([
    prisma.productVariant.findUnique({ where: { id: c!.fromVariantId }, include: { product: true } }),
    prisma.productVariant.findUnique({ where: { id: c!.toVariantId }, include: { product: true } }),
  ]);
  const unidades = c!.orderItem?.quantity ?? 1;
  const etiqueta = (v: typeof desde) => (v ? [v.color, v.size].filter(Boolean).join(" · ") : "");
  const descripcion = `${hasta?.product.name}: de ${etiqueta(desde)} a ${etiqueta(hasta)}`;
  const destinatario = c!.orderItem ? { email: c!.orderItem.order.email, nombre: c!.orderItem.order.fullName } : { email: c!.giftAssignment!.user.email, nombre: c!.giftAssignment!.user.name };

  if (!aprobar) {
    await prisma.sizeChangeRequest.update({ where: { id }, data: { status: "RECHAZADO", resolvedById: staff.id, resolvedAt: new Date(), note: nota } });
    await avisarCambioTalla({ ...destinatario, prenda: descripcion, aprobado: false, nota });
    volver("/admin/tienda/cambios", { rechazado: 1 });
  }

  const ok = await prisma.$transaction(async (tx) => {
    const sale = await tx.productVariant.updateMany({ where: { id: c!.toVariantId, stock: { gte: unidades } }, data: { stock: { decrement: unidades } } });
    if (!sale.count) return false;
    await tx.productVariant.update({ where: { id: c!.fromVariantId }, data: { stock: { increment: unidades } } });
    await tx.stockMovement.createMany({
      data: [
        { variantId: c!.toVariantId, delta: -unidades, type: "CAMBIO_TALLA", note: `Cambio de talla · ${destinatario.nombre}`, userId: staff.id },
        { variantId: c!.fromVariantId, delta: unidades, type: "CAMBIO_TALLA", note: `Cambio de talla · ${destinatario.nombre}`, userId: staff.id },
      ],
    });
    if (c!.orderItemId) await tx.orderItem.update({ where: { id: c!.orderItemId }, data: { variantId: c!.toVariantId, variantLabel: etiqueta(hasta) } });
    if (c!.giftAssignmentId) await tx.giftAssignment.update({ where: { id: c!.giftAssignmentId }, data: { variantId: c!.toVariantId } });
    await tx.sizeChangeRequest.update({ where: { id }, data: { status: "APROBADO", resolvedById: staff.id, resolvedAt: new Date(), note: nota } });
    return true;
  });
  if (!ok) volver("/admin/tienda/cambios", { error: "No hay stock de la talla nueva. Puedes rechazar el cambio o esperar a que llegue." });
  await avisarCambioTalla({ ...destinatario, prenda: descripcion, aprobado: true });
  volver("/admin/tienda/cambios", { aprobado: 1 });
}

/** Una solicitud que ya tiene stock (p. ej. llegaron unidades extra) se sirve directamente desde la tienda. */
export async function servirSolicitudDesdeStockAction(formData: FormData) {
  const admin = await requireAdmin();
  const id = str(formData, "id");
  const item = await prisma.orderItem.findUnique({ where: { id }, include: { order: true } });
  if (!item || !["SOLICITADA", "ACEPTADA"].includes(item.status)) volver("/admin/tienda/solicitudes", { error: "Esa solicitud ya no está pendiente." });
  const ok = await prisma.$transaction(async (tx) => {
    const d = await tx.productVariant.updateMany({ where: { id: item!.variantId, stock: { gte: item!.quantity } }, data: { stock: { decrement: item!.quantity } } });
    if (!d.count) return false;
    await tx.stockMovement.create({ data: { variantId: item!.variantId, delta: -item!.quantity, type: "VENTA", note: `Solicitud servida del stock · pedido ${item!.orderId.slice(-8).toUpperCase()}`, userId: admin.id } });
    await tx.orderItem.update({ where: { id }, data: { status: "LISTA", readyAt: new Date(), decidedAt: new Date(), decidedById: admin.id } });
    return true;
  });
  if (!ok) volver("/admin/tienda/solicitudes", { error: "Ya no queda stock suficiente." });
  await avisarListoParaRecoger({ email: item!.order.email, nombre: item!.order.fullName, prendas: [etiquetaPrenda(item!)] });
  volver("/admin/tienda/solicitudes", { servida: 1 });
}
