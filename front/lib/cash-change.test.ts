import { describe, expect, it } from 'vitest';
import { cashChange } from './cash-change';

describe('cashChange', () => {
  it('returns the change when the customer hands more than the total', () => {
    expect(cashChange(175000, '200000')).toEqual({ entered: true, change: 25000, short: 0 });
  });

  it('returns what is missing when the cash does not cover the total', () => {
    expect(cashChange(175000, '150000')).toEqual({ entered: true, change: 0, short: 25000 });
  });

  it('has nothing to give back when the amount is exact', () => {
    expect(cashChange(175000, '175000')).toEqual({ entered: true, change: 0, short: 0 });
  });

  it('ignores an empty amount', () => {
    expect(cashChange(175000, '  ')).toEqual({ entered: false, change: 0, short: 0 });
  });
});

describe('cash change field', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { CashChangeField } = await import('@/components/treasury/cash-change-field');
  const render = (received: string) =>
    renderToStaticMarkup(
      createElement(CashChangeField, {
        id: 'received',
        state: { received, setReceived: () => undefined, ...cashChange(175000, received) },
      }),
    );

  it('shows the change to give back', () => {
    expect(render('200000')).toContain('Vuelto: Gs. 25.000');
  });

  it('warns when the cash falls short', () => {
    expect(render('150000')).toContain('Faltan Gs. 25.000');
  });

  it('shows no result until the cashier types the amount', () => {
    const html = render('');
    expect(html).toContain('Monto recibido');
    expect(html).not.toContain('Vuelto');
  });
});
