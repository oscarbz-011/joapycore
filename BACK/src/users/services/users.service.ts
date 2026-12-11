import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { UserStatus } from '@prisma/client';
import { EventBus } from '../../common/events/event-bus';
import { RolesRepository } from '../repositories/roles.repository';
import { UsersRepository } from '../repositories/users.repository';
import type { AuditLogEvent } from '../../audit/audit-log.event';
import {
  SESSION_INVALIDATE_EVENT,
  type SessionInvalidateEvent,
} from '../../common/events/session-invalidate.event';
import { AssignUserRolesDto } from '../dto/assign-user-roles.dto';
import { ChangeEmailDto } from '../dto/change-email.dto';
import { CorrectEmailDto } from '../dto/correct-email.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { CreateUserDto } from '../dto/create-user.dto';
import { UpdateUserDto } from '../dto/update-user.dto';
import {
  toSafeUserWithRoles,
  type SafeUserWithRoles,
} from '../entities/user.entity';
import { AccountMailer, type SentTempPassword } from './account-mailer';
import { AccountPolicy, rolePermissionKeys } from './account-policy';
import { BranchSourcesRepository } from '../repositories/branch-sources.repository';
import { newTempPassword } from './temp-password';

const SALT_ROUNDS = 10;

@Injectable()
export class UsersService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly rolesRepository: RolesRepository,
    private readonly eventEmitter: EventBus,
    private readonly policy: AccountPolicy,
    private readonly mailer: AccountMailer,
    private readonly branchSources: BranchSourcesRepository,
  ) {}

  async list(tenantId: string) {
    const users = await this.usersRepository.findAll(tenantId);
    return users.map(toSafeUserWithRoles);
  }

  async getById(tenantId: string, id: string): Promise<SafeUserWithRoles> {
    const user = await this.usersRepository.findById(tenantId, id);
    if (!user) throw new NotFoundException('User not found');
    return toSafeUserWithRoles(user);
  }

  async create(
    tenantId: string,
    actorId: string,
    dto: CreateUserDto,
  ): Promise<SafeUserWithRoles & SentTempPassword> {
    this.mailer.assertReady();
    const existing = await this.usersRepository.findByEmail(dto.email);
    if (existing) throw new ConflictException('Email already in use');

    const username = await this.usersRepository.generateUniqueUsername(
      dto.firstName,
      dto.lastName,
    );

    const temp = await newTempPassword();
    const user = await this.usersRepository.create(tenantId, {
      email: dto.email,
      firstName: dto.firstName,
      lastName: dto.lastName,
      username,
      ...temp.fields,
    });

    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: actorId,
      module: 'users',
      action: 'user.created',
      resourceId: user.id,
    } satisfies AuditLogEvent);

    const fullUser = await this.usersRepository.findById(tenantId, user.id);
    if (!fullUser) throw new NotFoundException('User not found');
    const emailDelivery = await this.mailer.sendTempPassword(
      tenantId,
      fullUser,
      temp.plain,
      'created',
    );
    return { ...toSafeUserWithRoles(fullUser), emailDelivery };
  }

  async update(
    tenantId: string,
    actorId: string,
    id: string,
    dto: UpdateUserDto,
  ) {
    await this.policy.assertCanManage(tenantId, actorId, id);
    try {
      const count = await this.usersRepository.update(tenantId, id, dto);
      if (count === 0) throw new NotFoundException('User not found');
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        throw new ConflictException('El username ya está en uso');
      }
      throw e;
    }
    // Solo qué se cambió: el registro no guarda datos personales.
    this.audit({
      tenantId,
      userId: actorId,
      action: 'user.updated',
      resourceId: id,
      after: { fields: Object.keys(dto) },
    });
    return this.getById(tenantId, id);
  }

  async deactivate(tenantId: string, actorId: string, id: string) {
    this.policy.assertNotSelf(
      actorId,
      id,
      'No podés desactivar tu propia cuenta',
    );
    await this.policy.assertCanManage(tenantId, actorId, id);
    await this.policy.assertNotOwner(
      id,
      'La cuenta del Owner no se puede desactivar',
    );
    const count = await this.usersRepository.update(tenantId, id, {
      status: UserStatus.INACTIVE,
      sessionsValidAfter: new Date(),
    });
    if (count === 0) throw new NotFoundException('User not found');
    this.invalidateSession({ userId: id });
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: actorId,
      module: 'users',
      action: 'user.deactivated',
      resourceId: id,
    } satisfies AuditLogEvent);
    return this.getById(tenantId, id);
  }

  async reactivate(tenantId: string, actorId: string, id: string) {
    await this.policy.assertCanManage(tenantId, actorId, id);
    const count = await this.usersRepository.update(tenantId, id, {
      status: UserStatus.ACTIVE,
    });
    if (count === 0) throw new NotFoundException('User not found');
    this.invalidateSession({ userId: id });
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: actorId,
      module: 'users',
      action: 'user.reactivated',
      resourceId: id,
    } satisfies AuditLogEvent);
    return this.getById(tenantId, id);
  }

  async resetPassword(
    tenantId: string,
    actorId: string,
    id: string,
  ): Promise<SentTempPassword> {
    this.mailer.assertReady();
    // Con una sesión ajena alcanzaría para quedarse con la cuenta: la propia
    // clave se cambia desde el perfil, que pide la actual.
    this.policy.assertNotSelf(
      actorId,
      id,
      'Cambiá tu propia contraseña desde tu perfil',
    );
    const user = await this.policy.assertCanManage(tenantId, actorId, id);

    const temp = await newTempPassword();
    await this.usersRepository.update(tenantId, id, {
      ...temp.fields,
      sessionsValidAfter: new Date(),
    });
    this.invalidateSession({ userId: id });

    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: actorId,
      module: 'users',
      action: 'user.password_reset',
      resourceId: id,
    } satisfies AuditLogEvent);

    const emailDelivery = await this.mailer.sendTempPassword(
      tenantId,
      user,
      temp.plain,
      'reset',
    );
    return { emailDelivery };
  }

  /**
   * Corrige el correo de una cuenta que nadie usó todavía y le manda la clave
   * ahí. Después del primer ingreso solo lo cambia su dueño: si no, alcanzaría
   * con cambiarlo para quedarse con la cuenta.
   */
  async correctEmail(
    tenantId: string,
    actorId: string,
    id: string,
    dto: CorrectEmailDto,
  ): Promise<SentTempPassword> {
    this.mailer.assertReady();
    this.policy.assertNotSelf(
      actorId,
      id,
      'Cambiá tu propio correo desde tu perfil',
    );
    const user = await this.policy.assertCanManage(tenantId, actorId, id);
    const inUse =
      'La cuenta ya se usó: el correo lo cambia la persona desde su perfil';
    if (user.lastLoginAt) throw new ConflictException(inUse);

    const email = dto.email.trim().toLowerCase();
    const holder = await this.usersRepository.findByEmailInTenant(
      tenantId,
      email,
    );
    if (holder && holder.id !== id) {
      throw new ConflictException('Ese correo ya es de un usuario del sistema');
    }

    const temp = await newTempPassword();
    const corrected = await this.usersRepository.correctUnusedEmail(
      tenantId,
      id,
      { email, ...temp.fields, sessionsValidAfter: new Date() },
    );
    if (corrected === 0) throw new ConflictException(inUse);
    this.invalidateSession({ userId: id });
    this.audit({
      tenantId,
      userId: actorId,
      action: 'user.email_corrected',
      resourceId: id,
    });

    const emailDelivery = await this.mailer.sendTempPassword(
      tenantId,
      { ...user, email },
      temp.plain,
      'created',
    );
    return { emailDelivery };
  }

  async assignRoles(
    tenantId: string,
    actorId: string,
    id: string,
    dto: AssignUserRolesDto,
  ) {
    this.policy.assertNotSelf(
      actorId,
      id,
      'No podés cambiar tus propios roles',
    );
    const target = await this.policy.assertCanManage(tenantId, actorId, id);
    await this.policy.assertNotOwner(
      id,
      'Los roles del Owner no se pueden cambiar',
    );

    const roles = await this.rolesRepository.findManyByIds(
      tenantId,
      dto.roleIds,
    );
    if (roles.length !== dto.roleIds.length) {
      throw new BadRequestException(
        'One or more roles do not belong to this tenant',
      );
    }

    if (roles.some((role) => role.isSystem)) {
      throw new ForbiddenException(
        'Cannot assign the Owner role to a regular user',
      );
    }

    const current = target.userRoles.map((ur) => ur.role);
    const added = roles.filter((r) => !current.some((c) => c.id === r.id));
    await this.policy.assertCanGrant(
      actorId,
      added.flatMap(rolePermissionKeys),
    );

    await this.usersRepository.setRoles(tenantId, id, dto.roleIds);
    this.invalidateSession({ userId: id });
    this.audit({
      tenantId,
      userId: actorId,
      action: 'user.roles_changed',
      resourceId: id,
      before: { roles: current.map((r) => r.name) },
      after: { roles: roles.map((r) => r.name) },
    });
    this.eventEmitter.emit('auth.permissions.changed', {
      tenantId,
      userId: id,
    });
    return this.getById(tenantId, id);
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.usersRepository.findByIdForAuth(userId);
    if (!user) throw new NotFoundException('User not found');

    const matches = await bcrypt.compare(
      dto.currentPassword,
      user.passwordHash,
    );
    if (!matches)
      throw new BadRequestException('La contraseña actual es incorrecta');

    const newHash = await bcrypt.hash(dto.newPassword, SALT_ROUNDS);
    // Cierra todas las sesiones abiertas con la contraseña anterior; el
    // front vuelve a autenticarse con la nueva para seguir en esta.
    await this.usersRepository.update(user.tenantId, userId, {
      passwordHash: newHash,
      mustChangePassword: false,
      tempPasswordExpiresAt: null,
      sessionsValidAfter: new Date(),
    });
    this.invalidateSession({ userId });
  }

  async changeEmail(tenantId: string, userId: string, dto: ChangeEmailDto) {
    const user = await this.usersRepository.findByIdForAuth(userId);
    if (!user || user.tenantId !== tenantId) {
      throw new NotFoundException('User not found');
    }

    const matches = await bcrypt.compare(
      dto.currentPassword,
      user.passwordHash,
    );
    if (!matches) {
      throw new UnauthorizedException('La contraseña actual es incorrecta');
    }

    const email = dto.email.trim().toLowerCase();
    if (email === user.email.toLowerCase()) {
      return this.getById(tenantId, userId);
    }

    const existing = await this.usersRepository.findByEmailInsensitive(email);
    if (existing && existing.id !== userId) {
      throw new ConflictException('El email ya está en uso');
    }

    let count: number;
    try {
      count = await this.usersRepository.update(tenantId, userId, { email });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('El email ya está en uso');
      }
      throw error;
    }
    if (count === 0) throw new NotFoundException('User not found');

    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId,
      module: 'users',
      action: 'user.email_changed',
      resourceId: userId,
      before: { email: user.email },
      after: { email },
    } satisfies AuditLogEvent);

    return this.getById(tenantId, userId);
  }

  private audit(event: Omit<AuditLogEvent, 'module'>) {
    this.eventEmitter.emit('audit.log', {
      module: 'users',
      ...event,
    } satisfies AuditLogEvent);
  }

  private invalidateSession(event: SessionInvalidateEvent) {
    this.eventEmitter.emit(SESSION_INVALIDATE_EVENT, event);
  }

  async setExtraPermissions(
    tenantId: string,
    actorId: string,
    id: string,
    permissionKeys: string[],
  ) {
    this.policy.assertNotSelf(
      actorId,
      id,
      'No podés cambiar tus propios permisos',
    );
    const target = await this.policy.assertCanManage(tenantId, actorId, id);
    await this.policy.assertNotOwner(
      id,
      'El Owner ya tiene todos los permisos',
    );
    const current = target.userPermissions.map((up) => up.permission.key);
    await this.policy.assertCanGrant(
      actorId,
      permissionKeys.filter((key) => !current.includes(key)),
    );

    const permissions =
      await this.rolesRepository.findPermissionsByKeys(permissionKeys);
    if (permissions.length !== permissionKeys.length) {
      throw new BadRequestException('One or more permission keys are invalid');
    }

    await this.usersRepository.setPermissions(
      tenantId,
      id,
      permissions.map((p) => p.id),
    );
    this.invalidateSession({ userId: id });
    this.audit({
      tenantId,
      userId: actorId,
      action: 'user.permissions_changed',
      resourceId: id,
      before: { permissions: current },
      after: { permissions: permissionKeys },
    });
    this.eventEmitter.emit('auth.permissions.changed', {
      tenantId,
      userId: id,
    });
    return this.getById(tenantId, id);
  }

  async setVisibleBranches(
    tenantId: string,
    actorId: string,
    id: string,
    branchIds: string[],
  ) {
    this.policy.assertNotSelf(
      actorId,
      id,
      'No podés cambiar tus propias sucursales',
    );
    const target = await this.policy.assertCanManage(tenantId, actorId, id);
    const ids = [...new Set(branchIds)];
    const found = await this.branchSources.countInTenant(tenantId, ids);
    if (found !== ids.length) {
      throw new BadRequestException('Alguna de las sucursales no existe');
    }
    const current = target.visibleBranches.map((b) => b.branchId);
    await this.policy.assertCanGrantBranches(
      actorId,
      ids.filter((branchId) => !current.includes(branchId)),
    );

    await this.usersRepository.setVisibleBranches(tenantId, id, ids);
    this.invalidateSession({ userId: id });
    this.audit({
      tenantId,
      userId: actorId,
      action: 'user.branches_changed',
      resourceId: id,
      before: { branchIds: current },
      after: { branchIds: ids },
    });
    return this.getById(tenantId, id);
  }
}
