import { money, sumMoney } from '@/lib/money';
import type { Installment } from './api/finance';
import { chargesTotalOf, distributeAmount, outstandingOf } from './finance-distribute';
import { daysOverdue } from './overdue';
import { formatDatePY } from '@/lib/date';

/** Cuota → monto a cobrar. */
export type Selection = Record<string, number>;

export function isPayable(inst: Installment): boolean {
  return inst.status !== 'PAID' && outstandingOf(inst) > 0;
}

export function isOverdue(inst: Installment, now: Date = new Date()): boolean {
  return isPayable(inst) && daysOverdue(inst.dueDate, now) > 0;
}

export interface LoanSummary {
  paid: number;
  /** Saldo de cuotas, sin recargos. */
  principal: number;
  charges: number;
  /** Lo que salda la deuda hoy: cuotas más recargos. */
  owedToday: number;
  overdueCount: number;
  /** Cuotas vencidas con sus recargos. */
  overdue: number;
  /** Próxima cuota sin pagar. */
  nextDue: Installment | null;
}

export function loanSummary(installments: Installment[], now: Date = new Date()): LoanSummary {
  const open = installments.filter(isPayable).sort((a, b) => a.number - b.number);
  const overdue = open.filter((inst) => isOverdue(inst, now));
  const sum = (list: Installment[], of: (inst: Installment) => number) =>
    sumMoney(list.map(of)).toNumber();
  const principalOf = (inst: Installment) => {
    const left = money(inst.amount).minus(inst.paidAmount);
    return left.isNegative() ? 0 : left.toNumber();
  };
  const charges = sum(installments, chargesTotalOf);
  const principal = sum(installments, principalOf);
  return {
    paid: sum(installments, (inst) => Number(inst.paidAmount)),
    principal,
    charges,
    owedToday: principal + charges,
    overdueCount: overdue.length,
    overdue: sum(overdue, outstandingOf),
    nextDue: open[0] ?? null,
  };
}

const full = (list: Installment[]): Selection =>
  Object.fromEntries(list.map((inst) => [inst.id, outstandingOf(inst)]));

export function selectOverdue(installments: Installment[], now: Date = new Date()): Selection {
  return full(installments.filter((inst) => isOverdue(inst, now)));
}

export function selectAll(installments: Installment[]): Selection {
  return full(installments.filter(isPayable));
}

/** Las cuotas más viejas que cubre un monto; la última puede quedar parcial. */
export function selectByAmount(
  installments: Installment[],
  amount: number,
): { selection: Selection; leftover: number; lastIsPartial: boolean } {
  const { items, remaining } = distributeAmount(installments, amount);
  return {
    selection: Object.fromEntries(items.map((item) => [item.installmentId, item.amount])),
    leftover: remaining,
    lastIsPartial: items.length > 0 && !items[items.length - 1].isFull,
  };
}

export function toggle(selection: Selection, inst: Installment): Selection {
  if (selection[inst.id] != null) {
    const next = { ...selection };
    delete next[inst.id];
    return next;
  }
  return { ...selection, [inst.id]: outstandingOf(inst) };
}

export function selectionTotal(selection: Selection): number {
  return sumMoney(Object.values(selection)).toNumber();
}

/** Fecha del último pago cargado; si no la hay, la de cuando quedó saldada. */
export function installmentPaidOn(
  inst: Pick<Installment, 'paidAmount' | 'paymentDate' | 'paidAt'>,
): string {
  if (Number(inst.paidAmount) <= 0) return '—';
  if (inst.paymentDate) return formatDatePY(inst.paymentDate, 'utc');
  return inst.paidAt ? formatDatePY(inst.paidAt, 'local') : '—';
}

export interface InstallmentChargeLine {
  id: string;
  name: string;
  amount: number;
  /** null mientras está pendiente. */
  collected: { receiptNumber: string; on: string } | null;
}

/** Recargos de la cuota: primero los ya cobrados, después los pendientes. */
export function installmentChargeLines(
  inst: Pick<Installment, 'interestCharges' | 'receiptItems'>,
): InstallmentChargeLine[] {
  const collected = (inst.receiptItems ?? []).map((item) => ({
    id: item.id,
    name: item.componentName ?? 'Recargo',
    amount: Number(item.amountApplied),
    collected: {
      receiptNumber: item.receipt.receiptNumber,
      on: formatDatePY(item.receipt.issuedAt, 'local'),
    },
  }));
  const pending = (inst.interestCharges ?? []).map((charge) => ({
    id: charge.id,
    name: charge.component.name,
    amount: Number(charge.amount),
    collected: null,
  }));
  return [...collected, ...pending];
}
