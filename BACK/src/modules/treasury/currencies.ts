import { Prisma } from '@prisma/client';
import { money, type Money, type MoneyValue } from '../../common/money/money';

export const CURRENCIES = {
  PYG: { name: 'Guaraní', symbol: 'Gs', decimals: 0 },
  USD: { name: 'Dólar estadounidense', symbol: 'US$', decimals: 2 },
  BRL: { name: 'Real brasileño', symbol: 'R$', decimals: 2 },
  ARS: { name: 'Peso argentino', symbol: 'AR$', decimals: 2 },
  EUR: { name: 'Euro', symbol: '€', decimals: 2 },
} as const;

export type CurrencyCode = keyof typeof CURRENCIES;

export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

export function isCurrency(code: string): code is CurrencyCode {
  return code in CURRENCIES;
}

/** Al medio hacia arriba, con los decimales que admite la moneda. */
export function roundIn(currency: string, value: MoneyValue): Money {
  const decimals = isCurrency(currency) ? CURRENCIES[currency].decimals : 2;
  return money(value).toDecimalPlaces(decimals, Prisma.Decimal.ROUND_HALF_UP);
}
