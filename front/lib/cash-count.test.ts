import { describe, expect, it } from 'vitest';
import {
  countLines,
  countPayload,
  countTotal,
  defaultKeep,
  denominationsFor,
  depositProblem,
  EMPTY_FUND,
  fundPayload,
  fundProblem,
} from './cash-count';

describe('arqueo por billetes y monedas', () => {
  it('uses the bills and coins of guaraníes and dollars', () => {
    expect(denominationsFor('PYG')?.BILL.map((d) => d.value)).toEqual([100000, 50000, 20000, 10000, 5000, 2000]);
    expect(denominationsFor('PYG')?.COIN.map((d) => d.value)).toEqual([1000, 500, 100, 50]);
    expect(denominationsFor('USD')?.COIN.map((d) => d.value)).toContain(0.25);
    expect(denominationsFor('BRL')).toBeNull();
  });

  it('adds up the count and sends only the lines with quantity', () => {
    const quantities = { 'BILL:100000': 2, 'BILL:2000': 0, 'COIN:500': 3 };
    expect(countTotal('PYG', quantities).toString()).toBe('201500');
    expect(countLines('PYG', quantities)).toEqual([
      { kind: 'BILL', value: 100000, quantity: 2 },
      { kind: 'COIN', value: 500, quantity: 3 },
    ]);
    expect(countPayload('PYG', quantities, null)).toEqual({ count: countLines('PYG', quantities) });
    expect(countPayload('BRL', {}, 250)).toEqual({ declared: 250 });
  });

  it('tells a one-dollar bill from a one-dollar coin', () => {
    expect(countTotal('USD', { 'BILL:1': 2, 'COIN:1': 1, 'COIN:0.25': 3 }).toString()).toBe('3.75');
  });
});

describe('fondo de apertura', () => {
  it('needs an amount and where it comes from', () => {
    expect(fundProblem(EMPTY_FUND)).toBeNull();
    const fund = { ...EMPTY_FUND, enabled: true };
    expect(fundProblem(fund)).toBe('Indicá el monto del fondo');
    expect(fundProblem({ ...fund, amount: 500_000 })).toBe('Elegí de qué cuenta sale el fondo');
    expect(fundProblem({ ...fund, amount: 500_000, source: 'OTHER', origin: ' a ' })).toBe(
      'Indicá de dónde viene el fondo',
    );
    expect(fundProblem({ ...fund, amount: 500_000, fromAccountId: 'vault' })).toBeNull();
  });

  it('sends the account or the origin, never both', () => {
    expect(fundPayload(EMPTY_FUND)).toBeUndefined();
    const fund = { ...EMPTY_FUND, enabled: true, amount: 500_000, fromAccountId: 'vault', origin: 'x' };
    expect(fundPayload(fund)).toEqual({ amount: 500_000, fromAccountId: 'vault' });
    expect(fundPayload({ ...fund, source: 'OTHER', origin: ' Aporte ' })).toEqual({ amount: 500_000, origin: 'Aporte' });
  });
});

describe('depósito al cerrar', () => {
  it('keeps the opening change when there is enough cash', () => {
    expect(defaultKeep('300000', '1000000')).toBe(300000);
    expect(defaultKeep('300000', '100000')).toBe(100000);
  });

  it('needs a destination for what leaves and cannot keep more than counted', () => {
    expect(depositProblem('500000', 600000, null)).toBe('Lo que queda en la caja no puede ser más que lo contado');
    expect(depositProblem('500000', 100000, null)).toBe(
      'Elegí la cuenta a la que va el efectivo que no queda en la caja',
    );
    expect(depositProblem('500000', 100000, 'vault')).toBeNull();
    expect(depositProblem('500000', 500000, null)).toBeNull();
  });
});
