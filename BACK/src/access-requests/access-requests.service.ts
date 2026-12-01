import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AuditLogEvent } from '../audit/audit-log.event';
import type {
  AccessRequests,
  AccessRequestState,
} from '../common/contracts/access-requests.contract';
import {
  EMPLOYEE_ACCOUNTS,
  type EmployeeAccounts,
  type EmployeeForAccess,
} from '../common/contracts/employee-accounts.contract';
import { EventBus } from '../common/events/event-bus';
import {
  buildUsernameBase,
  resolveUsername,
} from '../common/utils/username.util';
import { PrismaService } from '../prisma/prisma.service';
import { RolesRepository } from '../users/repositories/roles.repository';
import { UsersRepository } from '../users/repositories/users.repository';
import {
  AccountMailer,
  type IssuedTempPassword,
} from '../users/services/account-mailer';
import { AccountPolicy } from '../users/services/account-policy';
import { newTempPassword } from '../users/services/temp-password';
import { AccessRequestsRepository } from './access-requests.repository';
import type { ApproveAccessRequestDto } from './dto/access-request.dto';

type Request = NonNullable<
  Awaited<ReturnType<AccessRequestsRepository['findById']>>
>;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

@Injectable()
export class AccessRequestsService implements AccessRequests {
  constructor(
    // Solo para abrir transacciones; los accesos a datos van por repositorios.
    private readonly prisma: PrismaService,
    private readonly repository: AccessRequestsRepository,
    private readonly usersRepository: UsersRepository,
    private readonly rolesRepository: RolesRepository,
    private readonly policy: AccountPolicy,
    private readonly mailer: AccountMailer,
    private readonly eventEmitter: EventBus,
    @Inject(EMPLOYEE_ACCOUNTS) private readonly employees: EmployeeAccounts,
  ) {}

  async list(tenantId: string) {
    const requests = await this.repository.findAll(tenantId);
    const employees = await this.employees.findForAccess(
      tenantId,
      requests.map((r) => r.employeeId),
    );
    const byId = new Map(employees.map((e) => [e.id, e]));
    return requests.map((r) => this.view(r, byId.get(r.employeeId)));
  }

  async getById(tenantId: string, id: string) {
    const request = await this.repository.findById(tenantId, id);
    if (!request) throw new NotFoundException('Solicitud no encontrada');
    const [employee] = await this.employees.findForAccess(tenantId, [
      request.employeeId,
    ]);
    return this.view(request, employee);
  }

  async countPending(tenantId: string) {
    return { count: await this.repository.countPending(tenantId) };
  }

  // ── Para RRHH ──────────────────────────────────────────────────────────────

  async request(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    input: { employeeId: string; email: string; note?: string },
  ) {
    if (await this.repository.findPending(tenantId, input.employeeId, tx)) {
      throw new ConflictException(
        'Este empleado ya tiene una solicitud de acceso pendiente',
      );
    }
    const email = normalizeEmail(input.email);
    await this.assertEmailFree(tenantId, email);
    const request = await this.repository.create(
      tenantId,
      {
        employeeId: input.employeeId,
        email,
        note: input.note?.trim() || undefined,
        requestedById: actorId,
      },
      tx,
    );
    this.audit(tenantId, actorId, 'access_request.created', request.id);
    return request;
  }

  async cancelPending(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    employeeId: string,
  ) {
    const pending = await this.repository.findPending(tenantId, employeeId, tx);
    if (!pending) return false;
    const closed = await this.repository.close(
      tenantId,
      pending.id,
      { status: 'CANCELLED', resolvedById: actorId },
      tx,
    );
    if (closed === 0) return false;
    this.audit(tenantId, actorId, 'access_request.cancelled', pending.id);
    return true;
  }

  async latestFor(tenantId: string, employeeIds: string[]) {
    const requests = await this.repository.findForEmployees(
      tenantId,
      employeeIds,
    );
    return new Map(
      requests.map((r): [string, AccessRequestState] => [
        r.employeeId,
        {
          id: r.id,
          status: r.status,
          email: r.email,
          note: r.note,
          rejectionReason: r.rejectionReason,
          createdAt: r.createdAt,
          resolvedAt: r.resolvedAt,
        },
      ]),
    );
  }

  // ── Para el administrador ──────────────────────────────────────────────────

