import { Injectable } from '@nestjs/common';
import type {
  FinancialAccountType,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PrismaClientOrTx } from '../../../prisma/types';

const BRANCH = { select: { id: true, name: true } } as const;

export interface CreateAccountData {
  name: string;
  type: FinancialAccountType;
  branchId: string | null;
  currency: string;
  bankName: string | null;
  accountNumber: string | null;
  openingBalance: Prisma.Decimal;
  openingDate: Date;
}

export interface UpdateAccountData {
  name?: string;
  branchId?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  isActive?: boolean;
}

@Injectable()
export class FinancialAccountsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll(tenantId: string) {
    return this.prisma.financialAccount.findMany({
      where: { tenantId },
      include: { branch: BRANCH },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
  }

  findById(
    tenantId: string,
    id: string,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.financialAccount.findFirst({
      where: { id, tenantId },
      include: { branch: BRANCH },
    });
  }

  findManyById(tx: Prisma.TransactionClient, tenantId: string, ids: string[]) {
    return tx.financialAccount.findMany({
      where: { tenantId, id: { in: ids } },
    });
  }

  /**
   * Una cuenta de sucursal choca con las de su sucursal y las de todas;
   * una de todas las sucursales, con cualquiera.
   */
  findNameClash(
    tenantId: string,
    name: string,
    branchId: string | null,
    excludeId?: string,
  ) {
    return this.prisma.financialAccount.findFirst({
      where: {
        tenantId,
        name: { equals: name, mode: 'insensitive' },
        ...(branchId ? { OR: [{ branchId }, { branchId: null }] } : {}),
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true, branch: BRANCH },
    });
  }

  /** Las que pueden recibir un cobro o pago en la moneda base. */
  findPayable(tenantId: string, currency: string) {
    return this.prisma.financialAccount.findMany({
      where: { tenantId, currency, isActive: true },
      select: {
        id: true,
        name: true,
        type: true,
        currency: true,
        branchId: true,
      },
      orderBy: { name: 'asc' },
    });
  }

  countActiveIn(tenantId: string, currencies: string[]) {
    return this.prisma.financialAccount.count({
      where: { tenantId, isActive: true, currency: { in: currencies } },
    });
  }

  /** Arranca en cero: el saldo inicial entra como movimiento. */
  create(
    tenantId: string,
    data: CreateAccountData,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.financialAccount.create({
      data: { tenantId, ...data },
      include: { branch: BRANCH },
    });
  }

  update(tenantId: string, id: string, data: UpdateAccountData) {
    return this.prisma.financialAccount.update({
      where: { id, tenantId },
      data,
      include: { branch: BRANCH },
    });
  }

  /** Suma o resta al saldo sin leerlo antes. */
  applyToBalance(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
    delta: Prisma.Decimal,
  ) {
    return tx.financialAccount.updateMany({
      where: { id, tenantId },
      data: { balance: { increment: delta } },
    });
  }

  // ── Cuentas por defecto ────────────────────────────────────────────────────

  findDefaults(tenantId: string) {
    return this.prisma.financialAccountDefault.findMany({
      where: { tenantId },
      include: {
        branch: BRANCH,
        account: { select: { id: true, name: true, currency: true } },
      },
      orderBy: [{ paymentMethod: 'asc' }, { branchId: 'asc' }],
    });
  }

  /** La de la sucursal y, si no hay, la general. */
  async findDefaultFor(
    tenantId: string,
    paymentMethod: PaymentMethod,
    branchId: string | null,
    client: PrismaClientOrTx = this.prisma,
  ) {
    const candidates = await client.financialAccountDefault.findMany({
      where: {
        tenantId,
        paymentMethod,
        OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])],
      },
      select: { branchId: true, accountId: true },
    });
    const own = candidates.find((d) => d.branchId && d.branchId === branchId);
    return own ?? candidates.find((d) => d.branchId === null) ?? null;
  }

  countDefaultsOf(tenantId: string, accountId: string) {
    return this.prisma.financialAccountDefault.count({
      where: { tenantId, accountId },
    });
  }

  /** Reemplaza la cuenta por defecto de ese medio y sucursal. */
  setDefault(
    tenantId: string,
    paymentMethod: PaymentMethod,
    branchId: string | null,
    accountId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.financialAccountDefault.deleteMany({
        where: { tenantId, paymentMethod, branchId },
      });
      return tx.financialAccountDefault.create({
        data: { tenantId, paymentMethod, branchId, accountId },
        include: {
          branch: BRANCH,
          account: { select: { id: true, name: true, currency: true } },
        },
      });
    });
  }

  removeDefault(tenantId: string, id: string) {
    return this.prisma.financialAccountDefault.deleteMany({
      where: { id, tenantId },
    });
  }
}
