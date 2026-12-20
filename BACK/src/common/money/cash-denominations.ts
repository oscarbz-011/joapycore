import { money, sumMoney, type Money } from './money';

export type DenominationKind = 'BILL' | 'COIN';

export interface CashCountLine {
  kind: DenominationKind;
  value: number | string;
  quantity: number;
}

/** Billetes y monedas en circulación, de mayor a menor. */
const DENOMINATIONS: Record<string, Record<DenominationKind, string[]>> = {
  PYG: {
    BILL: ['100000', '50000', '20000', '10000', '5000', '2000'],
    COIN: ['1000', '500', '100', '50'],
  },
  USD: {
    BILL: ['100', '50', '20', '10', '5', '2', '1'],
    COIN: ['1', '0.5', '0.25', '0.1', '0.05', '0.01'],
  },
};

export function denominationsFor(currency: string) {
  return DENOMINATIONS[currency] ?? null;
}

export class InvalidCashCount extends Error {}

/** Valida el arqueo y devuelve el total con las líneas que tienen cantidad. */
export function countCash(
  currency: string,
  lines: readonly CashCountLine[],
): {
  total: Money;
  lines: { kind: DenominationKind; value: string; quantity: number }[];
} {
  const set = denominationsFor(currency);
  if (!set) {
    throw new InvalidCashCount(`En ${currency} se declara solo el total`);
  }
  const seen = new Set<string>();
  const kept: { kind: DenominationKind; value: string; quantity: number }[] =
    [];
  for (const line of lines) {
    const value = set[line.kind]?.find((d) => money(d).eq(money(line.value)));
    if (!value) {
      throw new InvalidCashCount(
        `${line.kind === 'BILL' ? 'Billete' : 'Moneda'} de ${line.value} no existe en ${currency}`,
      );
    }
    const key = `${line.kind}:${value}`;
    if (seen.has(key)) {
      throw new InvalidCashCount(
        `Repetiste ${line.kind === 'BILL' ? 'el billete' : 'la moneda'} de ${value}`,
      );
    }
    seen.add(key);
    if (!Number.isInteger(line.quantity) || line.quantity < 0) {
      throw new InvalidCashCount('Las cantidades son enteros positivos');
    }
    if (line.quantity > 0)
      kept.push({ kind: line.kind, value, quantity: line.quantity });
  }
  const total = sumMoney(kept.map((l) => money(l.value).times(l.quantity)));
  return { total, lines: kept };
}
