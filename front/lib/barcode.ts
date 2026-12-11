/** El producto cuyo código de barras es exactamente el leído, si hay uno. */
export function findByBarcode<T extends { barcode: string | null }>(
  items: readonly T[],
  code: string,
): T | null {
  const wanted = code.trim();
  if (!wanted) return null;
  return items.find((item) => item.barcode === wanted) ?? null;
}

/** Búsqueda de la caja: por nombre o modelo, o por el código de barras exacto. */
export function matchesProductSearch(
  product: { name: string; model: string | null; barcode: string | null },
  query: string,
): boolean {
  const text = query.trim().toLowerCase();
  return (
    product.name.toLowerCase().includes(text) ||
    (product.model ?? '').toLowerCase().includes(text) ||
    product.barcode === query.trim()
  );
}
