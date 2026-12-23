import type Decimal from 'decimal.js';
import { money, sumMoney } from './money';

export type DenominationKind = 'BILL' | 'COIN';

export interface Denomination {
  kind: DenominationKind;
  value: number;
}

// El backend valida contra la misma lista (BACK/src/common/money/cash-denominations.ts).
const DENOMINATIONS: Record<string, Record<DenominationKind, number[]>> = {
  PYG: {
    BILL: [100000, 50000, 20000, 10000, 5000, 2000],
    COIN: [1000, 500, 100, 50],
  },
  USD: {
    BILL: [100, 50, 20, 10, 5, 2, 1],
    COIN: [1, 0.5, 0.25, 0.1, 0.05, 0.01],
  },
};

export function denominationsFor(currency: string): Record<DenominationKind, Denomination[]> | null {
  const set = DENOMINATIONS[currency];
  if (!set) return null;
  return {
    BILL: set.BILL.map((value) => ({ kind: 'BILL', value })),
    COIN: set.COIN.map((value) => ({ kind: 'COIN', value })),
  };
}

export const denominationKey = (d: Denomination) => `${d.kind}:${d.value}`;

/** Cantidad contada por billete o moneda, indexada por `denominationKey`. */
export type CashQuantities = Record<string, number>;

export function countLines(currency: string, quantities: CashQuantities) {
  const set = denominationsFor(currency);
  if (!set) return [];
  return [...set.BILL, ...set.COIN]
    .map((d) => ({ ...d, quantity: quantities[denominationKey(d)] ?? 0 }))
    .filter((line) => line.quantity > 0);
}

export function countTotal(currency: string, quantities: CashQuantities) {
  return sumMoney(countLines(currency, quantities).map((l) => money(l.value).times(l.quantity)));
}

/** Lo que el arqueo manda al backend: por billetes y monedas, o el total donde no hay desglose. */
export function countPayload(currency: string, quantities: CashQuantities, total: number | null) {
  return denominationsFor(currency)
    ? { count: countLines(currency, quantities) }
    : { declared: total ?? 0 };
}

export interface FundForm {
  enabled: boolean;
  amount: number;
  source: 'ACCOUNT' | 'OTHER';
  fromAccountId: string | null;
  origin: string;
}

export const EMPTY_FUND: FundForm = {
  enabled: false,
  amount: 0,
  source: 'ACCOUNT',
  fromAccountId: null,
  origin: '',
};

export const fundAmount = (fund: FundForm) => (fund.enabled ? fund.amount : 0);

export function fundProblem(fund: FundForm): string | null {
  if (!fund.enabled) return null;
  if (fund.amount <= 0) return 'Indicá el monto del fondo';
  if (fund.source === 'ACCOUNT' && !fund.fromAccountId) return 'Elegí de qué cuenta sale el fondo';
  if (fund.source === 'OTHER' && fund.origin.trim().length < 3) return 'Indicá de dónde viene el fondo';
  return null;
}

export function fundPayload(fund: FundForm) {
  if (!fund.enabled) return undefined;
  return fund.source === 'ACCOUNT'
    ? { amount: fund.amount, fromAccountId: fund.fromAccountId ?? undefined }
    : { amount: fund.amount, origin: fund.origin.trim() };
}

export function depositProblem(
  counted: Decimal.Value,
  keep: number,
  depositAccountId: string | null,
): string | null {
  if (keep < 0 || money(keep).gt(money(counted))) return 'Lo que queda en la caja no puede ser más que lo contado';
  if (money(counted).minus(keep).gt(0) && !depositAccountId) {
    return 'Elegí la cuenta a la que va el efectivo que no queda en la caja';
  }
  return null;
}

/** Por defecto queda en la caja el mismo cambio con el que abrió, si alcanza. */
export function defaultKeep(openingDeclared: Decimal.Value, counted: Decimal.Value): number {
  const opening = money(openingDeclared);
  return (opening.lt(money(counted)) ? opening : money(counted)).toNumber();
}
