import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PrismaClientOrTx } from '../../../prisma/types';

const assignmentSelect = {
  userId: true,
  accountId: true,
  assignedById: true,
  assignedAt: true,
  account: {
    select: {
      id: true,
      name: true,
      currency: true,
      branch: { select: { id: true, name: true } },
    },
  },
} as const;

@Injectable()
export class CashierAssignmentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findForUser(
    tenantId: string,
    userId: string,
    db: PrismaClientOrTx = this.prisma,
  ) {
    return db.cashierAssignment.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
      select: assignmentSelect,
    });
  }

  findAll(tenantId: string) {
    return this.prisma.cashierAssignment.findMany({
      where: { tenantId },
      select: assignmentSelect,
    });
  }

  upsert(
    db: PrismaClientOrTx,
    tenantId: string,
    data: { userId: string; accountId: string; assignedById: string },
  ) {
    return db.cashierAssignment.upsert({
      where: { tenantId_userId: { tenantId, userId: data.userId } },
      create: { tenantId, ...data },
      update: {
        accountId: data.accountId,
        assignedById: data.assignedById,
        assignedAt: new Date(),
      },
      select: assignmentSelect,
    });
  }

  remove(db: PrismaClientOrTx, tenantId: string, userId: string) {
    return db.cashierAssignment.deleteMany({ where: { tenantId, userId } });
  }
}
