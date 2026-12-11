import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AccessRequestKind, Prisma } from '@prisma/client';
import type { AuditLogEvent } from '../audit/audit-log.event';
import type {
  AccessRequests,
  AccessRequestState,
  JobSnapshot,
  ReviewDetail,
  TerminationDetail,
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
  type TempPasswordDelivery,
} from '../users/services/account-mailer';
import { AccountPolicy } from '../users/services/account-policy';
import { newTempPassword } from '../users/services/temp-password';
import { AccessRequestsRepository } from './access-requests.repository';
import type { ApproveAccessRequestDto } from './dto/access-request.dto';

type Request = NonNullable<
  Awaited<ReturnType<AccessRequestsRepository['findById']>>
>;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const notApprovable = () =>
  new UnprocessableEntityException(
    'Un aviso de baja no se aprueba ni se rechaza: marcalo como visto',
  );

const sameJob = (a: JobSnapshot, b: JobSnapshot) =>
  a.position === b.position && a.area === b.area && a.branch === b.branch;

type PreviousAccount = NonNullable<
  Awaited<ReturnType<UsersRepository['findById']>>
>;

interface Grant {
  roleIds: string[];
  permissionIds: string[];
}

interface Resolved {
  user: {
    id: string;
    email: string;
    username: string | null;
    firstName: string;
  };
  /** Null si la cuenta conserva su clave. */
  tempPassword: string | null;
}

