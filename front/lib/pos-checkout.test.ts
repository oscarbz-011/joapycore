import { describe, expect, it } from 'vitest';
import { eraseKey, paymentProgress, pressKey, quickCashAmounts } from './pos-checkout';
import { resolvePosViewMode } from './pos-view-mode';

describe('quick cash amounts', () => {
  it('proposes the round amounts a customer would pay with', () => {
    expect(quickCashAmounts(175_000)).toEqual([176_000, 180_000, 200_000]);
    expect(quickCashAmounts(18_500)).toEqual([20_000, 50_000, 100_000]);
  });

  it('skips the exact amount and nothing is proposed when nothing is due', () => {
    expect(quickCashAmounts(100_000)).toEqual([]);
    expect(quickCashAmounts(0)).toEqual([]);
  });
});

describe('keypad', () => {
  it('types digits, double and triple zeros', () => {
    expect(pressKey(0, '5')).toBe(5);
    expect(pressKey(5, '000')).toBe(5_000);
    expect(pressKey(17, '00')).toBe(1_700);
  });

  it('does not grow past twelve digits and erases the last one', () => {
    expect(pressKey(999_999_999_999, '1')).toBe(999_999_999_999);
    expect(eraseKey(1_750)).toBe(175);
    expect(eraseKey(7)).toBe(0);
  });
});

describe('payment progress', () => {
  it('tells what is missing or the change', () => {
    expect(paymentProgress(175_000, 100_000)).toEqual({ missing: 75_000, change: 0 });
    expect(paymentProgress(175_000, 200_000)).toEqual({ missing: 0, change: 25_000 });
  });
});

describe('POS view mode', () => {
  it('follows the device until the cashier chooses', () => {
    expect(resolvePosViewMode({ touchDevice: true })).toEqual({ mode: 'TOUCH', locked: false });
    expect(resolvePosViewMode({ touchDevice: false })).toEqual({ mode: 'DESKTOP', locked: false });
    expect(resolvePosViewMode({ chosen: 'DESKTOP', touchDevice: true })).toEqual({ mode: 'DESKTOP', locked: false });
  });

  it('uses the view fixed on the cash register over the cashier choice', () => {
    expect(resolvePosViewMode({ fixed: 'TOUCH', chosen: 'DESKTOP', touchDevice: false })).toEqual({
      mode: 'TOUCH',
      locked: true,
    });
  });

  it('ignores an unknown stored choice', () => {
    expect(resolvePosViewMode({ chosen: 'TABLET', touchDevice: false }).mode).toBe('DESKTOP');
  });
});

describe('POS payment methods', async () => {
  const { activePosMethods, firstPosMethod, keepAvailable, nextPosMethod, typedPayments } = await import(
    './pos-payment-methods'
  );
  const method = (id: string, type: 'CASH' | 'QR' | 'CARD', isActive = true) => ({
    id,
    name: id,
    type,
    isActive,
    position: 0,
  });
  const cash = method('Efectivo', 'CASH');
  const qr = method('Bancard QR', 'QR');
  const card = method('Tarjeta', 'CARD');

  it('starts in cash and proposes another method for a second payment', () => {
    expect(firstPosMethod([qr, cash, card])).toBe(cash);
    expect(firstPosMethod([qr, card])).toBe(qr);
    expect(nextPosMethod([cash, qr, card], ['Efectivo'])).toBe(qr);
    expect(nextPosMethod([cash], ['Efectivo'])).toBe(cash);
    expect(firstPosMethod([])).toBeUndefined();
  });

  it('offers only the active methods', () => {
    expect(activePosMethods([cash, method('Giros', 'CARD', false), qr])).toEqual([cash, qr]);
  });

  it('knows the type of each payment by its method', () => {
    expect(typedPayments([{ methodId: 'Bancard QR', amount: 5 }], [cash, qr])).toEqual([
      { methodId: 'Bancard QR', amount: 5, method: 'QR' },
    ]);
    expect(typedPayments([{ methodId: 'gone', amount: 5 }], [cash])).toEqual([]);
  });

  it('moves a payment to the first method when its method was taken out', () => {
    expect(keepAvailable([{ methodId: 'gone' }, { methodId: 'Bancard QR' }], [cash, qr])).toEqual([
      { methodId: 'Efectivo' },
      { methodId: 'Bancard QR' },
    ]);
  });
});
