import type { PaymentMethod, Prisma } from '@prisma/client';
import type { MoneyValue } from '../money/money';

/** Documento que movió el dinero; con su ID identifica el movimiento. */
export type LedgerSource =
  | 'SALE_PAYMENT'
  | 'DOWN_PAYMENT'
  | 'PAYMENT_RECORD'
  | 'PAYMENT_RECEIPT'
  /** Adelanto que reduce el monto de las cuotas: no genera recibo. */
  | 'LOAN_ADVANCE'
  | 'SUPPLIER_PAYMENT'
  | 'BILLING_REFUND'
  | 'PAYROLL';

export interface LedgerEntry {
  /** IN: entra a la empresa (cobro). OUT: sale (pago, devolución). */
  direction: 'IN' | 'OUT';
  /** En la moneda base de la empresa. */
  amount: MoneyValue;
  paymentMethod: PaymentMethod;
  /** Para elegir la cuenta por defecto de la sucursal. */
  branchId?: string | null;
  /** La que eligió el usuario; sin ella se usa la cuenta por defecto. */
  accountId?: string | null;
  date: Date;
  sourceType: LedgerSource;
  sourceId: string;
  reference?: string | null;
  description?: string | null;
  userId?: string | null;
}

export interface RecordedMovement {
  accountId: string;
  movementId: string;
}

/**
 * Libro de Tesorería para los módulos que cobran o pagan. Lo implementa
 * Tesorería y escribe en la transacción del llamador: el cobro y su
 * movimiento se confirman o se revierten juntos.
 */
export const TREASURY_LEDGER = Symbol('TREASURY_LEDGER');

export interface TreasuryLedger {
  /**
   * Null si la empresa no tiene Tesorería. Si la tiene y no hay cuenta para
   * ese medio de pago, falla y el cobro no se registra.
   */
  record(
    tx: Prisma.TransactionClient,
    tenantId: string,
    entry: LedgerEntry,
  ): Promise<RecordedMovement | null>;

  /**
   * Para asignar la caja de una terminal del POS: tiene que ser de efectivo,
   * estar activa, en la moneda base y ser de esa sucursal o de ninguna.
   */
  assertTillAccount(
    tenantId: string,
    accountId: string,
    branchId: string,
  ): Promise<void>;
}
