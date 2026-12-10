import "server-only";
import { prisma } from "./prisma";
import { enviarCorreo } from "./mail";
import { site } from "./site";
import { formatDate, formatPrice } from "./utils";

const nombrePila = (nombre: string) => nombre.split(" ")[0];
const referencia = (id: string) => id.slice(-8).toUpperCase();

/** Responsables de tienda que han dejado su contacto para quedar con ellos. */
export function contactosTienda() {
  return prisma.user.findMany({
    where: { shopManager: true, OR: [{ shopContactPhone: { not: null } }, { shopContactNote: { not: null } }] },
    select: { id: true, name: true, shopContactPhone: true, shopContactNote: true },
    orderBy: { name: "asc" },
  });
}

/** Cómo recoger: próximos horarios y contacto de los responsables de tienda, para los correos. */
export async function textoHorarios(maximo = 4) {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const [horarios, contactos] = await Promise.all([
    prisma.pickupSlot.findMany({ where: { date: { gte: hoy } }, orderBy: { date: "asc" }, take: maximo }),
    contactosTienda(),
  ]);
  const partes: string[] = [];
  if (horarios.length) {
    partes.push(
      "Puedes pasar a recogerlo en estos horarios:\n" +
        horarios.map((h) => `· ${formatDate(h.date, { weekday: "long", day: "numeric", month: "long" })}, de ${h.startTime} a ${h.endTime} · ${h.place}`).join("\n"),
    );
  }
  if (contactos.length) {
    partes.push(
      "Para quedar, escribe a cualquiera de los responsables de tienda:\n" +
        contactos.map((c) => `· ${c.name}${c.shopContactPhone ? ` · ${c.shopContactPhone}` : ""}${c.shopContactNote ? ` (${c.shopContactNote})` : ""}`).join("\n"),
    );
  }
  return partes.join("\n\n") || "Te avisaremos de cómo y cuándo recogerlo.";
}

const lineasGastos = (baseCents: number, feeCents: number, totalCents: number) =>
  `Importe: ${formatPrice(baseCents)}\nGastos de gestión: ${formatPrice(feeCents)}\nTotal pagado: ${formatPrice(totalCents)}`;

/** Justificante tras cualquier pago completado. */
export async function avisarPagoCompletado(paymentId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { user: true } });
  if (!payment || payment.amountCents === 0) return;
  const base = payment.amountCents - payment.feeCents;

  if (payment.type === "ORDER") {
    const order = await prisma.order.findUnique({ where: { id: payment.referenceId }, include: { items: true } });
    if (!order) return;
    const enClub = order.items.filter((i) => i.status === "LISTA");
    const encargo = order.items.filter((i) => i.status === "SOLICITADA");
    const linea = (i: (typeof order.items)[number]) => `· ${i.quantity} × ${i.productName} (${i.variantLabel}) — ${formatPrice(i.unitPriceCents * i.quantity)}`;
    const partes = [`Hola ${nombrePila(order.fullName)}:`, `Hemos recibido el pago de tu pedido ${referencia(order.id)}. Gracias por vestir los colores del club.`];
    if (enClub.length) {
      partes.push(`Ya está en el club, lista para recoger:\n${enClub.map(linea).join("\n")}`);
      if (order.shippingMethod === "recogida") partes.push(await textoHorarios());
    }
    if (encargo.length)
      partes.push(
        `Por encargo (no había stock):\n${encargo.map(linea).join("\n")}\n\nEl club revisará la solicitud y la pedirá al proveedor. Te avisaremos cuando llegue. Si no se pudiera servir, te devolveremos el importe.`,
      );
    partes.push(lineasGastos(base, payment.feeCents, payment.amountCents));
    await enviarCorreo({
      to: order.email,
      subject: `Pedido ${referencia(order.id)} pagado`,
      template: "pedido-pagado",
      text: partes.join("\n\n"),
      action: { label: "Ver mi pedido", url: `${site.url}/tienda/pedido/${order.id}` },
      meta: { orderId: order.id, paymentId },
    });
    return;
  }

  if (payment.type === "EVENT") {
    const r = await prisma.eventRegistration.findUnique({ where: { id: payment.referenceId }, include: { user: true, event: true } });
    if (!r) return;
    await enviarCorreo({
      to: r.user.email,
      subject: `Inscripción confirmada: ${r.event.title}`,
      template: "inscripcion-confirmada",
      text: `Hola ${nombrePila(r.user.name)}:\n\nTu inscripción en ${r.event.title}${r.ticketName ? ` (${r.ticketName})` : ""} está confirmada.\n\nFecha: ${formatDate(r.event.startsAt, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}\nLugar: ${r.event.location}\n\n${lineasGastos(base, payment.feeCents, payment.amountCents)}`,
      action: { label: "Ver el evento", url: `${site.url}/${r.event.slug}` },
      meta: { registrationId: r.id, paymentId },
    });
    return;
  }

  if (payment.type === "MEMBERSHIP") {
    const m = await prisma.membership.findUnique({ where: { id: payment.referenceId }, include: { user: true, plan: true } });
    if (!m) return;
    await enviarCorreo({
      to: m.user.email,
      subject: `Cuota de socio ${m.season} pagada`,
      template: "cuota-pagada",
      text: `Hola ${nombrePila(m.user.name)}:\n\nYa estás al corriente de la cuota de la temporada ${m.season} (${m.plan.name}). Tu número de socio es el ${m.memberNumber}.\n\n${lineasGastos(base, payment.feeCents, payment.amountCents)}`,
      action: { label: "Ver mi carné de socio", url: `${site.url}/cuenta` },
      meta: { membershipId: m.id, paymentId },
    });
  }
}

