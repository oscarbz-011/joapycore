import { Injectable } from '@nestjs/common';
import type {
  PaymentMethod,
  Prisma,
  TreasuryDirection,
  TreasurySource,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

export interface MovementData {
  accountId: string;
  direction: TreasuryDirection;
  amount: Prisma.Decimal;
  exchangeRate: Prisma.Decimal;
  baseAmount: Prisma.Decimal;
  valueDate: Date;
  sourceType: TreasurySource;
  sourceId: string;
  transferId?: string | null;
  reference?: string | null;
  description?: string | null;
  createdById?: string | null;
  paymentMethod?: PaymentMethod | null;
  /** Sin indicar, la sesión abierta en la cuenta si la hay. */
  cashSessionId?: string | null;
}

export interface MovementFilters {
  from?: Date;
  to?: Date;
}

export interface BalanceMismatch {
  tenantId: string;
  accountId: string;
  balance: string;
  ledger: string;
}

@Injectable()
export class TreasuryMovementsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(tx: Prisma.TransactionClient, tenantId: string, data: MovementData) {
    return tx.treasuryMovement.create({
      data: { tenantId, ...data },
      select: { id: true },
    });
  }

  findByAccount(tenantId: string, accountId: string, filters: MovementFilters) {
    return this.prisma.treasuryMovement.findMany({
      where: {
        tenantId,
        accountId,
        valueDate: { gte: filters.from, lte: filters.to },
      },
      orderBy: [{ valueDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  /** Cuentas cuyo saldo no es la suma de sus movimientos (todas las empresas). */
  findBalanceMismatches(limit: number) {
    return this.prisma.$queryRaw<BalanceMismatch[]>`
      SELECT a.tenant_id AS "tenantId", a.id AS "accountId",
             a.balance::text AS "balance", COALESCE(m.total, 0)::text AS "ledger"
      FROM financial_accounts a
      LEFT JOIN (
        SELECT account_id,
               SUM(CASE WHEN direction = 'IN' THEN amount ELSE -amount END) AS total
        FROM treasury_movements
        GROUP BY account_id
      ) m ON m.account_id = a.id
      WHERE a.balance <> COALESCE(m.total, 0)
      ORDER BY a.tenant_id, a.id
      LIMIT ${limit}`;
  }
}