  async approve(
    tenantId: string,
    actorId: string,
    id: string,
    dto: ApproveAccessRequestDto,
  ): Promise<IssuedTempPassword & { userId: string; email: string }> {
    if (dto.roleIds.length + dto.permissions.length === 0) {
      throw new BadRequestException('Elegí al menos un rol o un permiso');
    }
    const roles = await this.policy.assertCanGrantRoles(
      tenantId,
      actorId,
      dto.roleIds,
    );
    await this.policy.assertCanGrant(actorId, dto.permissions);
    const permissions = await this.rolesRepository.findPermissionsByKeys(
      dto.permissions,
    );
    if (permissions.length !== dto.permissions.length) {
      throw new BadRequestException('One or more permission keys are invalid');
    }

    const email = normalizeEmail(dto.email);
    await this.assertEmailFree(tenantId, email);
    const temp = await newTempPassword();

    const user = await this.prisma.$transaction(async (tx) => {
      const request = await this.repository.findById(tenantId, id);
      if (!request) throw new NotFoundException('Solicitud no encontrada');
      const closed = await this.repository.close(
        tenantId,
        id,
        { status: 'APPROVED', resolvedById: actorId, email },
        tx,
      );
      if (closed === 0) {
        throw new ConflictException('Esta solicitud ya fue resuelta');
      }
      const [employee] = await this.employees.findForAccess(
        tenantId,
        [request.employeeId],
        tx,
      );
      if (!employee?.isActive) {
        throw new ConflictException('El empleado ya no está activo');
      }
      const base = buildUsernameBase(employee.firstName, employee.lastName);
      const taken = await this.usersRepository.findUsernamesStartingWith(base);
      const created = await this.usersRepository.create(
        tenantId,
        {
          email,
          username: resolveUsername(base, taken),
          firstName: employee.firstName,
          lastName: employee.lastName,
          branchId: employee.branchId ?? undefined,
          ...temp.fields,
        },
        tx,
      );
      await this.usersRepository.attachRoles(
        tenantId,
        created.id,
        dto.roleIds,
        tx,
      );
      await this.usersRepository.attachPermissions(
        tenantId,
        created.id,
        permissions.map((p) => p.id),
        tx,
      );
      const linked = await this.employees.linkUser(
        tx,
        tenantId,
        employee.id,
        created.id,
      );
      if (!linked) {
        throw new ConflictException('El empleado ya tiene acceso al sistema');
      }
      await this.repository.setUser(tenantId, id, created.id, tx);
      return created;
    });

    this.audit(tenantId, actorId, 'access_request.approved', id, {
      userId: user.id,
      roles: roles.map((r) => r.name),
      permissions: dto.permissions,
    });
    this.notify(tenantId);

    // Recién con todo guardado: un correo no se puede deshacer.
    const emailDelivery = await this.mailer.sendTempPassword(
      tenantId,
      user,
      temp.plain,
      'created',
    );
    return {
      userId: user.id,
      email,
      tempPassword: temp.plain,
      emailDelivery,
    };
  }

  async reject(tenantId: string, actorId: string, id: string, reason: string) {
    const request = await this.repository.findById(tenantId, id);
    if (!request) throw new NotFoundException('Solicitud no encontrada');
    const closed = await this.repository.close(tenantId, id, {
      status: 'REJECTED',
      resolvedById: actorId,
      rejectionReason: reason.trim(),
    });
    if (closed === 0) {
      throw new ConflictException('Esta solicitud ya fue resuelta');
    }
    this.audit(tenantId, actorId, 'access_request.rejected', id);
    this.notify(tenantId);
    return this.getById(tenantId, id);
  }

  // Solo mira los usuarios de la propia empresa: de otras no dice nada.
  private async assertEmailFree(tenantId: string, email: string) {
    if (await this.usersRepository.findByEmailInTenant(tenantId, email)) {
      throw new ConflictException('Ese correo ya es de un usuario del sistema');
    }
  }

  private view(request: Request, employee: EmployeeForAccess | undefined) {
    return {
      id: request.id,
      status: request.status,
      email: request.email,
      note: request.note,
      rejectionReason: request.rejectionReason,
      createdAt: request.createdAt,
      resolvedAt: request.resolvedAt,
      requestedBy: request.requestedBy,
      resolvedBy: request.resolvedBy,
      userId: request.userId,
      employee: employee ?? null,
    };
  }

  // Le llega a toda la empresa: solo avisa que hay que volver a consultar.
  private notify(tenantId: string) {
    this.eventEmitter.emit('access-request.changed', { tenantId });
  }

  private audit(
    tenantId: string,
    userId: string,
    action: string,
    resourceId: string,
    after?: unknown,
  ) {
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId,
      module: 'users',
      action,
      resourceId,
      ...(after !== undefined && { after }),
    } satisfies AuditLogEvent);
  }
}
