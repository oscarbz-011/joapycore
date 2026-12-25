/**
 * Estilo común de los campos (el de Input y SelectTrigger): redondeado,
 * relleno y sin borde. Para los <input> nativos que no usan Input; cada uno
 * agrega su ancho y su relleno.
 */
export const FIELD_CLS =
  'h-9 rounded-3xl border border-transparent bg-input/50 text-sm text-foreground transition-[color,box-shadow,background-color] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50';

export function fieldCls(extra: string): string {
  return `${FIELD_CLS} ${extra}`;
}
