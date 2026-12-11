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
import {
  EmployeesRepository,
  type PeriodFields,
} from '../repositories/employees.repository';
import { HrSourcesRepository } from '../repositories/hr-sources.repository';
import { CreateEmployeeDto } from '../dto/create-employee.dto';
import { RehireEmployeeDto } from '../dto/employment.dto';
import { RequestAccessDto } from '../dto/request-access.dto';
import { UpdateEmployeeDto } from '../dto/update-employee.dto';
import { PrismaService } from '../../../prisma/prisma.service';
import { startOfBusinessDay } from '../../../common/utils/business-date.util';
import { toTitleCase } from '../../../common/utils/normalize.util';
import {
  SESSION_INVALIDATE_EVENT,
  type SessionInvalidateEvent,
} from '../../../common/events/session-invalidate.event';

const normalizeEmail = (email?: string | null) =>
  email?.trim().toLowerCase() || null;

// Las fechas del legajo son días calendario guardados a medianoche UTC.
const formatDay = (value: Date) => {
  const [year, month, day] = value.toISOString().slice(0, 10).split('-');
  return `${day}/${month}/${year.slice(2)}`;
};

const PERIOD_KEYS = [
  'contractType',
  'areaId',
  'positionId',
  'branchId',
  'baseSalary',
] as const;

