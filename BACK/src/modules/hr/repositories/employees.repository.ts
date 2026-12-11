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

const PERIOD_SELECT = {
  id: true,
  hireDate: true,
  terminationDate: true,
  contractType: true,
  branchId: true,
  baseSalary: true,
  area: { select: { id: true, name: true } },
  position: { select: { id: true, name: true } },
} satisfies Prisma.EmploymentPeriodSelect;

export type PeriodFields = Pick<
  Prisma.EmploymentPeriodUncheckedCreateInput,
  'contractType' | 'areaId' | 'positionId' | 'branchId' | 'baseSalary'
>;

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
      select: { firstName: true, lastName: true, isActive: true },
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

  /** Baja que rige ya. False si ya tenía una. */
  async terminate(
    tenantId: string,
    id: string,
    terminationDate: Date,
    client: PrismaClientOrTx = this.prisma,
  ) {
    const { count } = await client.employee.updateMany({
      where: { id, tenantId, isActive: true, terminationDate: null },
      data: { terminationDate, isActive: false },
    });
    return count === 1;
  }

  /** Baja a fecha futura: sigue activo hasta ese día. False si ya tenía una. */
  async scheduleTermination(
    tenantId: string,
    id: string,
    terminationDate: Date,
    client: PrismaClientOrTx,
  ) {
    const { count } = await client.employee.updateMany({
      where: { id, tenantId, isActive: true, terminationDate: null },
      data: { terminationDate },
    });
    return count === 1;
  }

  async cancelScheduledTermination(
    tenantId: string,
    id: string,
    client: PrismaClientOrTx,
  ) {
    const { count } = await client.employee.updateMany({
      where: { id, tenantId, isActive: true, terminationDate: { not: null } },
      data: { terminationDate: null },
    });
    return count === 1;
  }

  /** Aplica una baja programada que ya llegó a su fecha. */
  async applyDueTermination(
    tenantId: string,
    id: string,
    today: Date,
    client: PrismaClientOrTx,
  ) {
    const { count } = await client.employee.updateMany({
      where: { id, tenantId, isActive: true, terminationDate: { lte: today } },
      data: { isActive: false },
    });
    return count === 1;
  }

  /** De todas las empresas: solo para el proceso diario, como plataforma. */
  findDueTerminations(today: Date, take: number, skip: string[]) {
    return this.prisma.employee.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        terminationDate: { lte: today },
        id: { notIn: skip },
      },
      select: { id: true, tenantId: true },
      orderBy: { terminationDate: 'asc' },
      take,
    });
  }

  async update(
    tenantId: string,
    id: string,
    data: Prisma.EmployeeUncheckedUpdateInput,
    client: PrismaClientOrTx = this.prisma,
  ) {
    await client.employee.updateMany({ where: { id, tenantId }, data });
  }

  /** Vuelve a dar de alta a quien está de baja; false si ya estaba activo. */
  async rehire(
    tenantId: string,
    id: string,
    data: Prisma.EmployeeUncheckedUpdateInput,
    client: PrismaClientOrTx,
  ): Promise<boolean> {
    const { count } = await client.employee.updateMany({
      where: { id, tenantId, isActive: false, deletedAt: null },
      data: { ...data, isActive: true, terminationDate: null },
    });
    return count === 1;
  }

  createPeriod(
    data: PeriodFields & {
      tenantId: string;
      employeeId: string;
      hireDate: Date;
    },
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.employmentPeriod.create({ data, select: { id: true } });
  }

  /** El período en curso es el último que empezó. */
  async updateCurrentPeriod(
    tenantId: string,
    employeeId: string,
    data: Partial<PeriodFields> & { terminationDate?: Date | null },
    client: PrismaClientOrTx = this.prisma,
  ) {
    const current = await client.employmentPeriod.findFirst({
      where: { tenantId, employeeId },
      orderBy: [{ hireDate: 'desc' }, { createdAt: 'desc' }],
      select: { id: true },
    });
    if (!current) return;
    await client.employmentPeriod.updateMany({
      where: { id: current.id, tenantId },
      data,
    });
  }

  findPeriods(tenantId: string, employeeId: string) {
    return this.prisma.employmentPeriod.findMany({
      where: { tenantId, employeeId },
      orderBy: [{ hireDate: 'desc' }, { createdAt: 'desc' }],
      select: PERIOD_SELECT,
    });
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
        positionId: true,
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
    replacing: string | null,
  ): Promise<boolean> {
    const { count } = await client.employee.updateMany({
      where: {
        id,
        tenantId,
        userId: replacing,
        isActive: true,
        deletedAt: null,
      },
      data: { userId },
    });
    return count === 1;
  }

  findByUser(tenantId: string, userId: string) {
    return this.prisma.employee.findFirst({
      where: { tenantId, userId },
      select: { id: true },
    });
  }

  async colleagueUserIds(tenantId: string, employeeId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, tenantId },
      select: { positionId: true },
    });
    if (!employee?.positionId) return [];
    const colleagues = await this.prisma.employee.findMany({
      where: {
        tenantId,
        positionId: employee.positionId,
        id: { not: employeeId },
        isActive: true,
        deletedAt: null,
        userId: { not: null },
      },
      select: { userId: true },
    });
    return colleagues.flatMap((c) => (c.userId ? [c.userId] : []));
  }

  async linkedUserIds(tenantId: string) {
    const linked = await this.prisma.employee.findMany({
      where: { tenantId, userId: { not: null } },
      select: { userId: true },
    });
    return linked.flatMap((e) => (e.userId ? [e.userId] : []));
  }
}
