import { Injectable } from '@nestjs/common';
import { Prisma, type CashDepositStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

const account = { select: { id: true, name: true, currency: true } };

const depositInclude = {
  fromAccount: account,
  toAccount: { select: { ...account.select, isActive: true } },
  session: { select: { id: true, closedAt: true } },
} satisfies Prisma.CashDepositInclude;

const LIST_LIMIT = 500;

@Injectable()
export class CashDepositsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: {
      sessionId: string;
      fromAccountId: string;
      toAccountId: string;
      amount: Prisma.Decimal;
      sentById: string;
    },
  ) {
    return tx.cashDeposit.create({ data: { tenantId, ...data } });
  }

  linkOut(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    outMovementId: string,
  ) {
    return tx.cashDeposit.update({
      where: { id, tenantId },
      data: { outMovementId },
    });
  }

  findById(
    tenantId: string,
    id: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    return db.cashDeposit.findFirst({
      where: { id, tenantId },
      include: depositInclude,
    });
  }

  findAll(tenantId: string, status?: CashDepositStatus) {
    return this.prisma.cashDeposit.findMany({
      where: { tenantId, ...(status && { status }) },
      include: depositInclude,
      orderBy: [{ sentAt: 'desc' }, { id: 'asc' }],
      take: LIST_LIMIT,
    });
  }

  /** Pasa de pendiente a resuelto una sola vez: el segundo que llega no cambia nada. */
  async claim(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    data: {
      status: CashDepositStatus;
      decidedById: string;
      decisionNote: string | null;
      receivedAmount?: Prisma.Decimal | null;
      difference?: Prisma.Decimal | null;
    },
  ) {
    const { count } = await tx.cashDeposit.updateMany({
      where: { id, tenantId, status: 'PENDING' },
      data: { ...data, decidedAt: new Date() },
    });
    return count === 1;
  }

  linkResolution(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    data: { inMovementId?: string; returnMovementId?: string },
  ) {
    return tx.cashDeposit.update({
      where: { id, tenantId },
      data,
      include: depositInclude,
    });
  }

  countPending(tenantId: string) {
    return this.prisma.cashDeposit.count({
      where: { tenantId, status: 'PENDING' },
    });
  }
}
