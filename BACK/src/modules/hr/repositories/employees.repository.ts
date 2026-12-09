import { scopeWhere, type RowScope } from '../../../common/access/row-scope';
import { Injectable } from '@nestjs/common';
import { DocumentType, Prisma } from '@prisma/client';
import type {
  EmployeeAccounts,
  EmployeeForAccess,
} from '../../../common/contracts/employee-accounts.contract';
import { PrismaService } from '../../../prisma/prisma.service';
import { PrismaClientOrTx } from '../../../prisma/types';

const WITH_RELATIONS = {
  user: {
    select: { id: true, email: true, status: true, mustChangePassword: true },
  },
  area: { select: { id: true, name: true } },
  position: { select: { id: true, name: true } },
  manager: { select: { id: true, firstName: true, lastName: true } },
  branch: { select: { id: true, name: true } },
} as const;

@Injectable()
export class EmployeesRepository implements EmployeeAccounts {
  constructor(private readonly prisma: PrismaService) {}

  async nextEmployeeNumber(tenantId: string): Promise<number> {
    const last = await this.prisma.employee.findFirst({
      where: { tenantId },
      orderBy: { employeeNumber: 'desc' },
      select: { employeeNumber: true },
    });
    return (last?.employeeNumber ?? 0) + 1;
  }

  findAll(tenantId: string, scope: RowScope) {
    return this.prisma.employee.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...scopeWhere<Prisma.EmployeeWhereInput>(scope, { branch: 'branchId' }),
      },
      include: WITH_RELATIONS,
      orderBy: { employeeNumber: 'asc' },
    });
  }

  findById(tenantId: string, id: string) {
    return this.prisma.employee.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: WITH_RELATIONS,
    });
  }

  findByDocument(
    tenantId: string,
    documentType: DocumentType,
    documentNumber: string,
  ) {
    return this.prisma.employee.findFirst({
      where: { tenantId, documentType, documentNumber },
      select: { firstName: true, lastName: true },
    });
  }

  findByUserId(userId: string) {
    return this.prisma.employee.findUnique({ where: { userId } });
  }

  create(
    data: Prisma.EmployeeUncheckedCreateInput,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.employee.create({ data, include: WITH_RELATIONS });
  }

  terminate(
    tenantId: string,
    id: string,
    terminationDate: Date,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.employee.updateMany({
      where: { id, tenantId },
      data: { terminationDate, isActive: false },
    });
  }

  async update(
    tenantId: string,
    id: string,
    data: Prisma.EmployeeUncheckedUpdateInput,
  ) {
    await this.prisma.employee.updateMany({ where: { id, tenantId }, data });
    return this.findById(tenantId, id);
  }

  async findForAccess(
    tenantId: string,
    employeeIds: string[],
    client: PrismaClientOrTx = this.prisma,
  ): Promise<EmployeeForAccess[]> {
    const employees = await client.employee.findMany({
      where: { tenantId, id: { in: employeeIds } },
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        documentType: true,
        documentNumber: true,
        personalEmail: true,
        hireDate: true,
        isActive: true,
        userId: true,
        branchId: true,
        position: { select: { name: true } },
        area: { select: { name: true } },
        branch: { select: { name: true } },
      },
    });
    return employees.map((e) => ({
      ...e,
      position: e.position?.name ?? null,
      area: e.area?.name ?? null,
      branch: e.branch?.name ?? null,
    }));
  }

  async linkUser(
    client: PrismaClientOrTx,
    tenantId: string,
    id: string,
    userId: string,
  ): Promise<boolean> {
    const { count } = await client.employee.updateMany({
      where: { id, tenantId, userId: null, isActive: true, deletedAt: null },
      data: { userId },
    });
    return count === 1;
  }
}
