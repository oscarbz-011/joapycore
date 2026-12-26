import Decimal from "decimal.js";

// Las mismas fórmulas que BACK/src/common/money: lo que la pantalla estima
// tiene que ser exactamente lo que después se guarda y se factura.

export type MoneyValue = Decimal.Value;

const ZERO = new Decimal(0);

export function money(value: MoneyValue | null | undefined): Decimal {
  return value == null || value === "" ? ZERO : new Decimal(value);
}

/** Los montos en guaraníes son enteros; el medio redondea hacia arriba. */
export function roundGuaranies(value: MoneyValue): Decimal {
  return money(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}

export function sumMoney(values: readonly MoneyValue[]): Decimal {
  return values.reduce<Decimal>((sum, value) => sum.plus(money(value)), ZERO);
}

/** Cuotas exactas al guaraní: la diferencia va en la primera. */
export function splitInstallments(total: MoneyValue, count: number): Decimal[] {
  if (!Number.isInteger(count) || count < 1) return [];
  const whole = roundGuaranies(total);
  const base = whole.divToInt(count);
  const remainder = whole.minus(base.mul(count));
  return Array.from({ length: count }, (_, i) =>
    i === 0 ? base.plus(remainder) : base,
  );
}

function interestFactor(interestRate: MoneyValue | null | undefined): Decimal {
  return new Decimal(1).plus(money(interestRate).div(100));
}

export function chargedUnitPrice(
  unitPrice: MoneyValue,
  interestRate?: MoneyValue | null,
): Decimal {
  return roundGuaranies(money(unitPrice).mul(interestFactor(interestRate)));
}

export interface SaleLine {
  unitPrice: MoneyValue;
  quantity: MoneyValue;
}

export interface Surcharge {
  type: "FIXED" | "PERCENTAGE" | string | null | undefined;
  amount: MoneyValue | null | undefined;
}

export function saleAmounts(input: {
  lines: readonly SaleLine[];
  surcharge?: Surcharge | null;
  interestRate?: MoneyValue | null;
}) {
  const lines = input.lines.map((line) => {
    const unitPrice = chargedUnitPrice(line.unitPrice, input.interestRate);
    return { unitPrice, total: unitPrice.mul(line.quantity) };
  });
  const subtotal = sumMoney(lines.map((l) => l.total));

  let surcharge = ZERO;
  const amount = money(input.surcharge?.amount);
  if (!amount.isZero()) {
    const cashBase = sumMoney(
      input.lines.map((l) => money(l.unitPrice).mul(l.quantity)),
    );
    const cashSurcharge =
      input.surcharge?.type === "FIXED" ? amount : cashBase.mul(amount).div(100);
    surcharge = roundGuaranies(
      cashSurcharge.mul(interestFactor(input.interestRate)),
    );
  }

  return { lines, subtotal, surcharge, total: subtotal.plus(surcharge) };
}

/** Primera cuota (con la diferencia del reparto) y las demás, para mostrar. */
export function installmentPlan(total: MoneyValue, count: number) {
  const parts = splitInstallments(total, count);
  if (parts.length === 0) return null;
  return {
    count,
    first: parts[0].toNumber(),
    rest: parts.length > 1 ? parts[1].toNumber() : null,
  };
}

// Res. SDCU 1670/2022 (SEDECO) y SIFEN: lo que se paga en efectivo se
// redondea hacia abajo al múltiplo de 50, a favor del cliente. Igual que el
// backend (common/money/cash-rounding.ts).
const CASH_STEP = 50;

export interface PaymentPart {
  amount: MoneyValue;
  method: string;
}

const isCash = (p: PaymentPart) => p.method === 'CASH';

/** Redondeo (dRedon): solo sobre lo que queda por cobrar en efectivo. */
export function cashRounding(total: MoneyValue, payments: readonly PaymentPart[]): Decimal {
  if (!payments.some(isCash)) return ZERO;
  const electronic = sumMoney(payments.filter((p) => !isCash(p)).map((p) => p.amount || 0));
  const cashDue = money(total).minus(electronic);
  if (cashDue.lte(0)) return ZERO;
  return cashDue.mod(CASH_STEP);
}

/**
 * Redondeo al cobrar cuotas o cuentas por cobrar, igual que el backend: en
 * efectivo baja al múltiplo de 50 solo si salda lo elegido; un abono parcial
 * en efectivo tiene que poder darse con monedas.
 */
export function collectionRounding(
  amount: MoneyValue,
  method: string,
  settles: boolean,
): { rounding: Decimal; problem: string | null } {
  if (method !== "CASH") return { rounding: ZERO, problem: null };
  const rest = money(amount).mod(CASH_STEP);
  if (rest.isZero()) return { rounding: ZERO, problem: null };
  if (settles) return { rounding: rest, problem: null };
  const below = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 0 }).format(
    money(amount).minus(rest).toNumber(),
  );
  return {
    rounding: ZERO,
    problem: `En efectivo el monto tiene que ser múltiplo de Gs. 50 (por ejemplo Gs. ${below})`,
  };
}

/** Lo que hay que cobrar: el total menos el redondeo del efectivo. */
export function amountToPay(total: MoneyValue, payments: readonly PaymentPart[]): Decimal {
  return money(total).minus(cashRounding(total, payments));
}

/** Redondeo de un cobro que sale en uno o varios recibos: cada recibo se redondea solo. */
export function receiptsRounding(
  receipts: readonly { amount: MoneyValue; settles: boolean }[],
  method: string,
): { rounding: Decimal; problem: string | null } {
  const each = receipts.map((r) => collectionRounding(r.amount, method, r.settles));
  return {
    rounding: sumMoney(each.map((r) => r.rounding)),
    problem: each.find((r) => r.problem)?.problem ?? null,
  };
}
