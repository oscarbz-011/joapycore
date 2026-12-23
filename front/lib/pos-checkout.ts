/** Billetes en circulación, para proponer con cuánto paga el cliente. */
const PYG_BILLS = [2_000, 5_000, 10_000, 20_000, 50_000, 100_000] as const;
const MAX_QUICK_AMOUNTS = 4;
const MAX_DIGITS = 12;

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '00' | '000';

/** Montos redondos mayores a lo que falta, como paga un cliente con billetes. */
export function quickCashAmounts(due: number): number[] {
  if (!(due > 0)) return [];
  const amounts = new Set<number>();
  for (const bill of PYG_BILLS) {
    const rounded = Math.ceil(due / bill) * bill;
    if (rounded > due) amounts.add(rounded);
  }
  return [...amounts].sort((a, b) => a - b).slice(0, MAX_QUICK_AMOUNTS);
}

/** Suma una tecla al monto que se está escribiendo, sin ceros a la izquierda. */
export function pressKey(amount: number, key: KeypadKey): number {
  const digits = `${amount > 0 ? Math.trunc(amount) : ''}${key}`.replace(/^0+/, '');
  if (digits.length > MAX_DIGITS) return amount;
  return Number(digits || 0);
}

/** Borra el último dígito. */
export function eraseKey(amount: number): number {
  return Math.trunc(Math.max(0, amount) / 10);
}

export interface PaymentProgress {
  /** Lo que todavía no se cubrió. */
  missing: number;
  /** Lo que se devuelve; solo se puede dar en efectivo. */
  change: number;
}

export function paymentProgress(toPay: number, paid: number): PaymentProgress {
  return { missing: Math.max(0, toPay - paid), change: Math.max(0, paid - toPay) };
}

export function formatGs(amount: number): string {
  return new Intl.NumberFormat('es-PY', { style: 'currency', currency: 'PYG', maximumFractionDigits: 0 }).format(
    amount || 0,
  );
}
