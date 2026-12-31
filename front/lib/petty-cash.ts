import type Decimal from 'decimal.js';
import { money } from './money';
import { rucProblem } from './ruc';
import { PETTY_CASH_PATH } from './treasury';
import type {
  CreateExpensePayload,
  PettyCashAdvanceStatus,
  PettyCashExpenseStatus,
  PettyCashFund,
  PettyCashReceiptType,
  PettyCashSettlementStatus,
} from './api/petty-cash';

export const fundPath = (id: string) => `${PETTY_CASH_PATH}/${id}`;
export const advancePath = (id: string) => `${PETTY_CASH_PATH}/advances/${id}`;
export const settlementPath = (id: string) => `${PETTY_CASH_PATH}/settlements/${id}`;

export const RECEIPT_TYPES: PettyCashReceiptType[] = ['INVOICE', 'TICKET', 'RECEIPT', 'NONE'];

export const RECEIPT_TYPE_LABELS: Record<PettyCashReceiptType, string> = {
  INVOICE: 'Factura',
  TICKET: 'Ticket',
  RECEIPT: 'Recibo',
  NONE: 'Sin comprobante',
};

export const EXPENSE_STATUS_LABELS: Record<PettyCashExpenseStatus, string> = {
  PENDING_APPROVAL: 'Espera aprobación',
  RECORDED: 'Sin rendir',
  REJECTED: 'Rechazado',
  SUBMITTED: 'En rendición',
  ACCEPTED: 'Repuesto',
  REFUSED: 'A devolver',
  RETURNED: 'Devuelto',
};

export const ADVANCE_STATUS_LABELS: Record<PettyCashAdvanceStatus, string> = {
  OPEN: 'Abierto',
  SETTLED: 'Rendido',
  CLOSED_WITH_DIFFERENCE: 'Cerrado con diferencia',
};

export const SETTLEMENT_STATUS_LABELS: Record<PettyCashSettlementStatus, string> = {
  SUBMITTED: 'Por revisar',
  REVIEWED: 'Revisada',
};

export interface ExpenseForm {
  categoryId: string;
  date: string;
  amount: number | null;
  description: string;
  supplierName: string;
  supplierRuc: string;
  receiptType: PettyCashReceiptType;
  receiptNumber: string;
  timbrado: string;
  taxed10: number | null;
  taxed5: number | null;
  exempt: number | null;
  receiptFileId: string | null;
}

export const emptyExpense = (date: string): ExpenseForm => ({
  categoryId: '',
  date,
  amount: null,
  description: '',
  supplierName: '',
  supplierRuc: '',
  receiptType: 'INVOICE',
  receiptNumber: '',
  timbrado: '',
  taxed10: null,
  taxed5: null,
  exempt: null,
  receiptFileId: null,
});

const INVOICE_NUMBER = /^\d{3}-\d{3}-\d{7}$/;
const TIMBRADO = /^\d{8}$/;

/** Las mismas reglas que valida el servidor, para avisar antes de guardar. */
export function expenseProblem(
  form: ExpenseForm,
  opts: { today: string; photoRequired: boolean },
): string | null {
  if (!form.categoryId) return 'Elegí la categoría';
  if (!form.date) return 'Indicá la fecha';
  if (form.date > opts.today) return 'La fecha del gasto no puede ser futura';
  if (!form.amount || form.amount <= 0) return 'Indicá el monto';
  if (!form.description.trim()) return 'Describí el gasto';
  const ruc = form.supplierRuc.trim();
  if (ruc && form.receiptType !== 'NONE') {
    const problem = rucProblem(ruc);
    if (problem) return problem;
  }
  if (form.receiptType === 'INVOICE') {
    if (!form.supplierName.trim() || !ruc || !form.receiptNumber.trim() || !form.timbrado.trim()) {
      return 'Una factura lleva proveedor, RUC, número y timbrado';
    }
    if (!INVOICE_NUMBER.test(form.receiptNumber.trim())) return 'El número de factura va así: 001-001-0001234';
    if (!TIMBRADO.test(form.timbrado.trim())) return 'El timbrado tiene 8 dígitos';
    const taxed = money(form.taxed10 ?? 0)
      .plus(form.taxed5 ?? 0)
      .plus(form.exempt ?? 0);
    if (!taxed.equals(money(form.amount))) return 'Gravado 10 %, gravado 5 % y exento tienen que sumar el total';
  }
  if (form.receiptType !== 'NONE' && opts.photoRequired && !form.receiptFileId) {
    return 'Adjuntá la foto del comprobante';
  }
  return null;
}

