import { describe, expect, it } from 'vitest';
import { canOpenRegister, cashierNames } from './treasury';

describe('caja designada', () => {
  it('lets a cashier open only the till assigned to them', () => {
    const mine = { owner: false, account: { id: 'caja-1' } };

    expect(canOpenRegister('caja-1', mine)).toBe(true);
    expect(canOpenRegister('caja-2', mine)).toBe(false);
  });

  it('lets nobody open a till without an assignment, except the Owner', () => {
    expect(canOpenRegister('caja-1', { owner: false, account: null })).toBe(false);
    expect(canOpenRegister('caja-1', { owner: true, account: null })).toBe(true);
    expect(canOpenRegister('caja-1', undefined)).toBe(false);
  });

  it('lists the cashiers of a till by name', () => {
    expect(
      cashierNames([
        { firstName: 'Ana', lastName: 'Gómez' },
        { firstName: 'Luis', lastName: 'Ríos' },
      ]),
    ).toBe('Ana Gómez, Luis Ríos');
    expect(cashierNames([])).toBe('—');
  });
});
