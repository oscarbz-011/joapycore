import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { countGap, countProblem, formatDateTime, outflowProblem, personName } from './treasury';

const { CashCountForm } = await import('@/components/treasury/cash/cash-count-form');

describe('arqueo de caja', () => {
  it('reports a surplus or shortage against the expected cash', () => {
    expect(countGap(null, '500000')).toBeNull();
    expect(countGap(500_000, '500000')?.needsNote).toBe(false);
    const short = countGap(480_000, '500000');
    expect(short?.needsNote).toBe(true);
    expect(short?.gap.toString()).toBe('-20000');
  });

  it('asks for the counted cash and a note when it does not match', () => {
    expect(countProblem(null, '500000', '')).toBe('Indicá cuánto efectivo contaste');
    expect(countProblem(500_000, '500000', '')).toBeNull();
    expect(countProblem(480_000, '500000', ' ')).toBe('Lo contado no coincide con lo esperado: explicá la diferencia');
    expect(countProblem(480_000, '500000', 'Faltaban billetes')).toBeNull();
  });

  it('shows the expected cash in the currency of the till', () => {
    const html = renderToStaticMarkup(
      createElement(CashCountForm, {
        expected: '1019142',
        currency: 'PYG',
        expectedLabel: 'Esperado en la caja',
        submitLabel: 'Cerrar caja',
        pendingLabel: 'Cerrando…',
        isPending: false,
        error: '',
        onCancel: () => undefined,
        onSubmit: () => undefined,
      }),
    );
    expect(html).toContain('Esperado en la caja');
    expect(html).toContain('1.019.142');
    expect(html).toContain('Efectivo contado (PYG)');
  });
});

describe('egresos de caja', () => {
  it('needs an amount, a reason and enough cash in the till', () => {
    expect(outflowProblem({ amount: 0, reason: 'Depósito' }, '500000')).toBe('Indicá el monto');
    expect(outflowProblem({ amount: 100_000, reason: ' a ' }, '500000')).toBe('Explicá el motivo');
    expect(outflowProblem({ amount: 600_000, reason: 'Depósito' }, '500000')).toBe(
      'No hay suficiente efectivo en la caja',
    );
    expect(outflowProblem({ amount: 100_000, reason: 'Depósito' }, '500000')).toBeNull();
  });
});

describe('datos de la sesión', () => {
  it('shows date and time in Paraguay', () => {
    expect(formatDateTime('2026-12-19T15:30:00Z')).toBe('19/12/2026 12:30');
    expect(formatDateTime(null)).toBe('—');
  });

  it('names who opened or closed the till', () => {
    expect(personName({ firstName: 'Ana', lastName: 'Gómez' })).toBe('Ana Gómez');
    expect(personName(null)).toBe('—');
  });
});
