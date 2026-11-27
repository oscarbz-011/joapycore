import { describe, expect, it } from 'vitest';
import { allocateComboUnitPrices, comboTargetTotal } from './combo-prices';

const total = (lines: { quantity: number }[], units: number[]) =>
  units.reduce((sum, unit, i) => sum + unit * lines[i].quantity, 0);

describe('combo prices', () => {
  it('prices the combo with the discount in whole guaraníes', () => {
    const lines = [{ listPrice: '33333', quantity: 1 }];
    expect(comboTargetTotal(lines, 'PERCENTAGE', null, 10).toNumber()).toBe(30_000);
    expect(comboTargetTotal(lines, 'FIXED', '250000', null).toNumber()).toBe(250_000);
  });

  it('gives each line a whole unit price and adds up exactly with a single unit line', () => {
    const lines = [
      { listPrice: 50_000, quantity: 3 },
      { listPrice: 120_000, quantity: 1 },
    ];
    const units = allocateComboUnitPrices(lines, 250_001);
    expect(units.every(Number.isInteger)).toBe(true);
    expect(total(lines, units)).toBe(250_001);
  });

  it('keeps the difference below the quantity of the absorbing line when every line has several units', () => {
    const lines = [
      { listPrice: 10_000, quantity: 2 },
      { listPrice: 20_000, quantity: 3 },
    ];
    const units = allocateComboUnitPrices(lines, 70_001);
    expect(units.every(Number.isInteger)).toBe(true);
    expect(Math.abs(total(lines, units) - 70_001)).toBeLessThan(2);
  });

  it('splits by quantity when the products have no list price', () => {
    const lines = [
      { listPrice: 0, quantity: 1 },
      { listPrice: 0, quantity: 1 },
    ];
    expect(allocateComboUnitPrices(lines, 100_000)).toEqual([50_000, 50_000]);
  });
});
