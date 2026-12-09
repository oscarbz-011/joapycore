import { scopeAllows, type RowScope } from '../../../common/access/row-scope';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EventBus } from '../../../common/events/event-bus';
import {
  ACCESS_REQUESTS,
  type AccessRequests,
} from '../../../common/contracts/access-requests.contract';
import {
  USER_ACCOUNTS,
  type UserAccounts,
} from '../../../common/contracts/user-accounts.contract';
import { EmployeesRepository } from '../repositories/employees.repository';
import { HrSourcesRepository } from '../repositories/hr-sources.repository';
import { CreateEmployeeDto } from '../dto/create-employee.dto';
import { RequestAccessDto } from '../dto/request-access.dto';
import { UpdateEmployeeDto } from '../dto/update-employee.dto';
import { PrismaService } from '../../../prisma/prisma.service';
import { toTitleCase } from '../../../common/utils/normalize.util';
import {
  SESSION_INVALIDATE_EVENT,
  type SessionInvalidateEvent,
} from '../../../common/events/session-invalidate.event';

const normalizeEmail = (email?: string | null) =>
  email?.trim().toLowerCase() || null;

@Injectable()
export class EmployeesService {
  constructor(
    private readonly employeesRepository: EmployeesRepository,
    // Solo para abrir transacciones; los accesos a datos van por repositorios.
    private readonly prisma: PrismaService,
    private readonly eventEmitter: EventBus,
    @Inject(USER_ACCOUNTS) private readonly accounts: UserAccounts,
    @Inject(ACCESS_REQUESTS) private readonly access: AccessRequests,
    private readonly sources: HrSourcesRepository,
  ) {}

  async list(tenantId: string, scope: RowScope) {
    const employees = await this.employeesRepository.findAll(tenantId, scope);
    const requests = await this.access.latestFor(
      tenantId,
      employees.map((e) => e.id),
    );
    return employees.map((e) => ({
      ...e,
      accessRequest: requests.get(e.id) ?? null,
    }));
  }

  async getById(tenantId: string, id: string) {
    return this.withAccessRequest(tenantId, await this.find(tenantId, id));
  }

  async getByIdInScope(tenantId: string, id: string, scope: RowScope) {
    const employee = await this.findInScope(tenantId, id, scope);
    return this.withAccessRequest(tenantId, employee);
  }

  private async withAccessRequest<E extends { id: string }>(
    tenantId: string,
    employee: E,
  ) {
    const requests = await this.access.latestFor(tenantId, [employee.id]);
    return { ...employee, accessRequest: requests.get(employee.id) ?? null };
  }

  async create(tenantId: string, actorId: string, dto: CreateEmployeeDto) {
    const holder = await this.employeesRepository.findByDocument(
      tenantId,
      dto.documentType,
      dto.documentNumber,
    );
    if (holder) {
      throw new ConflictException(
        `Ya hay un empleado con el documento ${dto.documentType} ${dto.documentNumber}: ${holder.firstName} ${holder.lastName}`,
      );
    }

    const employeeNumber =
      await this.employeesRepository.nextEmployeeNumber(tenantId);
    const employeeCode = await this.generateEmployeeCode(
      tenantId,
      dto.branchId,
      employeeNumber,
    );

    const firstName = toTitleCase(dto.firstName);
    const lastName = toTitleCase(dto.lastName);

    const created = await this.prisma.$transaction(async (tx) => {
      const employee = await this.employeesRepository.create(
        {
          tenantId,
          employeeNumber,
          employeeCode,
          firstName,
          lastName,
          documentType: dto.documentType,
          documentNumber: dto.documentNumber,
          ci: dto.ci,
          ipsNumber: dto.ipsNumber,
          ruc: dto.ruc,
          birthDate: new Date(dto.birthDate),
          gender: dto.gender,
          nationality: dto.nationality,
          maritalStatus: dto.maritalStatus,
          phone: dto.phone,
          mobilePhone: dto.mobilePhone,
          personalEmail: normalizeEmail(dto.personalEmail),
          address: dto.address,
          city: dto.city,
          emergencyContactName: dto.emergencyContactName,
          emergencyContactPhone: dto.emergencyContactPhone,
          emergencyContactRelation: dto.emergencyContactRelation,
          hireDate: new Date(dto.hireDate),
          contractType: dto.contractType,
          areaId: dto.areaId,
          positionId: dto.positionId,
          managerId: dto.managerId,
          branchId: dto.branchId,
          baseSalary: dto.baseSalary,
          paymentMethod: dto.paymentMethod,
          bankName: dto.bankName,
          bankAccount: dto.bankAccount,
        },
        tx,
      );

      this.eventEmitter.emit('audit.log', {
        tenantId,
        userId: actorId,
        module: 'hr',
        action: 'employee.created',
        resourceId: employee.id,
        after: { employeeNumber, accessRequested: Boolean(dto.requestAccess) },
      });

      const request = dto.requestAccess
        ? await this.access.request(tx, tenantId, actorId, {
            employeeId: employee.id,
            note: dto.accessNote,
          })
        : null;
      return { employee, accessRequestId: request?.id ?? null };
    });

    if (created.accessRequestId) this.notifyAccess(tenantId);
    return created;
  }

