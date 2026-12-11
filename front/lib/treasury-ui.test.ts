import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ jwtPayload: { sub: 'me', tenantId: 'tenant-1', permissions: state.permissions } }),
}));

const { TreasuryAccountField } = await import('@/components/treasury/treasury-account-field');
type Choice = Parameters<typeof TreasuryAccountField>[0]['account'];

const TILL = { id: 'till', name: 'Caja Central', type: 'CASH' as const, currency: 'PYG', branchId: null };
const BASE: Choice = {
  active: true,
  isLoading: false,
  error: null,
  options: [TILL],
  selected: 'till',
  missing: false,
  choose: () => undefined,
  financialAccountId: 'till',
  blocked: false,
};

const render = (account: Choice, direction?: 'IN' | 'OUT') =>
  renderToStaticMarkup(createElement(TreasuryAccountField, { account, direction }));

describe('treasury account field', () => {
  it('shows nothing when the treasury module is off', () => {
    expect(render({ ...BASE, active: false })).toBe('');
  });

  it('shows the proposed account and says whether the money comes in or goes out', () => {
    expect(render(BASE)).toContain('Entra en la cuenta');
    expect(render(BASE)).toContain('Caja Central');
    expect(render(BASE, 'OUT')).toContain('Sale de la cuenta');
  });

  it('asks to choose when there is no default for the payment method', () => {
    const html = render({ ...BASE, selected: null, missing: true, blocked: true, financialAccountId: undefined });
    expect(html).toContain('Elegir cuenta');
    expect(html).toContain('no hay una configurada por defecto');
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
