import type { Prisma } from '@prisma/client';
import type { MoneyValue } from '../money/money';

/**
 * Sesiones de caja de Tesorería para el POS: abrir el POS abre la caja de su
 * terminal y cerrarlo la cierra, en la transacción del llamador.
 */
export const CASH_SESSIONS = Symbol('CASH_SESSIONS');

export interface PosTillClosing {
  expected: MoneyValue;
  difference: MoneyValue;
}

export interface CashSessions {
  /**
   * Null si la empresa no tiene Tesorería. Si el cajero ya tiene abierta esa
   * caja, la reutiliza; si la tiene otro usuario o el cajero tiene otra, falla.
   */
  openForPos(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: { accountId: string; userId: string; declared: MoneyValue },
  ): Promise<{ id: string } | null>;

  /** Null si la caja ya se cerró por otro camino. */
  closeForPos(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      sessionId: string;
      userId: string;
      declared: MoneyValue;
      note?: string | null;
    },
  ): Promise<PosTillClosing | null>;
}