export interface ApprovedAccess {
  userId: string;
  email: string;
  /** Null si no se envió clave: la cuenta vinculada conserva la suya. */
  emailDelivery: TempPasswordDelivery | null;
}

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
    const view = this.view(request, employee);
    if (
      request.status !== 'PENDING' ||
      !employee ||
      request.kind === 'TERMINATION'
    ) {
      return view;
    }
    return {
      ...view,
      ...(await this.approvalContext(tenantId, employee, request)),
    };
  }

  // Lo que necesita quien aprueba para elegir la cuenta y los roles. Los
  // roles de los compañeros solo orientan: no se marca ninguno.
  private async approvalContext(
    tenantId: string,
    employee: EmployeeForAccess,
    request: Request,
  ) {
    const review = request.kind === 'REVIEW';
    const [previous, colleagueIds, linkedIds, active] = await Promise.all([
      employee.userId
        ? this.usersRepository.findById(tenantId, employee.userId)
        : null,
      this.employees.colleagueUserIds(tenantId, employee.id),
      review ? null : this.employees.linkedUserIds(tenantId),
      review ? null : this.usersRepository.findActiveSummaries(tenantId),
    ]);
    const holders = colleagueIds.length
      ? await this.usersRepository.findRolesOfActive(tenantId, colleagueIds)
      : [];
    const roles = new Map<
      string,
      { id: string; name: string; users: number }
    >();
    for (const { role } of holders) {
      if (role.isSystem) continue;
      const entry = roles.get(role.id) ?? {
        id: role.id,
        name: role.name,
        users: 0,
      };
      entry.users += 1;
      roles.set(role.id, entry);
    }
    const linked = new Set(linkedIds ?? []);
    return {
      previousAccount: previous
        ? { id: previous.id, email: previous.email, status: previous.status }
        : null,
      // En una revisión, lo que la cuenta puede hacer hoy: es el punto de partida.
      currentAccess:
        review && previous
          ? {
              roleIds: previous.userRoles.map((r) => r.roleId),
              permissions: previous.userPermissions.map(
                (p) => p.permission.key,
              ),
            }
          : null,
      colleagueRoles: [...roles.values()].sort(
        (a, b) => b.users - a.users || a.name.localeCompare(b.name, 'es'),
      ),
      linkableUsers: (active ?? []).filter((u) => !linked.has(u.id)),
    };
  }

  async countPending(tenantId: string) {
    return { count: await this.repository.countPending(tenantId) };
  }

  // ── Para RRHH ──────────────────────────────────────────────────────────────

  async request(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    input: { employeeId: string; note?: string },
  ) {
    // El aviso de una baja anterior ya no aplica si vuelve a trabajar.
    await this.cancelPending(
      tx,
      tenantId,
      actorId,
      input.employeeId,
      'TERMINATION',
    );
    if (await this.repository.findPending(tenantId, input.employeeId, tx)) {
      throw new ConflictException(
        'Este empleado ya tiene una solicitud de acceso pendiente',
      );
    }
    const request = await this.repository.create(
      tenantId,
      {
        employeeId: input.employeeId,
        note: input.note?.trim() || undefined,
        requestedById: actorId,
      },
      tx,
    );
    this.audit(tenantId, actorId, 'access_request.created', request.id);
    return request;
  }

  async review(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    input: { employeeId: string; before: JobSnapshot; after: JobSnapshot },
  ) {
    const pending = await this.repository.findPending(
      tenantId,
      input.employeeId,
      tx,
    );
    // Un pedido de acceso pendiente ya se resuelve con el puesto nuevo.
    if (pending && pending.kind !== 'REVIEW') return false;
    if (pending) {
      const { before } = pending.detail as unknown as ReviewDetail;
      if (sameJob(before, input.after)) {
        return this.cancelPending(tx, tenantId, actorId, input.employeeId);
      }
      const detail: ReviewDetail = { before, after: input.after };
      await this.repository.updateDetail(tenantId, pending.id, detail, tx);
      return true;
    }
    if (sameJob(input.before, input.after)) return false;
    const detail: ReviewDetail = { before: input.before, after: input.after };
    const created = await this.repository.create(
      tenantId,
      {
        employeeId: input.employeeId,
        requestedById: actorId,
        kind: 'REVIEW',
        detail,
      },
      tx,
    );
    this.audit(tenantId, actorId, 'access_request.review_created', created.id);
    return true;
  }

  async notifyTermination(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    input: { employeeId: string; terminationDate: Date; accountEmail: string },
  ) {
    await this.cancelPending(tx, tenantId, actorId, input.employeeId);
    const detail: TerminationDetail = {
      terminationDate: input.terminationDate.toISOString().slice(0, 10),
      accountEmail: input.accountEmail,
    };
    const created = await this.repository.create(
      tenantId,
      {
        employeeId: input.employeeId,
        requestedById: actorId,
        kind: 'TERMINATION',
        detail,
      },
      tx,
    );
    this.audit(
      tenantId,
      actorId,
      'access_request.termination_notice',
      created.id,
    );
  }

  /** El administrador da por visto un aviso de baja. */
  async acknowledge(tenantId: string, actorId: string, id: string) {
    const request = await this.repository.findById(tenantId, id);
    if (!request) throw new NotFoundException('Solicitud no encontrada');
    if (request.kind !== 'TERMINATION') {
      throw new UnprocessableEntityException(
        'Solo los avisos de baja se marcan como vistos',
      );
    }
    const closed = await this.repository.close(tenantId, id, {
      status: 'APPROVED',
      resolvedById: actorId,
    });
    if (closed === 0) {
      throw new ConflictException('Esta solicitud ya fue resuelta');
    }
    this.audit(tenantId, actorId, 'access_request.acknowledged', id);
    this.notify(tenantId);
    return this.getById(tenantId, id);
  }

  async cancelPending(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string | null,
    employeeId: string,
    kind?: AccessRequestKind,
  ) {
    const pending = await this.repository.findPending(tenantId, employeeId, tx);
    if (!pending || (kind && pending.kind !== kind)) return false;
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
          kind: r.kind,
          status: r.status,
          note: r.note,
          rejectionReason: r.rejectionReason,
          createdAt: r.createdAt,
          resolvedAt: r.resolvedAt,
        },
      ]),
    );
  }

  // ── Para el administrador ──────────────────────────────────────────────────

  /**
   * Da acceso con una cuenta nueva, la que el empleado tuvo antes de su baja
   * o una cuenta activa de la empresa que todavía no tiene legajo.
   */
  async approve(
    tenantId: string,
    actorId: string,
    id: string,
    dto: ApproveAccessRequestDto,
  ): Promise<ApprovedAccess> {
    const request = await this.repository.findById(tenantId, id);
    if (!request) throw new NotFoundException('Solicitud no encontrada');
    if (request.kind === 'TERMINATION') throw notApprovable();
    const review = request.kind === 'REVIEW';
    const choice = dto.account ?? 'NEW';
    if (!review && choice === 'NEW' && !dto.email?.trim()) {
      throw new BadRequestException('Escribí el correo de la cuenta');
    }
    if (review || choice !== 'LINK') {
      if (!review) this.mailer.assertReady();
      if (dto.roleIds.length + dto.permissions.length === 0) {
        throw new BadRequestException('Elegí al menos un rol o un permiso');
      }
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

    const [employee] = await this.employees.findForAccess(tenantId, [
      request.employeeId,
    ]);
    if (!employee?.isActive) {
      throw new ConflictException('El empleado ya no está activo');
    }
    const previous = employee.userId
      ? await this.usersRepository.findById(tenantId, employee.userId)
      : null;
    if (!review && previous?.status === 'ACTIVE') {
      throw new ConflictException('El empleado ya tiene acceso al sistema');
    }

    const grant = {
      roleIds: dto.roleIds,
      permissionIds: permissions.map((p) => p.id),
    };
    const account = review ? 'REVIEW' : choice;
    const resolved = review
      ? await this.reviewAccount(tenantId, actorId, id, employee, {
          current: previous,
          grant,
        })
      : choice === 'NEW'
        ? await this.createAccount(tenantId, actorId, id, employee, {
            email: dto.email ?? '',
            grant,
          })
        : choice === 'REACTIVATE'
          ? await this.reactivateAccount(tenantId, actorId, id, employee, {
              previous,
              email: dto.email,
              grant,
            })
          : await this.linkAccount(tenantId, actorId, id, employee, {
              userId: dto.userId ?? '',
              grant,
            });
    const { user, tempPassword } = resolved;

    this.audit(tenantId, actorId, 'access_request.approved', id, {
      userId: user.id,
      account,
      roles: roles.map((r) => r.name),
      permissions: dto.permissions,
    });
    this.notify(tenantId);

    if (!tempPassword) {
      return { userId: user.id, email: user.email, emailDelivery: null };
    }
    // Recién con todo guardado: un correo no se puede deshacer.
    const emailDelivery = await this.mailer.sendTempPassword(
      tenantId,
      user,
      tempPassword,
      choice === 'NEW' ? 'created' : 'reset',
    );
    return { userId: user.id, email: user.email, emailDelivery };
  }

  private async createAccount(
    tenantId: string,
    actorId: string,
    id: string,
    employee: EmployeeForAccess,
    input: { email: string; grant: Grant },
  ): Promise<Resolved> {
    const email = normalizeEmail(input.email);
    await this.assertEmailFree(tenantId, email);
    const temp = await newTempPassword();
    const user = await this.prisma.$transaction(async (tx) => {
      await this.closeApproved(tenantId, actorId, id, email, tx);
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
      await this.grant(tenantId, created.id, input.grant, tx);
      await this.link(tx, tenantId, employee, created.id);
      await this.repository.setUser(tenantId, id, created.id, tx);
      return created;
    });
    return { user, tempPassword: temp.plain };
  }

  // La cuenta estuvo cerrada: vuelve con clave nueva y solo con lo elegido
  // ahora, no con los roles de su puesto anterior.
  private async reactivateAccount(
    tenantId: string,
    actorId: string,
    id: string,
    employee: EmployeeForAccess,
    input: { previous: PreviousAccount | null; email?: string; grant: Grant },
  ): Promise<Resolved> {
    const { previous } = input;
    if (!previous) {
      throw new UnprocessableEntityException(
        'El empleado no tuvo una cuenta: creale una nueva o vinculale una existente',
      );
    }
    await this.policy.assertCanManage(tenantId, actorId, previous.id);
    const email = input.email ? normalizeEmail(input.email) : previous.email;
    if (email !== previous.email) await this.assertEmailFree(tenantId, email);
    const temp = await newTempPassword();
    await this.prisma.$transaction(async (tx) => {
      await this.closeApproved(tenantId, actorId, id, email, tx);
      await this.usersRepository.update(
        tenantId,
        previous.id,
        {
          status: 'ACTIVE',
          email,
          branchId: employee.branchId,
          sessionsValidAfter: new Date(),
          ...temp.fields,
        },
        tx,
      );
      await this.usersRepository.replaceAccess(
        tenantId,
        previous.id,
        input.grant,
        tx,
      );
      await this.repository.setUser(tenantId, id, previous.id, tx);
    });
    return { user: { ...previous, email }, tempPassword: temp.plain };
  }

  // Sigue con su cuenta y su clave; lo que puede hacer pasa a ser lo elegido.
  private async reviewAccount(
    tenantId: string,
    actorId: string,
    id: string,
    employee: EmployeeForAccess,
    input: { current: PreviousAccount | null; grant: Grant },
  ): Promise<Resolved> {
    const { current } = input;
    if (current?.status !== 'ACTIVE') {
      throw new ConflictException(
        'La cuenta del empleado ya no está activa: descartá la revisión',
      );
    }
    await this.policy.assertCanManage(tenantId, actorId, current.id);
    await this.prisma.$transaction(async (tx) => {
      await this.closeApproved(tenantId, actorId, id, current.email, tx);
      await this.usersRepository.update(
        tenantId,
        current.id,
        { branchId: employee.branchId },
        tx,
      );
      await this.usersRepository.replaceAccess(
        tenantId,
        current.id,
        input.grant,
        tx,
      );
      await this.repository.setUser(tenantId, id, current.id, tx);
    });
    return { user: current, tempPassword: null };
  }

  // Quien ya usa el sistema conserva su clave y lo que tenía; se le suma lo
  // elegido.
  private async linkAccount(
    tenantId: string,
    actorId: string,
    id: string,
    employee: EmployeeForAccess,
    input: { userId: string; grant: Grant },
  ): Promise<Resolved> {
    const target = await this.usersRepository.findById(tenantId, input.userId);
    if (!target) throw new NotFoundException('Usuario no encontrado');
    if (target.status !== 'ACTIVE') {
      throw new UnprocessableEntityException(
        'Esa cuenta está desactivada: elegí una activa',
      );
    }
    if (await this.employees.findByUser(tenantId, target.id)) {
      throw new ConflictException('Esa cuenta ya es de otro empleado');
    }
    await this.policy.assertCanManage(tenantId, actorId, target.id);
    await this.prisma.$transaction(async (tx) => {
      await this.closeApproved(tenantId, actorId, id, target.email, tx);
      await this.usersRepository.update(
        tenantId,
        target.id,
        { branchId: employee.branchId },
        tx,
      );
      await this.grant(tenantId, target.id, input.grant, tx);
      await this.link(tx, tenantId, employee, target.id);
      await this.repository.setUser(tenantId, id, target.id, tx);
    });
    return { user: target, tempPassword: null };
  }

  private async closeApproved(
    tenantId: string,
    actorId: string,
    id: string,
    email: string,
    tx: Prisma.TransactionClient,
  ) {
    const closed = await this.repository.close(
      tenantId,
      id,
      { status: 'APPROVED', resolvedById: actorId, email },
      tx,
    );
    if (closed === 0) {
      throw new ConflictException('Esta solicitud ya fue resuelta');
    }
  }

  private async grant(
    tenantId: string,
    userId: string,
    grant: Grant,
    tx: Prisma.TransactionClient,
  ) {
    await this.usersRepository.attachRoles(tenantId, userId, grant.roleIds, tx);
    await this.usersRepository.attachPermissions(
      tenantId,
      userId,
      grant.permissionIds,
      tx,
    );
  }

  private async link(
    tx: Prisma.TransactionClient,
    tenantId: string,
    employee: EmployeeForAccess,
    userId: string,
  ) {
    const linked = await this.employees.linkUser(
      tx,
      tenantId,
      employee.id,
      userId,
      employee.userId,
    );
    if (!linked) {
      throw new ConflictException(
        'El legajo del empleado cambió mientras tanto. Recargá la página.',
      );
    }
  }

  async reject(tenantId: string, actorId: string, id: string, reason: string) {
    const request = await this.repository.findById(tenantId, id);
    if (!request) throw new NotFoundException('Solicitud no encontrada');
    if (request.kind === 'TERMINATION') throw notApprovable();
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
      kind: request.kind,
      status: request.status,
      detail: request.detail as ReviewDetail | TerminationDetail | null,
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
    userId: string | null,
    action: string,
    resourceId: string,
    after?: unknown,
  ) {
    this.eventEmitter.emit('audit.log', {
      tenantId,
      ...(userId && { userId }),
      module: 'users',
      action,
      resourceId,
      ...(after !== undefined && { after }),
    } satisfies AuditLogEvent);
  }
}
