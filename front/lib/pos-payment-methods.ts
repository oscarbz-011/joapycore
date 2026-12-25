import type { PosPaymentOption, PosSaleOrder } from './api/pos';
import { paymentMethodLabel, type PaymentMethod } from './payment-methods';

/** Lo que el POS ofrece al cobrar: los medios activos, en el orden de la empresa. */
export function activePosMethods(all: readonly PosPaymentOption[]): PosPaymentOption[] {
  return all.filter((m) => m.isActive);
}

/** El primer cobro arranca en efectivo si el POS lo tiene. */
export function firstPosMethod(methods: readonly PosPaymentOption[]): PosPaymentOption | undefined {
  return methods.find((m) => m.type === 'CASH') ?? methods[0];
}

/** Para un segundo cobro se propone un medio distinto de los ya usados. */
export function nextPosMethod(
  methods: readonly PosPaymentOption[],
  usedIds: readonly string[],
): PosPaymentOption | undefined {
  return methods.find((m) => !usedIds.includes(m.id)) ?? firstPosMethod(methods);
}

export function methodById(methods: readonly PosPaymentOption[], id: string): PosPaymentOption | undefined {
  return methods.find((m) => m.id === id);
}

/** Los pagos con su tipo, que es lo que decide el vuelto, el redondeo y la cuenta. */
export function typedPayments<T extends { methodId: string; amount: number }>(
  lines: readonly T[],
  methods: readonly PosPaymentOption[],
): (T & { method: PaymentMethod })[] {
  return lines.flatMap((line) => {
    const method = methodById(methods, line.methodId);
    return method ? [{ ...line, method: method.type }] : [];
  });
}

/** Si la empresa dio de baja un medio mientras la caja estaba abierta, el pago pasa al primero disponible. */
export function keepAvailable<T extends { methodId: string }>(
  lines: readonly T[],
  methods: readonly PosPaymentOption[],
): T[] {
  const fallback = firstPosMethod(methods);
  return lines.map((line) =>
    methodById(methods, line.methodId) || !fallback ? line : { ...line, methodId: fallback.id },
  );
}

export interface SessionMethodTotal {
  name: string;
  count: number;
  total: number;
}

/** Ventas de la sesión por medio de pago, para el arqueo de cierre. */
export function sessionSalesByMethod(sales: readonly PosSaleOrder[]): {
  rows: SessionMethodTotal[];
  salesCount: number;
  total: number;
} {
  const rows = new Map<string, SessionMethodTotal>();
  let total = 0;
  for (const sale of sales) {
    for (const payment of sale.salePayments) {
      const name = payment.methodName ?? paymentMethodLabel(payment.paymentMethod);
      const row = rows.get(name) ?? { name, count: 0, total: 0 };
      row.count += 1;
      row.total += Number(payment.amount);
      rows.set(name, row);
      total += Number(payment.amount);
    }
  }
  return {
    rows: [...rows.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'es')),
    salesCount: sales.length,
    total,
  };
}
