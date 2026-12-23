import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { CashDeposit } from './api/treasury';

const state = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ jwtPayload: { sub: 'me', tenantId: 'tenant-1', permissions: state.permissions } }),
}));

const { default: CashDepositsPage } = await import('@/app/(dashboard)/dashboard/treasury/deposits/page');

const deposit = (over: Partial<CashDeposit> = {}): CashDeposit => ({
  id: 'dep-1',
  sessionId: 'cs-1',
  fromAccount: { id: 'till', name: 'Caja 1' },
  toAccount: { id: 'vault', name: 'Bóveda' },
  currency: 'PYG',
  amount: '400000',
  status: 'PENDING',
  sentAt: '2026-12-20T20:00:00.000Z',
  sentBy: { id: 'u-1', firstName: 'Juan', lastName: 'Pérez' },
  receivedAmount: null,
  difference: null,
  decidedAt: null,
  decidedBy: null,
  decisionNote: null,
  ...over,
});

const render = (rows: CashDeposit[]) => {
  const client = new QueryClient();
  client.setQueryData(['cash-deposits', 'PENDING'], rows);
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(CashDepositsPage)),
  );
};

describe('depósitos de cierre', () => {
  it('lists what each till sent, one datum per column', () => {
    state.permissions = ['treasury:read'];
    const html = render([deposit()]);
    expect(html).toContain('Caja 1');
    expect(html).toContain('Bóveda');
    expect(html).toContain('Juan Pérez');
    expect(html).toContain('Por confirmar');
    expect(html).toContain('href="/dashboard/treasury/cash/sessions/cs-1"');
  });

  it('offers to confirm only to who can move funds', () => {
    state.permissions = ['treasury:read'];
    expect(render([deposit()])).not.toContain('/dashboard/treasury/deposits/dep-1');
    state.permissions = ['treasury:read', 'treasury:move'];
    expect(render([deposit()])).toContain('href="/dashboard/treasury/deposits/dep-1"');
  });

  it('says when there is nothing to confirm', () => {
    state.permissions = ['treasury:move'];
    expect(render([])).toContain('No hay depósitos por confirmar.');
  });
});
