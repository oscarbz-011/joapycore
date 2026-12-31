import { describe, expect, it } from 'vitest';
import { buildNavigation } from '@/modules/navigation';
import type { PettyCashFund } from './api/petty-cash';
import {
  advanceDifference,
  advanceSettleProblem,
  emptyExpense,
  expenseNeedsApproval,
  expensePayload,
  expenseProblem,
  fundPositionLines,
  reviewSummary,
  toReplenish,
  type ExpenseForm,
} from './petty-cash';

const TODAY = '2026-12-25';
const opts = { today: TODAY, photoRequired: false };
const invoice = (extra: Partial<ExpenseForm> = {}): ExpenseForm => ({
  ...emptyExpense(TODAY),
  categoryId: 'cat-1',
  amount: 55_000,
  description: 'Productos de limpieza',
  supplierName: 'Limpieza SA',
  supplierRuc: '80012345-0',
  receiptNumber: '001-001-0000123',
  timbrado: '12345678',
  taxed10: 55_000,
  ...extra,
});

const fund = (extra: Partial<PettyCashFund> = {}): PettyCashFund => ({
  id: 'f1',
  accountId: 'a1',
  name: 'Caja chica',
  branch: null,
  currency: 'PYG',
  isActive: true,
  custodian: { id: 'ana', firstName: 'Ana', lastName: 'Prueba' },
  fixedAmount: '500000',
  expenseCap: '200000',
  balance: '340000',
  unreimbursed: '160000',
  recorded: '160000',
  submitted: '0',
  refused: '0',
  pendingApproval: '0',
  pendingApprovalCount: 0,
  advancesOutstanding: '0',
  openAdvances: 0,
  gap: '0',
  ...extra,
});

describe('expenseProblem', () => {
  it('accepts a complete invoice', () => {
    expect(expenseProblem(invoice(), opts)).toBeNull();
  });

  it.each([
    [{ categoryId: '' }, 'Elegí la categoría'],
    [{ date: '2026-12-26' }, 'no puede ser futura'],
    [{ amount: 0 }, 'Indicá el monto'],
    [{ description: '  ' }, 'Describí el gasto'],
    [{ timbrado: '' }, 'proveedor, RUC, número y timbrado'],
    [{ receiptNumber: '1-1-1' }, '001-001-0001234'],
    [{ timbrado: '1234' }, '8 dígitos'],
    [{ taxed10: 50_000 }, 'tienen que sumar el total'],
    [{ supplierRuc: '80012345-6' }, 'dígito verificador'],
  ])('rejects %o', (extra, message) => {
    expect(expenseProblem(invoice(extra), opts)).toContain(message);
  });

  it('splits the total between 10 %, 5 % and exempt', () => {
    expect(expenseProblem(invoice({ taxed10: 30_000, taxed5: 20_000, exempt: 5_000 }), opts)).toBeNull();
  });

  it('asks for the photo only when the company requires it, and not without a receipt', () => {
    expect(expenseProblem(invoice(), { ...opts, photoRequired: true })).toContain('foto');
    expect(expenseProblem(invoice({ receiptFileId: 'file-1' }), { ...opts, photoRequired: true })).toBeNull();
    expect(
      expenseProblem(invoice({ receiptType: 'NONE', supplierRuc: '', timbrado: '' }), { ...opts, photoRequired: true }),
    ).toBeNull();
  });

  it('does not ask a ticket for timbrado or tax split', () => {
    expect(expenseProblem(invoice({ receiptType: 'TICKET', timbrado: '', taxed10: null, receiptNumber: '123' }), opts)).toBeNull();
  });
});

describe('expenseNeedsApproval', () => {
  it('holds expenses without a receipt or over the cap, unless an approver loads them', () => {
    expect(expenseNeedsApproval({ receiptType: 'NONE', amount: 1_000 }, '200000', false)).toBe(true);
    expect(expenseNeedsApproval({ receiptType: 'INVOICE', amount: 250_000 }, '200000', false)).toBe(true);
    expect(expenseNeedsApproval({ receiptType: 'INVOICE', amount: 200_000 }, '200000', false)).toBe(false);
    expect(expenseNeedsApproval({ receiptType: 'INVOICE', amount: 900_000 }, null, false)).toBe(false);
    expect(expenseNeedsApproval({ receiptType: 'NONE', amount: 1_000 }, '200000', true)).toBe(false);
  });
});

