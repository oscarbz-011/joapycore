import { Injectable } from '@nestjs/common';
import type { Prisma, PosSessionStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

export interface CreatePosSessionData {
  terminalId: string;
  cashierId: string;
  openingCash: number;
}

export interface ClosePosSessionData {
  closingCash: number;
  expectedCash: number;
  difference: number;
  status: 'CLOSED' | 'DISCREPANCY';
  notes?: string;
}

export interface PosSessionFilters {
  terminalId?: string;
  status?: PosSessionStatus;
  cashierId?: string;
}

@Injectable()
export class PosSessionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get include() {
    return {
      terminal: {
        select: {
          id: true,
          name: true,
          branchId: true,
          invoiceSeriesId: true,
          printFormat: true,
          thermalPaperConservation: true,
          financialAccountId: true,
          viewMode: true,
        },
      },
      cashier: { select: { id: true, firstName: true, lastName: true } },
    };
  }

  findActiveByTerminal(tenantId: string, terminalId: string) {
    return this.prisma.posSession.findFirst({
      where: { tenantId, terminalId, status: 'OPEN' },
    });
  }

  findActiveByCashier(tenantId: string, cashierId: string) {
    return this.prisma.posSession.findFirst({
      where: { tenantId, cashierId, status: 'OPEN' },
      include: this.include,
    });
  }

  findById(tenantId: string, id: string) {
    return this.prisma.posSession.findFirst({
      where: { id, tenantId },
      include: this.include,
    });
  }

  findAll(tenantId: string, filters: PosSessionFilters = {}) {
    return this.prisma.posSession.findMany({
      where: {
        tenantId,
        ...(filters.terminalId && { terminalId: filters.terminalId }),
        ...(filters.cashierId && { cashierId: filters.cashierId }),
        ...(filters.status && { status: filters.status }),
      },
      include: this.include,
      orderBy: { openedAt: 'desc' },
    });
  }

  create(
    tenantId: string,
    data: CreatePosSessionData,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    return db.posSession.create({
      data: { tenantId, ...data, status: 'OPEN', openedAt: new Date() },
      include: this.include,
    });
  }

  linkCashSession(
    tenantId: string,
    id: string,
    cashSessionId: string,
    db: Prisma.TransactionClient,
  ) {
    return db.posSession.update({
      where: { id, tenantId },
      data: { cashSessionId },
      include: this.include,
    });
  }

  close(
    tenantId: string,
    id: string,
    data: ClosePosSessionData,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    return db.posSession.update({
      where: { id, tenantId },
      data: { ...data, closedAt: new Date() },
      include: this.include,
    });
  }
}
