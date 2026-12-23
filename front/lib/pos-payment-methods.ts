import type { PosPaymentMethod } from './api/pos';

/** Orden en que el POS muestra los medios de pago. */
export const POS_PAYMENT_METHOD_ORDER: PosPaymentMethod[] = [
  'CASH',
  'QR',
  'CARD',
  'BANK_TRANSFER',
  'PAGO_EXPRESS',
  'AQUI_PAGO',
  'CHECK',
];

/** Lo que ofrece el POS mientras la empresa no eligió otra cosa. */
export const DEFAULT_POS_PAYMENT_METHODS: PosPaymentMethod[] = ['CASH', 'QR', 'CARD'];

export function sortPosMethods(methods: readonly PosPaymentMethod[]): PosPaymentMethod[] {
  return POS_PAYMENT_METHOD_ORDER.filter((m) => methods.includes(m));
}

export function toggleMethod(methods: readonly PosPaymentMethod[], method: PosPaymentMethod): PosPaymentMethod[] {
  return methods.includes(method) ? methods.filter((m) => m !== method) : sortPosMethods([...methods, method]);
}

/** El primer cobro arranca en efectivo si el POS lo acepta. */
export function firstPosMethod(methods: readonly PosPaymentMethod[]): PosPaymentMethod {
  return methods.includes('CASH') ? 'CASH' : (methods[0] ?? 'CASH');
}

/** Para un segundo cobro se propone otro medio distinto de los ya usados. */
export function nextPosMethod(
  methods: readonly PosPaymentMethod[],
  used: readonly PosPaymentMethod[],
): PosPaymentMethod {
  return methods.find((m) => !used.includes(m)) ?? firstPosMethod(methods);
}
