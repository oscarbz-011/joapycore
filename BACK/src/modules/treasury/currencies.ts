import { Prisma } from '@prisma/client';
import { money, type Money, type MoneyValue } from '../../common/money/money';
import { CURRENCY_CATALOG } from './currency-catalog';

export const CURRENCIES = CURRENCY_CATALOG;

export type CurrencyCode = keyof typeof CURRENCIES;

export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

export function isCurrency(code: string): code is CurrencyCode {
  return Object.hasOwn(CURRENCIES, code);
}

/** Al medio hacia arriba, con los decimales que admite la moneda. */
export function roundIn(currency: string, value: MoneyValue): Money {
  const decimals = isCurrency(currency) ? CURRENCIES[currency].decimals : 2;
  return money(value).toDecimalPlaces(decimals, Prisma.Decimal.ROUND_HALF_UP);
}
