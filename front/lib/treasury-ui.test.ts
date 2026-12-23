import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ jwtPayload: { sub: 'me', tenantId: 'tenant-1', permissions: state.permissions } }),
}));

const { TreasuryAccountField } = await import('@/components/treasury/treasury-account-field');
const { PosAccountGapsNotice } = await import('@/components/treasury/pos-account-gaps-notice');
type Choice = Parameters<typeof TreasuryAccountField>[0]['account'];

const TILL = { id: 'till', name: 'Caja Central', type: 'CASH' as const, currency: 'PYG', branchId: null };
const BASE: Choice = {
  active: true,
  direction: 'IN',
  till: null,
  needsTill: false,
  paymentMethod: 'CASH',
  isLoading: false,
  error: null,
  options: [TILL],
  selected: 'till',
  missing: false,
  choose: () => undefined,
  financialAccountId: 'till',
  blocked: false,
};

const render = (account: Choice, direction: 'IN' | 'OUT' = 'IN') =>
  renderToStaticMarkup(createElement(TreasuryAccountField, { account: { ...account, direction } }));

describe('treasury account field', () => {
  it('shows nothing when the treasury module is off', () => {
    expect(render({ ...BASE, active: false })).toBe('');
  });

  it('shows the proposed account and says whether the money comes in or goes out', () => {
    expect(render(BASE)).toContain('Entra en la cuenta');
    expect(render(BASE)).toContain('Caja Central');
    expect(render(BASE, 'OUT')).toContain('Sale de la cuenta');
  });

  it('names the payment method without a default and links to the settings only for who can', () => {
    const noDefault = { ...BASE, selected: null, missing: true, blocked: true, financialAccountId: undefined };
    state.permissions = [];
    const html = render({ ...noDefault, paymentMethod: 'BANK_TRANSFER' });
    expect(html).toContain('Elegir cuenta');
    expect(html).toContain('Transferencia bancaria no tiene cuenta por defecto.');
    expect(html).not.toContain('/dashboard/treasury/settings');
    state.permissions = ['treasury:manage'];
    expect(render(noDefault)).toContain('Efectivo no tiene cuenta por defecto.');
    expect(render(noDefault)).toContain('href="/dashboard/treasury/settings"');
  });

  it('asks to open the till before collecting cash, with a link only for who can open one', () => {
    const noTill = { ...BASE, needsTill: true, blocked: true, financialAccountId: undefined };
    state.permissions = [];
    expect(render(noTill)).toContain('Para cobrar en efectivo tenés que tener tu caja abierta.');
    expect(render(noTill)).not.toContain('Abrir mi caja');
    state.permissions = ['treasury:cash:operate'];
    expect(render(noTill)).toContain('href="/dashboard/treasury/cash"');
  });

  it('says the cash goes into the open till of the cashier, without listing accounts', () => {
    const html = render({ ...BASE, till: { id: 'cs-1', accountId: 'till', accountName: 'Caja Central' } });
    expect(html).toContain('Tu caja abierta, <span class="font-medium">Caja Central</span>.');
    expect(html).not.toContain('Elegir cuenta');
    expect(html).not.toContain('role="combobox"');
  });

  it('warns when there are no accounts and links to create one only for who can', () => {
    const empty = { ...BASE, options: [], selected: null, missing: true, blocked: true, financialAccountId: undefined };
    state.permissions = [];
    expect(render(empty)).toContain('No hay cuentas de Tesorería activas');
    expect(render(empty)).not.toContain('Crear una cuenta');
    state.permissions = ['treasury:manage'];
    expect(render(empty)).toContain('Crear una cuenta');
  });
});

describe('POS notice for payment methods without an account', () => {
  const notice = (methods: Parameters<typeof PosAccountGapsNotice>[0]['methods']) =>
    renderToStaticMarkup(createElement(PosAccountGapsNotice, { methods }));

  it('shows nothing when every method has its account', () => {
    expect(notice([])).toBe('');
  });

  it('names the methods and links to the settings only for who can configure them', () => {
    state.permissions = [];
    expect(notice(['CARD'])).toContain('Tarjeta (débito/crédito) no tiene cuenta de Tesorería por defecto');
    expect(notice(['CARD'])).toContain('Pedile a un administrador');
    state.permissions = ['treasury:manage'];
    const html = notice(['CARD', 'BANK_TRANSFER']);
    expect(html).toContain('Tarjeta (débito/crédito), Transferencia bancaria no tienen cuenta');
    expect(html).toContain('href="/dashboard/treasury/settings"');
  });
});