function periodChanges(dto: Partial<PeriodFields>): Partial<PeriodFields> {
  return Object.fromEntries(
    PERIOD_KEYS.filter((key) => dto[key] !== undefined).map((key) => [
      key,
      dto[key],
    ]),
  );
}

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
    const [requests, periods] = await Promise.all([
      this.access.latestFor(tenantId, [employee.id]),
      this.employeesRepository.findPeriods(tenantId, employee.id),
    ]);
    return {
      ...employee,
      accessRequest: requests.get(employee.id) ?? null,
      periods,
    };
  }

  async create(tenantId: string, actorId: string, dto: CreateEmployeeDto) {
    const holder = await this.employeesRepository.findByDocument(
      tenantId,
      dto.documentType,
      dto.documentNumber,
    );
    if (holder) {
      const name = `${holder.firstName} ${holder.lastName}`;
      throw new ConflictException(
        holder.isActive
          ? `Ya hay un empleado con el documento ${dto.documentType} ${dto.documentNumber}: ${name}`
          : `${name} ya trabajó en la empresa con el documento ${dto.documentType} ${dto.documentNumber}. Reingresalo desde su legajo.`,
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
      await this.employeesRepository.createPeriod(
        {
          tenantId,
          employeeId: employee.id,
          hireDate: employee.hireDate,
          contractType: employee.contractType,
          areaId: employee.areaId,
          positionId: employee.positionId,
          branchId: employee.branchId,
          baseSalary: employee.baseSalary,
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

  async update(
    tenantId: string,
    actorId: string,
    id: string,
    dto: UpdateEmployeeDto,
  ) {
    const employee = await this.find(tenantId, id);
    const changes = periodChanges(dto);
    const reviewed = await this.prisma.$transaction(async (tx) => {
      await this.employeesRepository.update(
        tenantId,
        id,
        {
          ...dto,
          ...(dto.firstName ? { firstName: toTitleCase(dto.firstName) } : {}),
          ...(dto.lastName ? { lastName: toTitleCase(dto.lastName) } : {}),
          ...(dto.birthDate ? { birthDate: new Date(dto.birthDate) } : {}),
          ...(dto.personalEmail !== undefined
            ? { personalEmail: normalizeEmail(dto.personalEmail) }
            : {}),
        },
        tx,
      );
      if (Object.keys(changes).length > 0) {
        await this.employeesRepository.updateCurrentPeriod(
          tenantId,
          id,
          changes,
          tx,
        );
      }
      // Con otro puesto puede necesitar otros permisos: lo revisa un
      // administrador, y mientras tanto sigue con los que tiene.
      const job =
        'positionId' in changes || 'areaId' in changes || 'branchId' in changes;
      if (!job || !employee.isActive || employee.user?.status !== 'ACTIVE') {
        return false;
      }
      const [after] = await this.employeesRepository.findForAccess(
        tenantId,
        [id],
        tx,
      );
      return this.access.review(tx, tenantId, actorId, {
        employeeId: id,
        before: {
          position: employee.position?.name ?? null,
          area: employee.area?.name ?? null,
          branch: employee.branch?.name ?? null,
        },
        after: {
          position: after.position,
          area: after.area,
          branch: after.branch,
        },
      });
    });
    if (reviewed) this.notifyAccess(tenantId);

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

    return this.getById(tenantId, id);
  }

  /**
   * Da de baja. Con fecha futura queda programada: sigue activo, con su
   * cuenta, hasta ese día, y la aplica el proceso diario.
   */
  async terminate(
    tenantId: string,
    actorId: string,
    id: string,
    terminationDate?: string,
  ) {
    const employee = await this.find(tenantId, id);
    if (!employee.isActive || employee.terminationDate) {
      throw new UnprocessableEntityException('El empleado ya fue dado de baja');
    }
    const today = startOfBusinessDay();
    const date = terminationDate ? new Date(terminationDate) : today;
    if (date < employee.hireDate) {
      throw new UnprocessableEntityException(
        `La baja no puede ser anterior al ingreso del ${formatDay(employee.hireDate)}`,
      );
    }
    const scheduled = date > today;
    const account = employee.user?.status === 'ACTIVE' ? employee.user : null;
    // Antes de guardar: una baja programada no puede fallar recién en su fecha.
    if (account) await this.accounts.assertCanDeactivate(actorId, account.id);

    await this.prisma.$transaction(async (tx) => {
      const saved = scheduled
        ? await this.employeesRepository.scheduleTermination(
            tenantId,
            id,
            date,
            tx,
          )
        : await this.employeesRepository.terminate(tenantId, id, date, tx);
      if (!saved) {
        throw new ConflictException(
          'El legajo cambió mientras tanto. Recargá la página.',
        );
      }
      await this.employeesRepository.updateCurrentPeriod(
        tenantId,
        id,
        { terminationDate: date },
        tx,
      );
      if (account) {
        await this.access.notifyTermination(tx, tenantId, actorId, {
          employeeId: id,
          terminationDate: date,
          accountEmail: account.email,
        });
      } else if (!scheduled) {
        await this.access.cancelPending(tx, tenantId, actorId, id);
      }
      if (!scheduled && employee.userId) {
        await this.accounts.deactivate(tx, tenantId, actorId, employee.userId);
      }
    });
    if (!scheduled && employee.userId) {
      this.eventEmitter.emit(SESSION_INVALIDATE_EVENT, {
        userId: employee.userId,
      } satisfies SessionInvalidateEvent);
    }

    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: actorId,
      module: 'hr',
      action: scheduled
        ? 'employee.termination_scheduled'
        : 'employee.terminated',
      resourceId: id,
      after: { terminationDate: date },
    });
    this.notifyAccess(tenantId);

    return this.getById(tenantId, id);
  }

  async cancelTermination(tenantId: string, actorId: string, id: string) {
    const employee = await this.find(tenantId, id);
    if (!employee.isActive || !employee.terminationDate) {
      throw new UnprocessableEntityException(
        'No hay una baja programada para cancelar',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const cancelled =
        await this.employeesRepository.cancelScheduledTermination(
          tenantId,
          id,
          tx,
        );
      if (!cancelled) {
        throw new ConflictException(
          'La baja ya se aplicó o se canceló. Recargá la página.',
        );
      }
      await this.employeesRepository.updateCurrentPeriod(
        tenantId,
        id,
        { terminationDate: null },
        tx,
      );
      await this.access.cancelPending(tx, tenantId, actorId, id, 'TERMINATION');
    });
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: actorId,
      module: 'hr',
      action: 'employee.termination_cancelled',
      resourceId: id,
      before: { terminationDate: employee.terminationDate },
    });
    this.notifyAccess(tenantId);
    return this.getById(tenantId, id);
  }

  /**
   * La baja programada llegó a su fecha: la aplica el sistema. False si ya
   * no correspondía (se canceló o se aplicó antes).
   */
  async applyScheduledTermination(
    tenantId: string,
    id: string,
    today: Date = startOfBusinessDay(),
  ) {
    const employee = await this.find(tenantId, id);
    const applied = await this.prisma.$transaction(async (tx) => {
      const done = await this.employeesRepository.applyDueTermination(
        tenantId,
        id,
        today,
        tx,
      );
      if (!done) return false;
      // El aviso de baja queda para el administrador; lo demás ya no aplica.
      await this.access.cancelPending(tx, tenantId, null, id, 'ACCESS');
      await this.access.cancelPending(tx, tenantId, null, id, 'REVIEW');
      if (employee.userId) {
        await this.accounts.deactivate(tx, tenantId, null, employee.userId);
      }
      return true;
    });
    if (!applied) return false;
    if (employee.userId) {
      this.eventEmitter.emit(SESSION_INVALIDATE_EVENT, {
        userId: employee.userId,
      } satisfies SessionInvalidateEvent);
    }
    this.eventEmitter.emit('audit.log', {
      tenantId,
      module: 'hr',
      action: 'employee.terminated',
      resourceId: id,
      after: { terminationDate: employee.terminationDate, scheduled: true },
    });
    this.notifyAccess(tenantId);
    return true;
  }

  /**
   * Reingreso: una nueva alta en el mismo legajo. El período anterior queda
   * cerrado y la antigüedad vuelve a contar desde la nueva fecha de ingreso.
   */
  async rehire(
    tenantId: string,
    actorId: string,
    id: string,
    dto: RehireEmployeeDto,
  ) {
    const employee = await this.find(tenantId, id);
    if (employee.isActive) {
      throw new UnprocessableEntityException(
        employee.terminationDate
          ? 'La baja todavía no llegó a su fecha: el empleado sigue activo'
          : 'El empleado está activo: solo se reingresa a quien fue dado de baja',
      );
    }
    const hireDate = new Date(dto.hireDate);
    if (employee.terminationDate && hireDate <= employee.terminationDate) {
      throw new UnprocessableEntityException(
        `El reingreso tiene que ser después de la baja del ${formatDay(employee.terminationDate)}`,
      );
    }
    const period = {
      contractType: dto.contractType ?? employee.contractType,
      areaId: dto.areaId ?? null,
      positionId: dto.positionId ?? null,
      branchId: dto.branchId ?? null,
      baseSalary: dto.baseSalary,
    };

    const requested = await this.prisma.$transaction(async (tx) => {
      const rehired = await this.employeesRepository.rehire(
        tenantId,
        id,
        {
          ...period,
          hireDate,
          managerId: dto.managerId ?? null,
          ...(dto.paymentMethod ? { paymentMethod: dto.paymentMethod } : {}),
          ...(dto.bankName !== undefined ? { bankName: dto.bankName } : {}),
          ...(dto.bankAccount !== undefined
            ? { bankAccount: dto.bankAccount }
            : {}),
        },
        tx,
      );
      if (!rehired) {
        throw new ConflictException(
          'El legajo cambió mientras tanto. Recargá la página.',
        );
      }
      await this.employeesRepository.createPeriod(
        { tenantId, employeeId: id, hireDate, ...period },
        tx,
      );
      if (!dto.requestAccess) return false;
      await this.access.request(tx, tenantId, actorId, {
        employeeId: id,
        note: dto.accessNote,
      });
      return true;
    });
    if (requested) this.notifyAccess(tenantId);

    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: actorId,
      module: 'hr',
      action: 'employee.rehired',
      resourceId: id,
      after: { hireDate, accessRequested: requested },
    });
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
    // Una cuenta desactivada no es acceso: se puede reactivar al aprobar.
    if (employee.user?.status === 'ACTIVE') {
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
    // Una revisión la resuelve el administrador, no RRHH.
    const cancelled = await this.prisma.$transaction((tx) =>
      this.access.cancelPending(tx, tenantId, actorId, id, 'ACCESS'),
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
