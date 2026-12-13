import { describe, expect, it } from 'vitest';
import {
  accountFormProblem,
  addableCurrencies,
  balancesByCurrency,
  defaultAccountOptions,
  foreignCurrencies,
  formatAmount,
  isCrossCurrency,
  movementConcept,
  movementTotals,
  proposedToAmount,
  searchCurrencies,
  tillAccountOptions,
  payableAccountState,
  transferProblem,
  usableCurrencies,
  type AccountForm,
  type TransferForm,
} from './treasury';

describe('formatAmount', () => {
  it('shows guaraníes without decimals and dollars with two', () => {
    expect(formatAmount('1500000', 'PYG')).toBe('Gs. 1.500.000');
    expect(formatAmount('1234.5', 'USD')).toBe('US$ 1.234,50');
  });

  it('keeps the sign of a negative balance', () => {
    expect(formatAmount('-2500', 'PYG')).toBe('-Gs. 2.500');
  });
});

describe('movementConcept', () => {
  it('prefers what was written and falls back to the origin', () => {
    expect(movementConcept({ description: 'Recibo 001-001-0000012', sourceType: 'PAYMENT_RECEIPT' })).toBe(
      'Recibo 001-001-0000012',
    );
    expect(movementConcept({ description: null, sourceType: 'PAYROLL' })).toBe('Sueldos');
  });
});

describe('movementTotals', () => {
  it('adds what came in and what went out', () => {
    const totals = movementTotals([
      { direction: 'IN', amount: '100000' },
      { direction: 'OUT', amount: '30000' },
      { direction: 'IN', amount: '5000' },
    ]);
    expect(totals.inflow.toString()).toBe('105000');
    expect(totals.outflow.toString()).toBe('30000');
    expect(totals.net.toString()).toBe('75000');
  });
});

describe('balancesByCurrency', () => {
  it('adds each currency apart and leaves inactive accounts out', () => {
    const totals = balancesByCurrency([
      { currency: 'PYG', balance: '1000', isActive: true },
      { currency: 'USD', balance: '10.5', isActive: true },
      { currency: 'PYG', balance: '500', isActive: true },
      { currency: 'PYG', balance: '999999', isActive: false },
    ]);
    expect(totals.map((t) => [t.currency, t.balance.toString()])).toEqual([
      ['PYG', '1500'],
      ['USD', '10.5'],
    ]);
  });
});

describe('accountFormProblem', () => {
  const form: AccountForm = {
    name: 'Caja Casa Matriz',
    type: 'CASH',
    branchId: null,
    currency: 'PYG',
    bankName: '',
    accountNumber: '',
    openingBalance: 0,
    openingDate: '2026-12-11',
    openingExchangeRate: 0,
  };

  it('accepts a complete account', () => {
    expect(accountFormProblem(form)).toBeNull();
  });

  it('asks for the name, the date and the bank of a bank account', () => {
    expect(accountFormProblem({ ...form, name: '  ' })).toMatch('nombre');
    expect(accountFormProblem({ ...form, openingDate: '' })).toMatch('fecha');
    expect(accountFormProblem({ ...form, type: 'BANK' })).toMatch('banco');
  });
});

describe('transferProblem', () => {
  const accounts = [
    { id: 'a', balance: '100000', currency: 'PYG', isActive: true },
    { id: 'b', balance: '0', currency: 'PYG', isActive: true },
    { id: 'u', balance: '50', currency: 'USD', isActive: true },
  ];
  const form: TransferForm = { fromAccountId: 'a', toAccountId: 'b', amount: 50000, toAmount: 0, date: '2026-12-11' };

  it('accepts a transfer the origin can cover', () => {
    expect(transferProblem(form, accounts)).toBeNull();
  });

  it('rejects the same account, no amount and more than the balance', () => {
    expect(transferProblem({ ...form, toAccountId: 'a' }, accounts)).toMatch('distintas');
    expect(transferProblem({ ...form, amount: 0 }, accounts)).toMatch('cuánto');
    expect(transferProblem({ ...form, amount: 200000 }, accounts)).toBe('La cuenta de origen tiene Gs. 100.000');
  });

  it('tells when the accounts are in different currencies', () => {
    expect(isCrossCurrency(form, accounts)).toBe(false);
    expect(isCrossCurrency({ ...form, toAccountId: 'u' }, accounts)).toBe(true);
  });
});

describe('payableAccountState', () => {
  const data = {
    accounts: [
      { id: 'till', name: 'Caja', type: 'CASH' as const, currency: 'PYG', branchId: 'centro' },
      { id: 'bank', name: 'Banco', type: 'BANK' as const, currency: 'PYG', branchId: null },
      { id: 'north', name: 'Caja Norte', type: 'CASH' as const, currency: 'PYG', branchId: 'norte' },
    ],
    defaultAccountId: 'till',
  };

  it('uses the default until the user picks another', () => {
    expect(payableAccountState(data, 'centro', null).selected).toBe('till');
    expect(payableAccountState(data, 'centro', 'bank').selected).toBe('bank');
  });

  it('offers only the accounts of the branch or of every branch', () => {
    expect(payableAccountState(data, 'centro', null).options.map((a) => a.id)).toEqual(['till', 'bank']);
    expect(payableAccountState(data, null, null).options.map((a) => a.id)).toEqual(['till', 'bank', 'north']);
  });

  it('goes back to the default when the chosen account is no longer offered', () => {
    expect(payableAccountState(data, 'centro', 'north').selected).toBe('till');
  });

  it('flags a missing account when there is no default to fall back on', () => {
    expect(payableAccountState({ ...data, defaultAccountId: null }, 'centro', null)).toMatchObject({ selected: null, missing: true });
    expect(payableAccountState(data, 'norte', null)).toMatchObject({ selected: null, missing: true });
  });

  it('does not flag anything before the accounts load', () => {
    expect(payableAccountState(undefined, 'centro', null).missing).toBe(false);
  });
});

