import { money, type MoneyValue } from './money';

export interface CashChange {
  /** Sin monto recibido no hay nada que calcular. */
  entered: boolean;
  change: number;
  short: number;
}

export function cashChange(total: MoneyValue, received: string): CashChange {
  const raw = received.trim();
  if (!raw) return { entered: false, change: 0, short: 0 };
  const diff = money(raw).minus(money(total));
  return {
    entered: true,
    change: diff.isPositive() ? diff.toNumber() : 0,
    short: diff.isNegative() ? diff.abs().toNumber() : 0,
  };
}
