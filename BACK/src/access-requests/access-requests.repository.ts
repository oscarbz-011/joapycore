import { Injectable } from '@nestjs/common';
import type { AccessRequestKind, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { PrismaClientOrTx } from '../prisma/types';

const PERSON = { select: { id: true, firstName: true, lastName: true } };
const WITH_PEOPLE = { requestedBy: PERSON, resolvedBy: PERSON } as const;

@Injectable()
export class AccessRequestsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll(tenantId: string) {
    return this.prisma.accessRequest.findMany({
      where: { tenantId },
      include: WITH_PEOPLE,
      orderBy: { createdAt: 'desc' },
    });
  }

  findById(tenantId: string, id: string) {
    return this.prisma.accessRequest.findFirst({
      where: { id, tenantId },
      include: WITH_PEOPLE,
    });
  }

  countPending(tenantId: string) {
    return this.prisma.accessRequest.count({
      where: { tenantId, status: 'PENDING' },
    });
  }

  findForEmployees(tenantId: string, employeeIds: string[]) {
    return this.prisma.accessRequest.findMany({
      where: { tenantId, employeeId: { in: employeeIds } },
      orderBy: { createdAt: 'asc' },
    });
  }

  findPending(tenantId: string, employeeId: string, client: PrismaClientOrTx) {
    return client.accessRequest.findFirst({
      where: { tenantId, employeeId, status: 'PENDING' },
      select: { id: true, kind: true, detail: true },
    });
  }

  create(
    tenantId: string,
    data: {
      employeeId: string;
      note?: string;
      requestedById: string;
      kind?: AccessRequestKind;
      detail?: Prisma.InputJsonValue;
    },
    client: PrismaClientOrTx,
  ) {
    return client.accessRequest.create({
      data: { tenantId, ...data, pendingEmployeeId: data.employeeId },
      select: { id: true },
    });
  }

  /** Cierra un pedido pendiente. 0 = ya estaba resuelto. */
  async close(
    tenantId: string,
    id: string,
    data: {
      status: 'APPROVED' | 'REJECTED' | 'CANCELLED';
      /** Null cuando lo cierra el sistema. */
      resolvedById: string | null;
      email?: string;
      userId?: string;
      rejectionReason?: string;
    },
    client: PrismaClientOrTx = this.prisma,
  ) {
    const { count } = await client.accessRequest.updateMany({
      where: { id, tenantId, status: 'PENDING' },
      data: { ...data, pendingEmployeeId: null, resolvedAt: new Date() },
    });
    return count;
  }

  async updateDetail(
    tenantId: string,
    id: string,
    detail: Prisma.InputJsonValue,
    client: PrismaClientOrTx,
  ) {
    const { count } = await client.accessRequest.updateMany({
      where: { id, tenantId, status: 'PENDING' },
      data: { detail },
    });
    return count;
  }

  setUser(
    tenantId: string,
    id: string,
    userId: string,
    client: PrismaClientOrTx,
  ) {
    return client.accessRequest.updateMany({
      where: { id, tenantId },
      data: { userId },
    });
  }
}
