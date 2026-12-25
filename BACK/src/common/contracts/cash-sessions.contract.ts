import type { Prisma } from '@prisma/client';
import type { CashCountLine } from '../money/cash-denominations';
import type { MoneyValue } from '../money/money';

/**
 * Sesiones de caja de Tesorería para el POS: abrir el POS abre la caja de su
 * terminal y cerrarlo la cierra, en la transacción del llamador.
 */
export const CASH_SESSIONS = Symbol('CASH_SESSIONS');

export interface TillCount {
  /** Obligatorio en las monedas con desglose; en las demás vale el total. */
  count?: CashCountLine[];
}

/** El fondo que entra al abrir: de otra cuenta de Tesorería o de otro origen. */
export interface TillFund {
  amount: MoneyValue;
  fromAccountId?: string;
  origin?: string;
}

export interface PosTillClosing {
  expected: MoneyValue;
  difference: MoneyValue;
}

/** Cómo viene la caja antes del arqueo de cierre. */
export interface PosTillPreview {
  opening: MoneyValue;
  cashIn: MoneyValue;
  cashOut: MoneyValue;
  expected: MoneyValue;
  outflows: {
    kind: 'WITHDRAWAL' | 'EXPENSE';
    reason: string;
    amount: MoneyValue;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
  }[];
}

export interface CashSessions {
  /**
   * Null si la empresa no tiene Tesorería. Si el cajero ya tiene abierta esa
   * caja, la reutiliza; si la tiene otro usuario o el cajero tiene otra, falla.
   */
  openForPos(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      accountId: string;
      userId: string;
      count?: TillCount['count'];
      declared?: MoneyValue;
      fund?: TillFund;
    },
  ): Promise<{ id: string } | null>;

  /** Null si la caja ya se cerró por otro camino. */
  previewForPos(
    tenantId: string,
    sessionId: string,
  ): Promise<PosTillPreview | null>;

  /** Null si la caja ya se cerró por otro camino. */
  closeForPos(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      sessionId: string;
      userId: string;
      count?: TillCount['count'];
      declared?: MoneyValue;
      note?: string | null;
      /** Lo que queda para la próxima apertura; sin dato, queda todo. */
      keep?: MoneyValue;
      depositAccountId?: string | null;
    },
  ): Promise<PosTillClosing | null>;
}
