import { describe, expect, it } from 'vitest';
import { findByBarcode, matchesProductSearch } from './barcode';

const soda = { id: 'p1', name: 'Gaseosa 500 ml', model: null, barcode: '7840058000163' };
const bread = { id: 'p2', name: 'Pan', model: 'PAN-1', barcode: null };

describe('findByBarcode', () => {
  it('finds the product with exactly that code, ignoring the spaces around it', () => {
    expect(findByBarcode([bread, soda], ' 7840058000163 ')).toBe(soda);
  });

  it('does not match part of a code', () => {
    expect(findByBarcode([soda], '78400580')).toBeNull();
  });

  it('never matches products without a code', () => {
    expect(findByBarcode([bread], '')).toBeNull();
    expect(findByBarcode([bread], '   ')).toBeNull();
  });
});

describe('matchesProductSearch', () => {
  it('matches by name or model, ignoring case', () => {
    expect(matchesProductSearch(soda, 'GASEOSA')).toBe(true);
    expect(matchesProductSearch(bread, 'pan-1')).toBe(true);
  });

  it('matches by the whole barcode only', () => {
    expect(matchesProductSearch(soda, '7840058000163')).toBe(true);
    expect(matchesProductSearch(soda, '7840058')).toBe(false);
  });
});