/** Si el gasto queda esperando la aprobación de otra persona. */
export function expenseNeedsApproval(
  form: Pick<ExpenseForm, 'receiptType' | 'amount'>,
  expenseCap: string | null,
  canApprove: boolean,
): boolean {
  if (canApprove) return false;
  if (form.receiptType === 'NONE') return true;
  return expenseCap !== null && money(form.amount ?? 0).gt(money(expenseCap));
}

const blank = (value: string) => value.trim() || undefined;

export function expensePayload(form: ExpenseForm, advanceId?: string): CreateExpensePayload {
  const fiscal = form.receiptType !== 'NONE';
  const invoice = form.receiptType === 'INVOICE';
  return {
    advanceId,
    categoryId: form.categoryId,
    date: form.date,
    amount: form.amount ?? 0,
    description: form.description.trim(),
    supplierName: blank(form.supplierName),
    supplierRuc: fiscal ? blank(form.supplierRuc) : undefined,
    receiptType: form.receiptType,
    receiptNumber: fiscal ? blank(form.receiptNumber) : undefined,
    timbrado: invoice ? blank(form.timbrado) : undefined,
    taxed10: invoice ? (form.taxed10 ?? 0) : undefined,
    taxed5: invoice ? (form.taxed5 ?? 0) : undefined,
    exempt: invoice ? (form.exempt ?? 0) : undefined,
    receiptFileId: fiscal ? (form.receiptFileId ?? undefined) : undefined,
  };
}

/** Dónde está el fondo fijo, renglón por renglón. */
export function fundPositionLines(fund: PettyCashFund): { label: string; value: Decimal; strong?: boolean }[] {
  const lines = [
    { label: 'Efectivo en la caja', value: money(fund.balance) },
    { label: 'Gastos sin rendir', value: money(fund.recorded) },
    { label: 'En rendición', value: money(fund.submitted) },
    { label: 'Rechazado, a devolver', value: money(fund.refused) },
    { label: 'Vales abiertos', value: money(fund.advancesOutstanding) },
  ].filter((l, i) => i === 0 || !l.value.isZero());
  return [...lines, { label: 'Fondo fijo', value: money(fund.fixedAmount), strong: true }];
}

/** Lo que falta para volver al fondo fijo: es lo que repondría la próxima rendición. */
export const toReplenish = (fund: PettyCashFund) => money(fund.fixedAmount).minus(fund.balance);

/** Lo que queda al rendir un vale: lo entregado menos comprobantes y vuelto. Negativo = falta plata. */
export function advanceDifference(advance: { amount: string; spent: string }, returned: number | null): Decimal {
  return money(returned ?? 0)
    .plus(advance.spent)
    .minus(advance.amount);
}

export function advanceSettleProblem(
  advance: { amount: string; spent: string },
  input: { returned: number | null; note: string; canApprove: boolean; pendingExpenses: number },
): string | null {
  if (input.pendingExpenses > 0) return 'Hay comprobantes del vale que esperan aprobación';
  if (input.returned === null) return 'Indicá cuánto vuelto devolvió (0 si no sobró nada)';
  const diff = advanceDifference(advance, input.returned);
  if (diff.gt(0)) return 'Lo comprobado más el vuelto supera lo entregado';
  if (!diff.isZero()) {
    if (!input.canApprove) return 'Falta plata: el vale lo cierra quien aprueba la caja chica';
    if (!input.note.trim()) return 'Explicá la diferencia';
  }
  return null;
}

export type ReviewDecision = { accept: boolean; note: string };

/** Lo que devuelve la revisión: total a reponer, a devolver y qué falta resolver. */
export function reviewSummary(
  expenses: { id: string; amount: string }[],
  decisions: Record<string, ReviewDecision | undefined>,
  fromAccountId: string,
): { accepted: Decimal; refused: Decimal; problem: string | null } {
  let accepted = money(0);
  let refused = money(0);
  let problem: string | null = null;
  for (const e of expenses) {
    const d = decisions[e.id];
    if (!d) {
      problem ??= 'Decidí cada comprobante';
      continue;
    }
    if (d.accept) accepted = accepted.plus(e.amount);
    else {
      refused = refused.plus(e.amount);
      if (!d.note.trim()) problem ??= 'Explicá por qué se rechaza cada comprobante';
    }
  }
  if (!problem && accepted.gt(0) && !fromAccountId) problem = 'Elegí de qué cuenta se repone';
  return { accepted, refused, problem };
}