  async update(tenantId: string, id: string, dto: UpdateEmployeeDto) {
    const employee = await this.find(tenantId, id);
    const updated = await this.employeesRepository.update(tenantId, id, {
      ...dto,
      ...(dto.firstName ? { firstName: toTitleCase(dto.firstName) } : {}),
      ...(dto.lastName ? { lastName: toTitleCase(dto.lastName) } : {}),
      ...(dto.birthDate ? { birthDate: new Date(dto.birthDate) } : {}),
      ...(dto.personalEmail !== undefined
        ? { personalEmail: normalizeEmail(dto.personalEmail) }
        : {}),
    });

    // Las ventas resuelven la sucursal desde User.branchId, no desde
    // Employee.branchId — hay que mantenerlos en sincronía si el empleado
    // tiene una cuenta de usuario vinculada.
    if (dto.branchId !== undefined && employee.userId) {
      await this.accounts.setBranch(
        tenantId,
        employee.userId,
        dto.branchId || null,
      );
    }

    return updated;
  }

  async terminate(
    tenantId: string,
    actorId: string,
    id: string,
    terminationDate?: string,
  ) {
    const employee = await this.find(tenantId, id);

    if (employee.terminationDate) {
      throw new UnprocessableEntityException('El empleado ya fue dado de baja');
    }

    const date = terminationDate ? new Date(terminationDate) : new Date();

    await this.prisma.$transaction(async (tx) => {
      await this.employeesRepository.terminate(tenantId, id, date, tx);
      await this.access.cancelPending(tx, tenantId, actorId, id);

      if (employee.userId) {
        await this.accounts.deactivate(tx, tenantId, actorId, employee.userId);
      }
    });
    if (employee.userId) {
      this.eventEmitter.emit(SESSION_INVALIDATE_EVENT, {
        userId: employee.userId,
      } satisfies SessionInvalidateEvent);
    }

    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: actorId,
      module: 'hr',
      action: 'employee.terminated',
      resourceId: id,
      after: { terminationDate: date },
    });
    this.notifyAccess(tenantId);

    return this.getById(tenantId, id);
  }

  async requestAccess(
    tenantId: string,
    actorId: string,
    id: string,
    dto: RequestAccessDto,
  ) {
    const employee = await this.find(tenantId, id);
    if (!employee.isActive) {
      throw new UnprocessableEntityException('El empleado ya fue dado de baja');
    }
    if (employee.userId) {
      throw new ConflictException('El empleado ya tiene acceso al sistema');
    }
    await this.prisma.$transaction((tx) =>
      this.access.request(tx, tenantId, actorId, {
        employeeId: id,
        note: dto.note,
      }),
    );
    this.notifyAccess(tenantId);
    return this.getById(tenantId, id);
  }

  async cancelAccessRequest(tenantId: string, actorId: string, id: string) {
    await this.find(tenantId, id);
    const cancelled = await this.prisma.$transaction((tx) =>
      this.access.cancelPending(tx, tenantId, actorId, id),
    );
    if (!cancelled) {
      throw new ConflictException('No hay una solicitud pendiente');
    }
    this.notifyAccess(tenantId);
    return this.getById(tenantId, id);
  }

  private async find(tenantId: string, id: string) {
    const employee = await this.employeesRepository.findById(tenantId, id);
    if (!employee) throw new NotFoundException('Employee not found');
    return employee;
  }

  /** Lo que no ve, tampoco lo toca: fuera de su alcance no existe. */
  async findInScope(tenantId: string, id: string, scope: RowScope) {
    const employee = await this.find(tenantId, id);
    if (!scopeAllows(scope, { branchId: employee.branchId })) {
      throw new NotFoundException('Employee not found');
    }
    return employee;
  }

  /**
   * La sucursal que se le asigna a un legajo tiene que ser una que el usuario
   * ve; quien ve una sola no necesita elegirla.
   */
  branchFor(scope: RowScope, branchId: string | undefined) {
    if (scope.kind !== 'branch') return branchId;
    const chosen =
      branchId ??
      (scope.branchIds.length === 1 ? scope.branchIds[0] : undefined);
    if (!chosen) {
      throw new UnprocessableEntityException('Elegí la sucursal del empleado');
    }
    if (!scope.branchIds.includes(chosen)) {
      throw new ForbiddenException('No podés asignar una sucursal que no ves');
    }
    return chosen;
  }

  private notifyAccess(tenantId: string) {
    this.eventEmitter.emit('access-request.changed', { tenantId });
  }

  private async generateEmployeeCode(
    tenantId: string,
    branchId: string | undefined | null,
    employeeNumber: number,
  ): Promise<string> {
    let branchNum = '00';
    if (branchId) {
      const branchIds = await this.sources.findBranchIdsInOrder(tenantId);
      const idx = branchIds.indexOf(branchId);
      if (idx >= 0) branchNum = String(idx + 1).padStart(2, '0');
    }
    return `EMP-${branchNum}-${String(employeeNumber).padStart(6, '0')}`;
  }
}
