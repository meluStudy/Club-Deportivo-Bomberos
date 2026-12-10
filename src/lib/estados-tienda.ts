import type { GiftStatus, OrderItemStatus, SizeChangeStatus } from "@prisma/client";

type Tono = "verde" | "ambar" | "rojo" | "gris" | "azul";

/** Cómo se llama cada estado de una prenda, para el cliente y para el panel. */
export const ESTADO_PRENDA: Record<OrderItemStatus, { cliente: string; panel: string; tono: Tono }> = {
  LISTA: { cliente: "En el club, lista para recoger", panel: "Pendiente de entregar", tono: "azul" },
  SOLICITADA: { cliente: "Solicitada: el club la está revisando", panel: "Solicitud por revisar", tono: "ambar" },
  ACEPTADA: { cliente: "Aceptada: se pedirá al proveedor", panel: "Por pedir al proveedor", tono: "ambar" },
  PEDIDA: { cliente: "Pedida al proveedor", panel: "Pedida al proveedor", tono: "ambar" },
  RECHAZADA: { cliente: "No se ha podido servir (reembolsada)", panel: "Rechazada y reembolsada", tono: "rojo" },
  ENTREGADA: { cliente: "Entregada", panel: "Entregada", tono: "verde" },
};

export const ESTADO_REGALO: Record<GiftStatus, { cliente: string; panel: string; tono: Tono }> = {
  SIN_TALLA: { cliente: "Elige tu talla", panel: "Sin talla elegida", tono: "ambar" },
  PENDIENTE: { cliente: "Talla elegida: lo pediremos al proveedor", panel: "Por pedir al proveedor", tono: "ambar" },
  PEDIDO: { cliente: "Pedido al proveedor", panel: "Pedido al proveedor", tono: "ambar" },
  LISTO: { cliente: "En el club, listo para recoger", panel: "Pendiente de entregar", tono: "azul" },
  ENTREGADO: { cliente: "Entregado", panel: "Entregado", tono: "verde" },
  CADUCADO: { cliente: "No se recogió a tiempo", panel: "No recogido: pasó a la tienda", tono: "gris" },
};

export const ESTADO_CAMBIO: Record<SizeChangeStatus, { texto: string; tono: Tono }> = {
  PENDIENTE: { texto: "Cambio de talla pendiente", tono: "ambar" },
  APROBADO: { texto: "Cambio de talla hecho", tono: "verde" },
  RECHAZADO: { texto: "Cambio de talla no realizado", tono: "rojo" },
};

/** Clases de color de cada tono (Tailwind). */
export const TONO: Record<Tono, string> = {
  verde: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  ambar: "bg-amber-50 text-amber-900 ring-amber-200",
  rojo: "bg-red-50 text-brand-700 ring-red-200",
  gris: "bg-ink-100 text-ink-600 ring-ink-200",
  azul: "bg-sky-50 text-sky-900 ring-sky-200",
};

/** Motivos estándar para rechazar una solicitud. «Otro motivo» permite escribirlo. */
export const MOTIVOS_RECHAZO = [
  "Artículo caducado",
  "Descatalogado",
  "Agotado en el proveedor",
  "Talla no disponible en el proveedor",
  "Solicitud duplicada",
  "Otro motivo",
] as const;

/** Estados en los que el cambio de talla no toca el stock: aún no se ha pedido al proveedor. */
export const PRENDA_SIN_PEDIR: OrderItemStatus[] = ["SOLICITADA", "ACEPTADA"];
/** Estados en los que el cambio de talla necesita stock de la talla nueva. */
export const PRENDA_EN_CLUB: OrderItemStatus[] = ["LISTA", "ENTREGADA"];