describe('proposedToAmount', () => {
  it('convierte pasando por la moneda base', () => {
    expect(proposedToAmount(100, '7300', 1, 'PYG')?.toString()).toBe('730000');
    expect(proposedToAmount(730000, 1, '7300', 'USD')?.toString()).toBe('100');
    expect(proposedToAmount(100, '7300', '1450', 'BRL')?.toString()).toBe('503.45');
  });

  it('no propone nada si falta una cotización o no hay monto', () => {
    expect(proposedToAmount(100, null, 1, 'PYG')).toBeNull();
    expect(proposedToAmount(0, '7300', 1, 'PYG')).toBeNull();
  });
});

describe('usableCurrencies', () => {
  it('pone la moneda base primero aunque no esté entre las habilitadas', () => {
    const currencies = [
      { code: 'PYG', name: 'Guaraní', symbol: 'Gs.', decimals: 0 },
      { code: 'USD', name: 'Dólar', symbol: 'US$', decimals: 2 },
      { code: 'BRL', name: 'Real', symbol: 'R$', decimals: 2 },
    ];
    expect(usableCurrencies({ baseCurrency: 'PYG', enabledCurrencies: ['USD'], currencies }).map((c) => c.code)).toEqual(['PYG', 'USD']);
  });
});

describe('defaultAccountOptions', () => {
  const accounts = [
    { id: 'caja-centro', isActive: true, currency: 'PYG', branchId: 'centro' },
    { id: 'banco', isActive: true, currency: 'PYG', branchId: null },
    { id: 'dolares', isActive: true, currency: 'USD', branchId: null },
    { id: 'vieja', isActive: false, currency: 'PYG', branchId: null },
    { id: 'caja-norte', isActive: true, currency: 'PYG', branchId: 'norte' },
  ];

  it('ofrece las cuentas activas en moneda base de la sucursal o de todas', () => {
    expect(defaultAccountOptions(accounts, 'PYG', 'centro').map((a) => a.id)).toEqual(['caja-centro', 'banco']);
  });

  it('para todas las sucursales solo ofrece cuentas sin sucursal', () => {
    expect(defaultAccountOptions(accounts, 'PYG', null).map((a) => a.id)).toEqual(['banco']);
  });
});

describe('tillAccountOptions', () => {
  it('ofrece solo cajas de efectivo de la sucursal de la terminal o de todas', () => {
    const accounts = [
      { id: 'caja-centro', type: 'CASH' as const, branchId: 'centro' },
      { id: 'caja-general', type: 'CASH' as const, branchId: null },
      { id: 'banco', type: 'BANK' as const, branchId: null },
      { id: 'caja-norte', type: 'CASH' as const, branchId: 'norte' },
    ];
    expect(tillAccountOptions(accounts, 'centro').map((a) => a.id)).toEqual(['caja-centro', 'caja-general']);
  });
});

describe('monedas del catálogo ISO', () => {
  const currencies = [
    { code: 'PYG', name: 'Guaraní paraguayo', symbol: 'Gs.', decimals: 0 },
    { code: 'USD', name: 'Dólar estadounidense', symbol: 'US$', decimals: 2 },
    { code: 'BRL', name: 'Real brasileño', symbol: 'R$', decimals: 2 },
    { code: 'JPY', name: 'Yen japonés', symbol: '¥', decimals: 0 },
    { code: 'AUD', name: 'Dólar australiano', symbol: 'AU$', decimals: 2 },
  ];
  const settings = { baseCurrency: 'PYG', enabledCurrencies: ['BRL'], currencies };

  it('formatea cualquier moneda con su símbolo y sus decimales', () => {
    expect(formatAmount('1000', 'CLP')).toBe('CL$ 1.000');
    expect(formatAmount('1.5', 'KWD')).toBe('KWD 1,500');
  });

  it('lista las habilitadas sin la moneda base', () => {
    expect(foreignCurrencies(settings).map((c) => c.code)).toEqual(['BRL']);
  });

  it('ofrece para agregar las de la región primero y el resto por nombre, sin la base ni las ya habilitadas', () => {
    const { frequent, others } = addableCurrencies(settings);
    expect(frequent.map((c) => c.code)).toEqual(['USD']);
    expect(others.map((c) => c.code)).toEqual(['AUD', 'JPY']);
  });

  it('busca por código o por nombre sin importar tildes ni mayúsculas', () => {
    expect(searchCurrencies(settings, 'jp').map((c) => c.code)).toEqual(['JPY']);
    expect(searchCurrencies(settings, 'japones').map((c) => c.code)).toEqual(['JPY']);
    expect(searchCurrencies(settings, 'DÓLAR').map((c) => c.code)).toEqual(['USD', 'AUD']);
  });

  it('no busca sin texto, no ofrece las ya habilitadas y corta en el límite', () => {
    expect(searchCurrencies(settings, '  ')).toEqual([]);
    expect(searchCurrencies(settings, 'real')).toEqual([]);
    expect(searchCurrencies(settings, 'a', 1)).toHaveLength(1);
  });
});
