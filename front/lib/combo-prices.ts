import Decimal from 'decimal.js';
import { money, roundGuaranies, sumMoney, type MoneyValue } from './money';

export interface ComboLine {
  listPrice: MoneyValue;
  quantity: number;
}

/** Precio del combo: fijo, o el de lista con el descuento, en guaraníes enteros. */
export function comboTargetTotal(
  lines: readonly ComboLine[],
  mode: 'FIXED' | 'PERCENTAGE' | string,
  fixedPrice: MoneyValue | null | undefined,
  discountPercentage: MoneyValue | null | undefined,
): Decimal {
  if (mode === 'FIXED') return roundGuaranies(fixedPrice ?? 0);
  const list = sumMoney(lines.map((l) => money(l.listPrice).mul(l.quantity)));
  return roundGuaranies(list.mul(money(100).minus(money(discountPercentage ?? 0))).div(100));
}

/**
 * Precio unitario de cada línea del combo, en guaraníes enteros, repartido
 * según su peso en el precio de lista. La diferencia la absorbe la línea de
 * menor cantidad: con cantidad 1 el combo suma exacto.
 */
export function allocateComboUnitPrices(lines: readonly ComboLine[], target: MoneyValue): number[] {
  if (lines.length === 0) return [];
  const listTotals = lines.map((l) => money(l.listPrice).mul(l.quantity));
  const listTotal = sumMoney(listTotals);
  const quantities = sumMoney(lines.map((l) => l.quantity));
  const weight = (i: number) =>
    listTotal.gt(0) ? listTotals[i].div(listTotal) : money(lines[i].quantity).div(quantities);

  const absorber = lines.reduce(
    (best, line, i) => (line.quantity > 0 && line.quantity < lines[best].quantity ? i : best),
    0,
  );
  const units = lines.map((line, i) =>
    i === absorber || line.quantity <= 0
      ? money(0)
      : roundGuaranies(money(target).mul(weight(i)).div(line.quantity)),
  );
  const others = sumMoney(units.map((unit, i) => unit.mul(lines[i].quantity)));
  const absorberQty = lines[absorber].quantity;
  units[absorber] =
    absorberQty > 0 ? roundGuaranies(money(target).minus(others).div(absorberQty)) : money(0);
  return units.map((unit) => unit.toNumber());
}
