import { cn } from "@/lib/utils";
import { TONO } from "@/lib/estados-tienda";

/** Etiqueta de estado de una prenda, un regalo o un cambio de talla. */
export function Estado({ texto, tono, className }: { texto: string; tono: keyof typeof TONO; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset", TONO[tono], className)}>{texto}</span>;
}
