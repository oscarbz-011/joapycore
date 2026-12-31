import { Injectable } from '@nestjs/common';
import type {
  PettyCashAdvanceStatus,
  PettyCashExpenseStatus,
  PettyCashSettlementStatus,
  Prisma,
} from '@prisma/client';
import type { Money } from '../../../common/money/money';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PrismaClientOrTx } from '../../../prisma/types';

/** Gastos que todavía están en la caja chica: salió la plata y no se repuso. */
export const UNREIMBURSED: PettyCashExpenseStatus[] = [
  'RECORDED',
  'SUBMITTED',
  'REFUSED',
];
/** Gastos de un vale que ya cuentan como rendidos (no esperan ni fueron rechazados). */
export const COUNTED: PettyCashExpenseStatus[] = [
  'RECORDED',
  'SUBMITTED',
  'ACCEPTED',
  'REFUSED',
  'RETURNED',
];

const fundInclude = {
  account: {
    select: {
      id: true,
      name: true,
      currency: true,
      balance: true,
      branchId: true,
      isActive: true,
      branch: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.PettyCashFundInclude;

const expenseInclude = {
  category: { select: { id: true, name: true } },
  advance: { select: { id: true, recipientId: true, purpose: true } },
  settlement: { select: { id: true, number: true } },
} satisfies Prisma.PettyCashExpenseInclude;

@Injectable()
export class PettyCashRepository {
  constructor(private readonly prisma: PrismaService) {}

  // --- Cajas chicas

  async createFund(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: {
      name: string;
      branchId: string | null;
      currency: string;
      openingDate: Date;
      custodianId: string;
      fixedAmount: Money;
      expenseCap: Money | null;
    },
  ) {
    const account = await tx.financialAccount.create({
      data: {
        tenantId,
        name: data.name,
        type: 'PETTY_CASH',
        branchId: data.branchId,
        currency: data.currency,
        openingDate: data.openingDate,
      },
      select: { id: true },
    });
    return tx.pettyCashFund.create({
      data: {
        tenantId,
        accountId: account.id,
        custodianId: data.custodianId,
        fixedAmount: data.fixedAmount,
        expenseCap: data.expenseCap,
      },
      include: fundInclude,
    });
  }

  findFunds(tenantId: string, custodianId?: string) {
    return this.prisma.pettyCashFund.findMany({
      where: { tenantId, ...(custodianId && { custodianId }) },
      include: fundInclude,
      orderBy: [{ account: { name: 'asc' } }, { id: 'asc' }],
    });
  }

  findFund(tenantId: string, id: string, db: PrismaClientOrTx = this.prisma) {
    return db.pettyCashFund.findFirst({
      where: { id, tenantId },
      include: fundInclude,
    });
  }

  countActiveFunds(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string | null,
  ) {
    return tx.pettyCashFund.count({
      where: { tenantId, account: { branchId, isActive: true } },
    });
  }

  accountNameTaken(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string | null,
    name: string,
  ) {
    return tx.financialAccount.findFirst({
      where: {
        tenantId,
        branchId,
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true },
    });
  }

  updateFund(
    tenantId: string,
    id: string,
    data: { custodianId?: string; expenseCap?: Money | null },
  ) {
    return this.prisma.pettyCashFund.update({
      where: { id, tenantId },
      data,
      include: fundInclude,
    });
  }

  // --- Categorías

  findCategories(tenantId: string, db: PrismaClientOrTx = this.prisma) {
    return db.expenseCategory.findMany({
      where: { tenantId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  createCategories(tenantId: string, names: string[]) {
    return this.prisma.expenseCategory.createMany({
      data: names.map((name) => ({ tenantId, name })),
      skipDuplicates: true,
    });
  }

  findCategoryByName(
    tenantId: string,
    name: string,
    db: PrismaClientOrTx = this.prisma,
  ) {
    return db.expenseCategory.findFirst({
      where: { tenantId, name: { equals: name, mode: 'insensitive' } },
    });
  }

  findCategory(
    tenantId: string,
    id: string,
    db: PrismaClientOrTx = this.prisma,
  ) {
    return db.expenseCategory.findFirst({ where: { id, tenantId } });
  }

  createCategory(
    tenantId: string,
    name: string,
    db: PrismaClientOrTx = this.prisma,
  ) {
    return db.expenseCategory.create({ data: { tenantId, name } });
  }

  updateCategory(
    tenantId: string,
    id: string,
    data: { name?: string; isActive?: boolean },
  ) {
    return this.prisma.expenseCategory.update({
      where: { id, tenantId },
      data,
    });
  }

  // --- Gastos

  createExpense(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: Omit<Prisma.PettyCashExpenseUncheckedCreateInput, 'tenantId'>,
  ) {
    return tx.pettyCashExpense.create({
      data: { ...data, tenantId },
      include: expenseInclude,
    });
  }

  findExpense(
    tenantId: string,
    id: string,
    db: PrismaClientOrTx = this.prisma,
  ) {
    return db.pettyCashExpense.findFirst({
      where: { id, tenantId },
      include: expenseInclude,
    });
  }

  findExpenses(
    tenantId: string,
    where: {
      fundId?: string;
      status?: PettyCashExpenseStatus;
      settlementId?: string;
      advanceId?: string;
    },
    db: PrismaClientOrTx = this.prisma,
  ) {
    return db.pettyCashExpense.findMany({
      where: { tenantId, ...where },
      include: expenseInclude,
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
    });
  }

  /** Pasa de un estado a otro solo si sigue en el esperado: 0 si alguien se adelantó. */
  async claimExpense(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    from: PettyCashExpenseStatus,
    data: Prisma.PettyCashExpenseUncheckedUpdateManyInput,
  ) {
    const { count } = await tx.pettyCashExpense.updateMany({
      where: { id, tenantId, status: from },
      data,
    });
    return count;
  }

  linkExpenseMovement(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    data: { movementId?: string; returnMovementId?: string },
  ) {
    return tx.pettyCashExpense.update({
      where: { id, tenantId },
      data,
      include: expenseInclude,
    });
  }

  async expenseTotals(
    tenantId: string,
    fundId: string,
    db: PrismaClientOrTx = this.prisma,
  ) {
    const rows = await db.pettyCashExpense.groupBy({
      by: ['status'],
      where: { tenantId, fundId },
      _sum: { amount: true },
      _count: { _all: true },
    });
    return rows.map((r) => ({
      status: r.status,
      total: r._sum.amount,
      count: r._count._all,
    }));
  }

  async advanceExpensesTotal(
    tx: PrismaClientOrTx,
    tenantId: string,
    advanceId: string,
    statuses: PettyCashExpenseStatus[],
  ) {
    const row = await tx.pettyCashExpense.aggregate({
      where: { tenantId, advanceId, status: { in: statuses } },
      _sum: { amount: true },
    });
    return row._sum.amount;
  }

  countAdvanceExpenses(
    tx: PrismaClientOrTx,
    tenantId: string,
    advanceId: string,
    status: PettyCashExpenseStatus,
  ) {
    return tx.pettyCashExpense.count({
      where: { tenantId, advanceId, status },
    });
  }

  submitExpenses(
    tx: Prisma.TransactionClient,
    tenantId: string,
    fundId: string,
    settlementId: string,
  ) {
    return tx.pettyCashExpense.updateMany({
      // Los gastos de un vale entran recién cuando el vale se rindió.
      where: {
        tenantId,
        fundId,
        status: 'RECORDED',
        OR: [{ advanceId: null }, { advance: { status: { not: 'OPEN' } } }],
      },
      data: { status: 'SUBMITTED', settlementId },
    });
  }

  // --- Vales

  createAdvance(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: Omit<Prisma.PettyCashAdvanceUncheckedCreateInput, 'tenantId'>,
  ) {
    return tx.pettyCashAdvance.create({ data: { ...data, tenantId } });
  }

  findAdvance(
    tenantId: string,
    id: string,
    db: PrismaClientOrTx = this.prisma,
  ) {
    return db.pettyCashAdvance.findFirst({
      where: { id, tenantId },
      include: { fund: { include: fundInclude } },
    });
  }

  findAdvances(
    tenantId: string,
    where: {
      fundId?: string;
      status?: PettyCashAdvanceStatus;
      recipientId?: string;
    },
  ) {
    return this.prisma.pettyCashAdvance.findMany({
      where: { tenantId, ...where },
      include: {
        fund: { select: { id: true, account: { select: { name: true } } } },
      },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    });
  }

  findOverdueAdvance(
    tx: Prisma.TransactionClient,
    tenantId: string,
    recipientId: string,
    now: Date,
  ) {
    return tx.pettyCashAdvance.findFirst({
      where: { tenantId, recipientId, status: 'OPEN', dueAt: { lt: now } },
      select: { id: true },
    });
  }

  /** Lo que sigue en manos de quienes tienen vales abiertos. */
  async openAdvances(
    tenantId: string,
    fundId: string,
    db: PrismaClientOrTx = this.prisma,
  ) {
    return db.pettyCashAdvance.findMany({
      where: { tenantId, fundId, status: 'OPEN' },
      select: {
        id: true,
        amount: true,
        expenses: {
          where: { status: { in: COUNTED } },
          select: { amount: true },
        },
      },
    });
  }

  async claimAdvance(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    data: Prisma.PettyCashAdvanceUncheckedUpdateManyInput,
  ) {
    const { count } = await tx.pettyCashAdvance.updateMany({
      where: { id, tenantId, status: 'OPEN' },
      data,
    });
    return count;
  }

  linkAdvance(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    data: { movementId?: string; returnMovementId?: string },
  ) {
    return tx.pettyCashAdvance.update({ where: { id, tenantId }, data });
  }

  // --- Rendiciones

  async nextSettlementNumber(
    tx: Prisma.TransactionClient,
    tenantId: string,
    fundId: string,
  ) {
    const row = await tx.pettyCashSettlement.aggregate({
      where: { tenantId, fundId },
      _max: { number: true },
    });
    return (row._max.number ?? 0) + 1;
  }

  findOpenSettlement(
    tx: Prisma.TransactionClient,
    tenantId: string,
    fundId: string,
  ) {
    return tx.pettyCashSettlement.findFirst({
      where: { tenantId, fundId, status: 'SUBMITTED' },
      select: { id: true, number: true },
    });
  }

  createSettlement(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: {
      fundId: string;
      number: number;
      submittedById: string;
      total: Money;
    },
  ) {
    return tx.pettyCashSettlement.create({ data: { ...data, tenantId } });
  }

  updateSettlementTotal(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    total: Money,
  ) {
    return tx.pettyCashSettlement.update({
      where: { id, tenantId },
      data: { total },
    });
  }

  findSettlement(
    tenantId: string,
    id: string,
    db: PrismaClientOrTx = this.prisma,
  ) {
    return db.pettyCashSettlement.findFirst({
      where: { id, tenantId },
      include: {
        fund: { include: fundInclude },
        expenses: {
          include: expenseInclude,
          orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
  }

  findSettlements(
    tenantId: string,
    where: { fundId?: string; status?: PettyCashSettlementStatus },
  ) {
    return this.prisma.pettyCashSettlement.findMany({
      where: { tenantId, ...where },
      include: {
        fund: { select: { id: true, account: { select: { name: true } } } },
      },
      orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }],
    });
  }

  async claimSettlement(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    data: Prisma.PettyCashSettlementUncheckedUpdateManyInput,
  ) {
    const { count } = await tx.pettyCashSettlement.updateMany({
      where: { id, tenantId, status: 'SUBMITTED' },
      data,
    });
    return count;
  }

  // --- Arqueos

  createCount(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: Omit<Prisma.PettyCashCountUncheckedCreateInput, 'tenantId'>,
  ) {
    return tx.pettyCashCount.create({ data: { ...data, tenantId } });
  }

  findCounts(tenantId: string, fundId: string) {
    return this.prisma.pettyCashCount.findMany({
      where: { tenantId, fundId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 100,
    });
  }
}
