import { matchesProductSearch } from './barcode';
import type { ProductWithStock } from './api/inventory';

export const NO_CATEGORY = 'none';
export const ALL_CATEGORIES = 'all';

export interface CatalogCategory {
  id: string;
  name: string;
  count: number;
}

/** Categorías de lo que se puede vender ahora, por nombre; las sin categoría al final. */
export function catalogCategories(products: readonly ProductWithStock[]): CatalogCategory[] {
  const byId = new Map<string, CatalogCategory>();
  for (const product of products) {
    const id = product.category?.id ?? NO_CATEGORY;
    const name = product.category?.name ?? 'Sin categoría';
    const current = byId.get(id);
    byId.set(id, { id, name, count: (current?.count ?? 0) + 1 });
  }
  return [...byId.values()].sort((a, b) =>
    a.id === NO_CATEGORY ? 1 : b.id === NO_CATEGORY ? -1 : a.name.localeCompare(b.name, 'es'),
  );
}

export function filterCatalog(
  products: readonly ProductWithStock[],
  category: string,
  search: string,
): ProductWithStock[] {
  const query = search.trim();
  return products
    .filter((p) => category === ALL_CATEGORIES || (p.category?.id ?? NO_CATEGORY) === category)
    .filter((p) => !query || matchesProductSearch(p, query))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
