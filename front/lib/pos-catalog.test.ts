import { describe, expect, it } from 'vitest';
import type { ProductWithStock } from './api/inventory';
import { addToCart, cartTotal, maxQuantity, serialsComplete } from './pos-cart';
import { ALL_CATEGORIES, NO_CATEGORY, catalogCategories, filterCatalog } from './pos-catalog';

function product(overrides: Partial<ProductWithStock>): ProductWithStock {
  return {
    id: 'p1',
    name: 'Ventilador',
    model: null,
    barcode: null,
    category: null,
    isSerialized: false,
    salePrice: 150_000,
    unitCode: 77,
    stock: 3,
    ...overrides,
  } as ProductWithStock;
}

const fan = product({ id: 'fan', name: 'Ventilador', category: { id: 'c-clima', name: 'Climatización' } });
const ac = product({ id: 'ac', name: 'Aire acondicionado', model: 'AC-12', category: { id: 'c-clima', name: 'Climatización' } });
const tv = product({ id: 'tv', name: 'Televisor', category: { id: 'c-tv', name: 'Audio y video' } });
const cable = product({ id: 'cable', name: 'Cable HDMI' });

describe('POS catalog', () => {
  it('lists categories by name with their count, uncategorized last', () => {
    expect(catalogCategories([fan, cable, tv, ac])).toEqual([
      { id: 'c-tv', name: 'Audio y video', count: 1 },
      { id: 'c-clima', name: 'Climatización', count: 2 },
      { id: NO_CATEGORY, name: 'Sin categoría', count: 1 },
    ]);
  });

  it('filters by category and search, sorted by name', () => {
    expect(filterCatalog([fan, ac, tv, cable], 'c-clima', '').map((p) => p.id)).toEqual(['ac', 'fan']);
    expect(filterCatalog([fan, ac, tv, cable], NO_CATEGORY, '').map((p) => p.id)).toEqual(['cable']);
    expect(filterCatalog([fan, ac, tv, cable], ALL_CATEGORIES, 'ac-12').map((p) => p.id)).toEqual(['ac']);
  });
});

describe('POS cart', () => {
  it('adds one more of a product already in the ticket, up to its stock', () => {
    let cart = addToCart([], fan, 'k1');
    cart = addToCart(cart, fan, 'k2');
    cart = addToCart(cart, fan, 'k3');
    cart = addToCart(cart, fan, 'k4');

    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(3);
    expect(maxQuantity(cart[0])).toBe(3);
    expect(cartTotal(cart)).toBe(450_000);
  });

  it('keeps each serialized unit on its own line and asks for its serial number', () => {
    const phone = product({ id: 'phone', name: 'Celular', isSerialized: true });
    const cart = addToCart(addToCart([], phone, 'k1'), phone, 'k2');

    expect(cart).toHaveLength(2);
    expect(serialsComplete(cart)).toBe(false);
    expect(serialsComplete(cart.map((l) => ({ ...l, serialNumbers: ['SN1'] })))).toBe(true);
  });
});
