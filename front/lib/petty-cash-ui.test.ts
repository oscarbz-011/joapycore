import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { PettyCashExpense, PettyCashFund, PettyCashSettings } from './api/petty-cash';

const state = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: { id: 'ana' },
    jwtPayload: { sub: 'ana', tenantId: 'tenant-1', permissions: state.permissions },
  }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const { default: PettyCashPage } = await import('@/app/(dashboard)/dashboard/treasury/petty-cash/page');
const { ExpensesTable } = await import('@/components/treasury/petty-cash/petty-cash-ui');

const fund: PettyCashFund = {
  id: 'f1',
  accountId: 'a1',
  name: 'Caja chica central',
  branch: null,
  currency: 'PYG',
  isActive: true,
  custodian: { id: 'ana', firstName: 'Ana', lastName: 'Prueba' },
  fixedAmount: '500000',
  expenseCap: null,
  balance: '450000',
  unreimbursed: '50000',
  recorded: '50000',
  submitted: '0',
  refused: '0',
  pendingApproval: '0',
  pendingApprovalCount: 0,
  advancesOutstanding: '0',
  openAdvances: 0,
  gap: '0',
};

const expense = (over: Partial<PettyCashExpense> = {}): PettyCashExpense => ({
  id: 'e1',
  fundId: 'f1',
  advance: null,
  category: { id: 'c1', name: 'Limpieza' },
  date: '2026-12-20',
  amount: '50000',
  description: 'Lavandina',
  supplierName: 'Limpieza SA',
  supplierRuc: '80012345-0',
  receiptType: 'INVOICE',
  receiptNumber: '001-001-0000123',
  timbrado: '12345678',
  taxed10: '50000',
  taxed5: '0',
  exempt: '0',
  receiptFileId: null,
  status: 'RECORDED',
  createdAt: '2026-12-20T12:00:00.000Z',
  createdBy: { id: 'ana', firstName: 'Ana', lastName: 'Prueba' },
  decidedAt: null,
  decidedBy: null,
  decisionNote: null,
  settlement: null,
  reviewNote: null,
  ...over,
});

const renderList = (permissions: string[], settings: PettyCashSettings, funds: PettyCashFund[]) => {
  state.permissions = permissions;
  const client = new QueryClient();
  client.setQueryData(['petty-cash-settings'], settings);
  client.setQueryData(['petty-cash-funds'], funds);
  client.setQueryData(['petty-cash-approvals'], []);
  client.setQueryData(['petty-cash-open-advances'], []);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(PettyCashPage)));
};

const settings = (enabled: boolean): PettyCashSettings => ({ enabled, maxPerBranch: 1, photoRequired: false, advanceHours: 48 });

describe('petty cash list', () => {
  it('lists the funds with their cash and what is waiting to be replenished', () => {
    const html = renderList(['treasury:petty-cash:operate'], settings(true), [fund]);
    expect(html).toContain('Caja chica central');
    expect(html).toContain('/dashboard/treasury/petty-cash/f1');
    expect(html).not.toContain('Nueva caja chica');
  });

  it('offers to create one only to managers and only when the company uses it', () => {
    expect(renderList(['treasury:read', 'treasury:manage'], settings(true), [])).toContain('Nueva caja chica');
    const off = renderList(['treasury:read', 'treasury:manage'], settings(false), []);
    expect(off).not.toContain('Nueva caja chica');
    expect(off).toContain('no está activada');
  });

  it('tells a custodian without funds that none is assigned', () => {
    expect(renderList(['treasury:petty-cash:operate'], settings(true), [])).toContain('No tenés ninguna caja chica a tu cargo');
  });
});

describe('ExpensesTable', () => {
  const render = (rows: PettyCashExpense[]) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ExpensesTable, { expenses: rows, currency: 'PYG' }),
      ),
    );

  it('shows the status in words and the photo only when there is one', () => {
    const html = render([expense(), expense({ id: 'e2', status: 'REFUSED', receiptFileId: 'file-1' })]);
    expect(html).toContain('Sin rendir');
    expect(html).toContain('A devolver');
    expect(html.match(/Ver la foto del comprobante/g)).toHaveLength(1);
  });

  it('says so when there are no expenses', () => {
    expect(render([])).toContain('No hay gastos.');
  });
});
