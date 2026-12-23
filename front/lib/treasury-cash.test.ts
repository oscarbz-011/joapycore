import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  closingDepositLabel,
  depositReceiptProblem,
  formatDateTime,
  outflowProblem,
  personName,
} from './treasury';

const { CashCountForm } = await import('@/components/treasury/cash/cash-count-form');

describe('arqueo de caja', () => {
  it('shows the summary, the bills and coins and the total in the currency of the till', () => {
    const html = renderToStaticMarkup(
      createElement(CashCountForm, {
        expected: '1019142',
        currency: 'PYG',
        summary: [{ label: '(=) Esperado en la caja', value: '1019142', strong: true }],
        submitLabel: 'Cerrar caja',
        pendingLabel: 'Cerrando…',
        isPending: false,
        error: '',
        onCancel: () => undefined,
        onSubmit: () => undefined,
      }),
    );
    expect(html).toContain('(=) Esperado en la caja');
    expect(html).toContain('1.019.142');
    expect(html).toContain('Billetes');
    expect(html).toContain('Monedas');
    expect(html).toContain('Cantidad de billetes de Gs. 100.000');
    expect(html).toContain('Cantidad de monedas de Gs. 50');
    expect(html).toContain('Faltante de Gs. 1.019.142');
  });

  it('asks only for the total in a currency without denominations', () => {
    const html = renderToStaticMarkup(
      createElement(CashCountForm, {
        expected: '100',
        currency: 'BRL',
        summary: [],
        submitLabel: 'Abrir caja',
        pendingLabel: 'Abriendo…',
        isPending: false,
        error: '',
        onCancel: () => undefined,
        onSubmit: () => undefined,
      }),
    );
    expect(html).toContain('Efectivo contado (BRL)');
    expect(html).not.toContain('Billetes');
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

describe('depósitos de cierre', () => {
  it('lets the deposit be confirmed as sent, or with less and a reason', () => {
    expect(depositReceiptProblem('400000', 400000, '')).toBeNull();
    expect(depositReceiptProblem('400000', 390000, '')).toBe('Llegó otro monto: explicá la diferencia');
    expect(depositReceiptProblem('400000', 390000, 'Faltó un billete')).toBeNull();
    expect(depositReceiptProblem('400000', 0, 'No llegó nada')).toBeNull();
  });

  it('never accepts more than was sent, a negative amount or no amount', () => {
    expect(depositReceiptProblem('400000', 400001, 'x')).toBe('No puede llegar más de lo que se envió');
    expect(depositReceiptProblem('400000', -1, 'x')).toBe('El monto no puede ser negativo');
    expect(depositReceiptProblem('400000', null, '')).toBe('Indicá cuánto llegó');
  });

  it('says where the closing deposit stands', () => {
    expect(closingDepositLabel('Bóveda', { status: 'PENDING' })).toBe('A depositar en Bóveda, por confirmar');
    expect(closingDepositLabel('Bóveda', { status: 'CONFIRMED' })).toBe('Depositado en Bóveda');
    expect(closingDepositLabel('Bóveda', { status: 'REJECTED' })).toBe('Rechazado en Bóveda: volvió a la caja');
    expect(closingDepositLabel('Bóveda', null)).toBe('Depositado en Bóveda');
  });
});