export async function avisarRechazo(opts: { email: string; nombre: string; prenda: string; motivo: string; reembolsoCents: number; orderId: string }) {
  await enviarCorreo({
    to: opts.email,
    subject: "No podemos servir tu solicitud",
    template: "solicitud-rechazada",
    text: `Hola ${nombrePila(opts.nombre)}:\n\nSentimos decirte que no podemos servir esta prenda que solicitaste:\n· ${opts.prenda}\n\nMotivo: ${opts.motivo}.\n\nTe hemos devuelto ${formatPrice(opts.reembolsoCents)} a la misma tarjeta con la que pagaste. Según tu banco, puede tardar de 5 a 10 días en aparecer.`,
    action: { label: "Ver mi pedido", url: `${site.url}/tienda/pedido/${opts.orderId}` },
    meta: { orderId: opts.orderId },
  });
}

/** Avisa de que una o varias prendas ya han llegado al club. */
export async function avisarListoParaRecoger(opts: { email: string; nombre: string; prendas: string[]; esRegalo?: boolean; deadline?: Date | null }) {
  const plazo = opts.deadline ? `\n\nTienes hasta el ${formatDate(opts.deadline)} para recogerlo.` : "";
  await enviarCorreo({
    to: opts.email,
    subject: opts.esRegalo ? "Tu regalo de socio ya está en el club" : "Tu ropa ya está en el club",
    template: opts.esRegalo ? "regalo-listo" : "ropa-lista",
    text: `Hola ${nombrePila(opts.nombre)}:\n\n${opts.esRegalo ? "Ya ha llegado tu regalo anual de socio" : "Ya ha llegado lo que pediste"}:\n${opts.prendas.map((p) => `· ${p}`).join("\n")}${plazo}\n\n${await textoHorarios()}`,
    action: { label: "Ver en mi cuenta", url: `${site.url}/cuenta` },
  });
}

export async function recordarRegalo(opts: { email: string; nombre: string; prenda: string; deadline: Date; dias: number }) {
  await enviarCorreo({
    to: opts.email,
    subject: opts.dias <= 2 ? "Último aviso: recoge tu regalo de socio" : "Recuerda recoger tu regalo de socio",
    template: "regalo-recordatorio",
    text: `Hola ${nombrePila(opts.nombre)}:\n\nTu regalo anual de socio (${opts.prenda}) te espera en el club. Tienes hasta el ${formatDate(opts.deadline)} para recogerlo: ${opts.dias === 1 ? "queda 1 día" : `quedan ${opts.dias} días`}.\n\nSi no se recoge a tiempo, la prenda pasará a la tienda del club.\n\n${await textoHorarios()}`,
    action: { label: "Ver mi regalo", url: `${site.url}/cuenta` },
  });
}

