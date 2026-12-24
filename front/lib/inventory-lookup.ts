/** Categoría o marca: listas cortas que se eligen por nombre. */
export interface Lookup {
  id: string;
  name: string;
  isActive: boolean;
}

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * La entrada que ya tiene ese nombre, si existe. Evita mandar a crear un
 * duplicado (el backend lo rechaza) cuando alcanza con elegir la que ya está.
 */
export function findLookupByName<T extends Lookup>(
  items: readonly T[],
  name: string,
): T | undefined {
  const wanted = normalize(name);
  if (!wanted) return undefined;
  return items.find((item) => normalize(item.name) === wanted);
}

/** Búsqueda del selector: sin importar mayúsculas, tildes ni espacios. */
export function lookupMatches(item: Lookup, query: string): boolean {
  return normalize(item.name).includes(normalize(query));
}

export function activeLookups<T extends Lookup>(
  items: readonly T[],
  selectedId: string,
): T[] {
  return items.filter((item) => item.isActive || item.id === selectedId);
}

export type NewLookup =
  | { action: 'create' }
  | { action: 'select'; id: string }
  | { action: 'inactive'; message: string };

/** Qué hacer con el nombre tipeado en el alta rápida ("Categoría", "Marca"). */
export function resolveNewLookup<T extends Lookup>(
  items: readonly T[],
  name: string,
  label: string,
): NewLookup {
  const existing = findLookupByName(items, name);
  if (!existing) return { action: 'create' };
  if (existing.isActive) return { action: 'select', id: existing.id };
  return {
    action: 'inactive',
    message: `La ${label.toLowerCase()} ${existing.name} existe pero está dada de baja. Reactivala en Inventario → ${label}s.`,
  };
}
