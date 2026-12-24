import { describe, expect, it } from 'vitest';
import { activeLookups, findLookupByName, lookupMatches, resolveNewLookup } from './inventory-lookup';

const brands = [
  { id: 'b-1', name: 'SAMSUNG', isActive: true },
  { id: 'b-2', name: 'TOKYO', isActive: true },
  { id: 'b-3', name: 'PEQUEÑOS ELECTRODOMÉSTICOS', isActive: false },
];

describe('findLookupByName', () => {
  it('finds an existing entry whatever the case, accents or spacing', () => {
    expect(findLookupByName(brands, '  samsung ')?.id).toBe('b-1');
    expect(findLookupByName(brands, 'pequeños  electrodomesticos')?.id).toBe(
      'b-3',
    );
  });

  it('returns nothing for a new or blank name', () => {
    expect(findLookupByName(brands, 'Smartfy')).toBeUndefined();
    expect(findLookupByName(brands, '   ')).toBeUndefined();
  });
});

describe('activeLookups', () => {
  it('offers only the active entries', () => {
    expect(activeLookups(brands, '').map((b) => b.id)).toEqual(['b-1', 'b-2']);
  });

  // Si ya estaba elegida y después se desactivó, no puede desaparecer del
  // selector con el valor puesto.
  it('keeps the selected entry even when it is inactive', () => {
    expect(activeLookups(brands, 'b-3').map((b) => b.id)).toEqual([
      'b-1',
      'b-2',
      'b-3',
    ]);
  });
});

describe('resolveNewLookup', () => {
  const items = [
    { id: 'b-1', name: 'COLON', isActive: true },
    { id: 'b-2', name: 'KURUPI', isActive: false },
  ];

  it('creates a name that is not in the list', () => {
    expect(resolveNewLookup(items, 'Yemita', 'Marca')).toEqual({ action: 'create' });
  });

  it('selects the active one that already has the name', () => {
    expect(resolveNewLookup(items, ' colon ', 'Marca')).toEqual({ action: 'select', id: 'b-1' });
  });

  it('points to where to reactivate a deactivated one instead of selecting it', () => {
    expect(resolveNewLookup(items, 'kurupi', 'Marca')).toEqual({
      action: 'inactive',
      message: 'La marca KURUPI existe pero está dada de baja. Reactivala en Inventario → Marcas.',
    });
  });
});

describe('lookupMatches', () => {
  it('finds by part of the name whatever the case or accents', () => {
    expect(lookupMatches(brands[2], 'electrodomesticos')).toBe(true);
    expect(lookupMatches(brands[0], 'sams')).toBe(true);
    expect(lookupMatches(brands[1], 'sams')).toBe(false);
  });
});
