import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuditLogEvent } from '../../audit/audit-log.event';
import { RolesRepository } from '../repositories/roles.repository';
import { AssignPermissionsDto } from '../dto/assign-permissions.dto';
import { CreateRoleDto } from '../dto/create-role.dto';
import { UpdateRoleDto } from '../dto/update-role.dto';
import { EventBus } from '../../common/events/event-bus';
import {
  SESSION_INVALIDATE_EVENT,
  type SessionInvalidateEvent,
} from '../../common/events/session-invalidate.event';
import { AccountPolicy, rolePermissionKeys } from './account-policy';

@Injectable()
export class RolesService {
  constructor(
    private readonly rolesRepository: RolesRepository,
    private readonly eventEmitter: EventBus,
    private readonly policy: AccountPolicy,
  ) {}

  // Cambiar un rol afecta a todos los usuarios que lo tienen: se descarta el
  // estado de sesión cacheado de todo el tenant.
  private invalidateTenantSessions(tenantId: string) {
    this.eventEmitter.emit(SESSION_INVALIDATE_EVENT, {
      tenantId,
    } satisfies SessionInvalidateEvent);
    this.eventEmitter.emit('auth.permissions.changed', { tenantId });
  }

  private audit(event: Omit<AuditLogEvent, 'module'>) {
    this.eventEmitter.emit('audit.log', {
      module: 'users',
      ...event,
    } satisfies AuditLogEvent);
  }

  list(tenantId: string) {
    return this.rolesRepository.findAllForTenant(tenantId);
  }

  async getById(tenantId: string, id: string) {
    const role = await this.rolesRepository.findById(tenantId, id);
    if (!role) {
      throw new NotFoundException('Role not found');
    }
    return role;
  }

  async create(tenantId: string, actorId: string, dto: CreateRoleDto) {
    const existing = await this.rolesRepository.findByTenantAndName(
      tenantId,
      dto.name,
    );
    if (existing) {
      throw new ConflictException('A role with this name already exists');
    }
    const role = await this.rolesRepository.create(tenantId, dto.name);
    this.audit({
      tenantId,
      userId: actorId,
      action: 'role.created',
      resourceId: role.id,
      after: { name: role.name },
    });
    return role;
  }

  async update(
    tenantId: string,
    actorId: string,
    id: string,
    dto: UpdateRoleDto,
  ) {
    const role = await this.getById(tenantId, id);
    await this.policy.assertCanEditRole(actorId, role);
    const count = await this.rolesRepository.update(tenantId, id, dto);
    if (count === 0) {
      throw new NotFoundException('Role not found');
    }
    this.audit({
      tenantId,
      userId: actorId,
      action: 'role.renamed',
      resourceId: id,
      before: { name: role.name },
      after: { name: dto.name ?? role.name },
    });
    return this.getById(tenantId, id);
  }

  async delete(tenantId: string, actorId: string, id: string) {
    const role = await this.getById(tenantId, id);
    await this.policy.assertCanEditRole(actorId, role);
    await this.rolesRepository.delete(tenantId, id);
    this.audit({
      tenantId,
      userId: actorId,
      action: 'role.deleted',
      resourceId: id,
      before: { name: role.name, permissions: rolePermissionKeys(role) },
    });
    this.invalidateTenantSessions(tenantId);
  }

  listAllPermissions() {
    return this.rolesRepository.findAllPermissions();
  }

  async assignPermissions(
    tenantId: string,
    actorId: string,
    id: string,
    dto: AssignPermissionsDto,
  ) {
    const role = await this.getById(tenantId, id);
    await this.policy.assertCanEditRole(actorId, role);
    const current = rolePermissionKeys(role);
    await this.policy.assertCanGrant(
      actorId,
      dto.permissions.filter((key) => !current.includes(key)),
    );

    const permissions = await this.rolesRepository.findPermissionsByKeys(
      dto.permissions,
    );
    if (permissions.length !== dto.permissions.length) {
      throw new BadRequestException('One or more permission keys are invalid');
    }

    await this.rolesRepository.replacePermissions(
      tenantId,
      id,
      permissions.map((p) => p.id),
    );
    this.audit({
      tenantId,
      userId: actorId,
      action: 'role.permissions_changed',
      resourceId: id,
      before: { permissions: current },
      after: { permissions: dto.permissions },
    });
    this.invalidateTenantSessions(tenantId);
    return this.getById(tenantId, id);
  }
}
