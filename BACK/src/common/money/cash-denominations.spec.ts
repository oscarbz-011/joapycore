import {
  countCash,
  denominationsFor,
  InvalidCashCount,
} from './cash-denominations';

describe('countCash', () => {
  it('adds bills and coins and drops empty lines', () => {
    const result = countCash('PYG', [
      { kind: 'BILL', value: 100000, quantity: 2 },
      { kind: 'BILL', value: 2000, quantity: 0 },
      { kind: 'COIN', value: 500, quantity: 3 },
    ]);
    expect(result.total.toString()).toBe('201500');
    expect(result.lines).toEqual([
      { kind: 'BILL', value: '100000', quantity: 2 },
      { kind: 'COIN', value: '500', quantity: 3 },
    ]);
  });

  it('tells a one-dollar bill from a one-dollar coin', () => {
    const result = countCash('USD', [
      { kind: 'BILL', value: 1, quantity: 2 },
      { kind: 'COIN', value: '1', quantity: 1 },
      { kind: 'COIN', value: 0.25, quantity: 3 },
    ]);
    expect(result.total.toString()).toBe('3.75');
  });

  it('rejects denominations that do not exist, repeats and fractions', () => {
    expect(() =>
      countCash('PYG', [{ kind: 'BILL', value: 1000, quantity: 1 }]),
    ).toThrow(InvalidCashCount);
    expect(() =>
      countCash('PYG', [
        { kind: 'COIN', value: 50, quantity: 1 },
        { kind: 'COIN', value: '50', quantity: 2 },
      ]),
    ).toThrow('Repetiste');
    expect(() =>
      countCash('PYG', [{ kind: 'COIN', value: 50, quantity: 1.5 }]),
    ).toThrow(InvalidCashCount);
  });

  it('only counts by denomination in guaraníes and dollars', () => {
    expect(denominationsFor('BRL')).toBeNull();
    expect(() => countCash('BRL', [])).toThrow('solo el total');
  });
});
