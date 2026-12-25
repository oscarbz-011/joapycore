import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { InstallmentsTable } from '@/app/(dashboard)/dashboard/payments/_collect';
import type { Installment } from './api/finance';

vi.mock('@/components/receipt-button', () => ({ ReceiptButton: () => null }));

const paid: Installment = {
  id: 'i1',
  loanId: 'loan-1',
  number: 1,
  dueDate: '2026-10-05T00:00:00.000Z',
  amount: 182563,
  paidAmount: 182563,
  paidAt: '2026-12-24T03:19:00.000Z',
  paymentDate: null,
  status: 'PAID',
  notes: null,
  interestCharges: [],
  receiptItems: [
    {
      id: 'r1',
      amountApplied: '36513.00000000',
      componentName: 'Gastos de Cobranza',
      receipt: { receiptNumber: '001-001-0000033', issuedAt: '2026-12-24T03:19:00.000Z' },
    },
    {
      id: 'r2',
      amountApplied: '9858.00000000',
      componentName: 'Interés moratorio',
      receipt: { receiptNumber: '001-001-0000033', issuedAt: '2026-12-24T03:19:00.000Z' },
    },
  ],
};

const render = (installments: Installment[]) =>
  renderToStaticMarkup(
    createElement(InstallmentsTable, { installments, selection: {}, onToggle: () => undefined }),
  );

const chargesButton = (html: string) => html.match(/<button[^>]*aria-label="Recargos[^"]*"[^>]*>/)?.[0] ?? '';

describe('installments table surcharges', () => {
  it('keeps showing the surcharges collected on a paid installment', () => {
    const html = render([paid]);

    expect(chargesButton(html)).toMatch(/aria-label="Recargos de la cuota 1: Gs\.\s46\.371"/);
    expect(chargesButton(html)).not.toContain('text-destructive');
  });

  it('marks the surcharges in red while some are still pending', () => {
    const html = render([
      {
        ...paid,
        status: 'PARTIAL',
        paidAmount: 100000,
        interestCharges: [{ id: 'c1', amount: '4199', component: { name: 'Interés moratorio' } }],
      },
    ]);

    expect(chargesButton(html)).toMatch(/Gs\.\s50\.570/);
    expect(chargesButton(html)).toContain('text-destructive');
  });

  it('shows a dash when the installment never had surcharges', () => {
    const html = render([{ ...paid, receiptItems: [] }]);

    expect(chargesButton(html)).toBe('');
  });
});
