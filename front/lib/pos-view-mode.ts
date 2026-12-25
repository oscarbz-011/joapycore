export type PosViewMode = 'TOUCH' | 'DESKTOP';

export const POS_VIEW_MODE_LABELS: Record<PosViewMode, string> = {
  TOUCH: 'Táctil',
  DESKTOP: 'Escritorio',
};

export interface ResolvedPosViewMode {
  mode: PosViewMode;
  /** La caja tiene la vista fija: el cajero no la puede cambiar. */
  locked: boolean;
}

function asMode(value: string | null | undefined): PosViewMode | null {
  return value === 'TOUCH' || value === 'DESKTOP' ? value : null;
}

/** Vista fija de la caja; si no, la que eligió el cajero en este equipo; si no, la del equipo. */
export function resolvePosViewMode(options: {
  fixed?: PosViewMode | null;
  chosen?: string | null;
  touchDevice: boolean;
}): ResolvedPosViewMode {
  const fixed = asMode(options.fixed);
  if (fixed) return { mode: fixed, locked: true };
  return { mode: asMode(options.chosen) ?? (options.touchDevice ? 'TOUCH' : 'DESKTOP'), locked: false };
}