export async function recordarTallaRegalo(opts: { email: string; nombre: string; prenda: string; deadline: Date }) {
  await enviarCorreo({
    to: opts.email,
    subject: "Elige la talla de tu regalo de socio",
    template: "regalo-talla",
    text: `Hola ${nombrePila(opts.nombre)}:\n\nEste año el regalo para los socios es: ${opts.prenda}. Para pedirte la tuya necesitamos saber tu talla.\n\nPuedes elegirla en tu cuenta hasta el ${formatDate(opts.deadline)}.`,
    action: { label: "Elegir mi talla", url: `${site.url}/cuenta#regalo` },
  });
}

export async function avisarCuentaCreada(opts: { email: string; nombre: string; url: string; diasValidez: number }) {
  await enviarCorreo({
    to: opts.email,
    subject: "Ya tienes tu cuenta en la web del club",
    template: "cuenta-creada",
    text: `Hola ${nombrePila(opts.nombre)}:\n\nHemos creado tu cuenta de socio en la nueva web del ${site.name}, con este mismo correo.\n\nDesde ella verás si estás al corriente de la cuota, podrás elegir la talla de tu regalo anual, comprar en la tienda con precio de socio e inscribirte en los eventos.\n\nSolo tienes que crear tu contraseña con el botón de abajo. El enlace vale durante ${opts.diasValidez} días; si caduca, pide uno nuevo desde «¿Has olvidado tu contraseña?».`,
    action: { label: "Crear mi contraseña", url: opts.url },
  });
}

export async function avisarCambioTalla(opts: { email: string; nombre: string; prenda: string; aprobado: boolean; nota?: string | null }) {
  await enviarCorreo({
    to: opts.email,
    subject: opts.aprobado ? "Cambio de talla hecho" : "No hemos podido cambiarte la talla",
    template: "cambio-talla",
    text: opts.aprobado
      ? `Hola ${nombrePila(opts.nombre)}:\n\nHemos cambiado la talla: ${opts.prenda}.\n\n${await textoHorarios()}`
      : `Hola ${nombrePila(opts.nombre)}:\n\nNo hemos podido hacer el cambio de talla (${opts.prenda}).${opts.nota ? `\n\nMotivo: ${opts.nota}.` : ""}\n\nSi lo necesitas, escríbenos y lo vemos.`,
    action: { label: "Ver mi cuenta", url: `${site.url}/cuenta` },
  });
}

/** Justificante de entrega: lo recibe el titular, también si lo recogió otra persona por él. */
export async function avisarEntrega(opts: { email: string; nombre: string; prendas: string[]; esRegalo: boolean; pickedUpBy?: string | null; entregadoPor: string }) {
  const quien = opts.pickedUpBy ? `Lo ha recogido ${opts.pickedUpBy} en tu nombre` : "Lo has recogido tú";
  await enviarCorreo({
    to: opts.email,
    subject: opts.esRegalo ? "Has recogido tu regalo de socio" : "Has recogido tu ropa del club",
    template: opts.esRegalo ? "regalo-entregado" : "ropa-entregada",
    text: `Hola ${nombrePila(opts.nombre)}:\n\nTe confirmamos la entrega de:\n${opts.prendas.map((p) => `· ${p}`).join("\n")}\n\n${quien}, el ${formatDate(new Date(), { weekday: "long", day: "numeric", month: "long" })}. Lo entregó ${opts.entregadoPor}, responsable de tienda.\n\nSi no reconoces esta recogida, responde a este correo o avisa al club.`,
    action: { label: "Ver mi cuenta", url: `${site.url}/cuenta` },
  });
}