describe('expensePayload', () => {
  it('sends fiscal data only where the receipt type uses it', () => {
    expect(expensePayload(invoice(), 'adv-1')).toMatchObject({
      advanceId: 'adv-1',
      receiptType: 'INVOICE',
      timbrado: '12345678',
      taxed10: 55_000,
      taxed5: 0,
      exempt: 0,
    });
    const ticket = expensePayload(invoice({ receiptType: 'TICKET' }));
    expect(ticket.timbrado).toBeUndefined();
    expect(ticket.taxed10).toBeUndefined();
    const none = expensePayload(invoice({ receiptType: 'NONE', receiptFileId: 'file-1' }));
    expect(none).toMatchObject({ supplierRuc: undefined, receiptNumber: undefined, receiptFileId: undefined });
  });
});

describe('fund position', () => {
  it('shows only the places where part of the fund is, ending in the fixed amount', () => {
    const lines = fundPositionLines(fund({ advancesOutstanding: '0' }));
    expect(lines.map((l) => [l.label, l.value.toString()])).toEqual([
      ['Efectivo en la caja', '340000'],
      ['Gastos sin rendir', '160000'],
      ['Fondo fijo', '500000'],
    ]);
    expect(toReplenish(fund()).toString()).toBe('160000');
  });
});

describe('settling a vale', () => {
  const vale = { amount: '100000', spent: '70000' };
  const base = { note: '', canApprove: false, pendingExpenses: 0 };

  it('closes when receipts and change add up', () => {
    expect(advanceDifference(vale, 30_000).toString()).toBe('0');
    expect(advanceSettleProblem(vale, { ...base, returned: 30_000 })).toBeNull();
  });

  it('needs an approver and a reason when money is missing', () => {
    expect(advanceDifference(vale, 20_000).toString()).toBe('-10000');
    expect(advanceSettleProblem(vale, { ...base, returned: 20_000 })).toContain('quien aprueba');
    expect(advanceSettleProblem(vale, { ...base, returned: 20_000, canApprove: true })).toBe('Explicá la diferencia');
    expect(advanceSettleProblem(vale, { ...base, returned: 20_000, canApprove: true, note: 'Se perdió' })).toBeNull();
  });

  it('refuses more than was given and waits for pending receipts', () => {
    expect(advanceSettleProblem(vale, { ...base, returned: 40_000 })).toContain('supera lo entregado');
    expect(advanceSettleProblem(vale, { ...base, returned: 30_000, pendingExpenses: 1 })).toContain('esperan aprobación');
  });
});

describe('reviewSummary', () => {
  const expenses = [
    { id: 'e1', amount: '50000' },
    { id: 'e2', amount: '10000' },
  ];

  it('asks for a decision on every receipt and a reason for each refusal', () => {
    expect(reviewSummary(expenses, { e1: { accept: true, note: '' } }, 'vault').problem).toBe('Decidí cada comprobante');
    expect(
      reviewSummary(expenses, { e1: { accept: true, note: '' }, e2: { accept: false, note: '' } }, 'vault').problem,
    ).toContain('por qué se rechaza');
  });

  it('adds up what is replenished and needs the account it comes from', () => {
    const decisions = { e1: { accept: true, note: '' }, e2: { accept: false, note: 'Sin factura' } };
    expect(reviewSummary(expenses, decisions, '').problem).toBe('Elegí de qué cuenta se repone');
    const ok = reviewSummary(expenses, decisions, 'vault');
    expect([ok.accepted.toString(), ok.refused.toString(), ok.problem]).toEqual(['50000', '10000', null]);
  });

  it('needs no account when everything is refused', () => {
    const decisions = { e1: { accept: false, note: 'x' }, e2: { accept: false, note: 'y' } };
    expect(reviewSummary(expenses, decisions, '').problem).toBeNull();
  });
});

describe('menu', () => {
  const tesoreria = (permissions: string[]) =>
    buildNavigation(['treasury'], permissions)
      .find((g) => g.label === 'Tesorería')
      ?.items.map((i) => i.label) ?? [];

  it('shows the petty cash to its custodian even without access to the other treasury screens', () => {
    expect(tesoreria(['treasury:petty-cash:operate'])).toEqual(['Caja chica']);
    expect(tesoreria(['treasury:petty-cash:approve'])).toContain('Caja chica');
    expect(tesoreria(['treasury:cash:operate'])).not.toContain('Caja chica');
  });
});
