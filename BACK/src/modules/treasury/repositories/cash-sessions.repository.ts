import { Injectable } from '@nestjs/common';
import {
  Prisma,
  type CashOutflowKind,
  type CashOutflowStatus,
  type CashSessionStatus,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

type Db = Prisma.TransactionClient | PrismaService;

const sessionInclude = {
  account: {
    select: {
      id: true,
      name: true,
      currency: true,
      branchId: true,
      balance: true,
    },
  },
  deposit: {
    select: {
      id: true,
      status: true,
      receivedAmount: true,
      difference: true,
      decidedAt: true,
      decisionNote: true,
    },
  },
} satisfies Prisma.CashSessionInclude;

const outflowInclude = {
  account: { select: { id: true, name: true, currency: true } },
} satisfies Prisma.CashOutflowInclude;

export interface OpenSessionData {
  accountId: string;
  openedById: string;
  openedFromPos: boolean;
  openingExpected: Prisma.Decimal;
  openingDeclared: Prisma.Decimal;
  openingNote: string | null;
  openingCount: Prisma.InputJsonValue | typeof Prisma.DbNull;
  fundAmount: Prisma.Decimal | null;
  fundAccountId: string | null;
  fundOrigin: string | null;
}

export interface CloseSessionData {
  status: CashSessionStatus;
  closedById: string;
  closingExpected: Prisma.Decimal;
  closingDeclared: Prisma.Decimal;
  difference: Prisma.Decimal;
  closingNote: string | null;
  closingCount: Prisma.InputJsonValue | typeof Prisma.DbNull;
  keptAmount: Prisma.Decimal;
  depositAccountId: string | null;
  depositAmount: Prisma.Decimal | null;
}

export interface SessionFilters {
  accountId?: string;
  status?: CashSessionStatus;
  openedById?: string;
}

@Injectable()
export class CashSessionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Bloquea la cuenta hasta el fin de la transacción: abrir, cerrar y cobrar
   * en efectivo se ordenan sobre esta fila, así el saldo leído no cambia.
   */
  async lockAccount(
    tx: Prisma.TransactionClient,
    tenantId: string,
    accountId: string,
  ) {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        type: string;
        currency: string;
        branch_id: string | null;
        is_active: boolean;
        balance: Prisma.Decimal;
        name: string;
      }>
    >`SELECT id, type::text, currency, branch_id, is_active, balance, name
      FROM financial_accounts
      WHERE id = ${accountId} AND tenant_id = ${tenantId}
      FOR UPDATE`;
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      currency: row.currency,
      branchId: row.branch_id,
      isActive: row.is_active,
      balance: new Prisma.Decimal(row.balance),
    };
  }

  findOpenByAccount(db: Db, tenantId: string, accountId: string) {
    return db.cashSession.findFirst({
      where: { tenantId, accountId, status: 'OPEN' },
      include: sessionInclude,
    });
  }

  findOpenByUser(db: Db, tenantId: string, userId: string) {
    return db.cashSession.findFirst({
      where: { tenantId, openedById: userId, status: 'OPEN' },
      include: sessionInclude,
    });
  }

  openOf(tenantId: string, userId: string) {
    return this.findOpenByUser(this.prisma, tenantId, userId);
  }

  findById(tenantId: string, id: string, db: Db = this.prisma) {
    return db.cashSession.findFirst({
      where: { id, tenantId },
      include: sessionInclude,
    });
  }

  findAll(tenantId: string, filters: SessionFilters) {
    return this.prisma.cashSession.findMany({
      where: {
        tenantId,
        ...(filters.accountId && { accountId: filters.accountId }),
        ...(filters.status && { status: filters.status }),
        ...(filters.openedById && { openedById: filters.openedById }),
      },
      include: sessionInclude,
      orderBy: { openedAt: 'desc' },
      take: 500,
    });
  }

  /** Las cuentas activas en la misma moneda que pueden dar o recibir el fondo de la caja. */
  counterparts(tenantId: string, accountId: string, currency: string) {
    return this.prisma.financialAccount.findMany({
      where: { tenantId, isActive: true, currency, id: { not: accountId } },
      select: {
        id: true,
        name: true,
        type: true,
        currency: true,
        branch: { select: { id: true, name: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  accountNames(tenantId: string, ids: string[]) {
    return this.prisma.financialAccount.findMany({
      where: { tenantId, id: { in: ids } },
      select: { id: true, name: true },
    });
  }

  findOpen(tenantId: string) {
    return this.prisma.cashSession.findMany({
      where: { tenantId, status: 'OPEN' },
      include: sessionInclude,
    });
  }

  create(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: OpenSessionData,
  ) {
    return tx.cashSession.create({
      data: { tenantId, ...data },
      include: sessionInclude,
    });
  }

  close(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    data: CloseSessionData,
  ) {
    return tx.cashSession.update({
      where: { id, tenantId },
      data: { ...data, closedAt: new Date() },
      include: sessionInclude,
    });
  }

  /** Entradas y salidas de efectivo de la caja, sin los ajustes de arqueo. */
  async totals(tenantId: string, sessionId: string, accountId: string) {
    const rows = await this.prisma.treasuryMovement.groupBy({
      by: ['direction'],
      where: {
        tenantId,
        cashSessionId: sessionId,
        accountId,
        sourceType: { not: 'CASH_COUNT' },
      },
      _sum: { amount: true },
    });
    const sum = (direction: 'IN' | 'OUT') =>
      rows.find((r) => r.direction === direction)?._sum.amount ??
      new Prisma.Decimal(0);
    return { in: sum('IN'), out: sum('OUT') };
  }

  /** Todo lo que cobró el cajero en la sesión, por medio de pago. */
  collectionsByMethod(tenantId: string, sessionId: string) {
    return this.prisma.treasuryMovement.groupBy({
      by: ['paymentMethod'],
      where: {
        tenantId,
        cashSessionId: sessionId,
        direction: 'IN',
        paymentMethod: { not: null },
      },
      _count: { _all: true },
      _sum: { amount: true },
    });
  }

  movements(tenantId: string, sessionId: string) {
    return this.prisma.treasuryMovement.findMany({
      where: { tenantId, cashSessionId: sessionId },
      include: { account: { select: { id: true, name: true, type: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 1000,
    });
  }

  createOutflow(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: {
      sessionId: string;
      accountId: string;
      kind: CashOutflowKind;
      amount: Prisma.Decimal;
      reason: string;
      status: CashOutflowStatus;
      requestedById: string;
      decidedById?: string | null;
      decidedAt?: Date | null;
    },
  ) {
    return tx.cashOutflow.create({
      data: { tenantId, ...data },
      include: outflowInclude,
    });
  }

  findOutflow(tenantId: string, id: string, db: Db = this.prisma) {
    return db.cashOutflow.findFirst({
      where: { id, tenantId },
      include: { ...outflowInclude, session: true },
    });
  }

  decideOutflow(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    data: {
      status: CashOutflowStatus;
      decidedById: string;
      decisionNote: string | null;
      movementId?: string | null;
    },
  ) {
    return tx.cashOutflow.update({
      where: { id, tenantId },
      data: { ...data, decidedAt: new Date() },
      include: outflowInclude,
    });
  }

  linkOutflowMovement(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    movementId: string,
  ) {
    return tx.cashOutflow.update({
      where: { id, tenantId },
      data: { movementId },
      include: outflowInclude,
    });
  }

  outflowsOf(tenantId: string, sessionId: string) {
    return this.prisma.cashOutflow.findMany({
      where: { tenantId, sessionId },
      include: outflowInclude,
      orderBy: { requestedAt: 'desc' },
    });
  }

  pendingOutflows(tenantId: string) {
    return this.prisma.cashOutflow.findMany({
      where: { tenantId, status: 'PENDING' },
      include: outflowInclude,
      orderBy: { requestedAt: 'asc' },
    });
  }

  countPending(
    tx: Prisma.TransactionClient,
    tenantId: string,
    sessionId: string,
  ) {
    return tx.cashOutflow.count({
      where: { tenantId, sessionId, status: 'PENDING' },
    });
  }

  cashAccounts(tenantId: string) {
    return this.prisma.financialAccount.findMany({
      where: { tenantId, type: 'CASH', isActive: true },
      select: {
        id: true,
        name: true,
        currency: true,
        branchId: true,
        balance: true,
        branch: { select: { id: true, name: true } },
      },
      orderBy: { name: 'asc' },
    });
  }
}
