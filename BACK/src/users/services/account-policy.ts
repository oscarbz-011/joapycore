import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PERMISSIONS } from '../../common/constants/permissions.constant';
import { MODULE_REGISTRY } from '../../common/modules/module-registry';
import { RolesRepository } from '../repositories/roles.repository';
import { UsersRepository } from '../repositories/users.repository';
import {
  PermissionsResolver,
  type ResolvedAccess,
} from './permissions.resolver';

interface RoleWithPermissions {
  isSystem: boolean;
  rolePermissions: { permission: { key: string } }[];
}

const CATALOG = new Set<string>(PERMISSIONS);
const ROW_SCOPES = MODULE_REGISTRY.flatMap((m) => m.rowScopes ?? []);

// Ver todo incluye ver lo de las sucursales y lo propio.
function withNarrowerScopes(permissions: string[]): Set<string> {
  const held = new Set(permissions);
  for (const { all, branch, own } of ROW_SCOPES) {
    if (held.has(all)) [branch, own].forEach((p) => p && held.add(p));
    if (branch && own && held.has(branch)) held.add(own);
  }
  return held;
}

export function rolePermissionKeys(role: RoleWithPermissions): string[] {
  return role.rolePermissions.map((rp) => rp.permission.key);
}

/**
 * Quién puede administrar a quién. Un permiso como `users:update` habilita la
 * acción, pero no alcanza para llegar a más permisos de los que uno tiene:
 * nadie otorga lo que no tiene ni toca la cuenta de quien tiene más.
 */
@Injectable()
export class AccountPolicy {
  constructor(
    private readonly resolver: PermissionsResolver,
    private readonly usersRepository: UsersRepository,
    private readonly rolesRepository: RolesRepository,
  ) {}

  /** Cambiar los datos, la clave, el estado, los roles o los permisos. */
  async assertCanManage(tenantId: string, actorId: string, userId: string) {
    const target = await this.usersRepository.findById(tenantId, userId);
    if (!target) throw new NotFoundException('User not found');
    if (actorId === userId) return target;

    const [actor, access] = await Promise.all([
      this.resolver.resolve(actorId),
      this.resolver.resolve(userId),
    ]);
    if (access.isOwner && !actor.isOwner) {
      throw new ForbiddenException(
        'Solo el Owner puede modificar la cuenta del Owner',
      );
    }
    if (this.exceeds(actor, access.permissions)) {
      throw new ForbiddenException(
        'Este usuario tiene permisos que vos no tenés, así que no podés modificar su cuenta',
      );
    }
    return target;
  }

  assertNotSelf(actorId: string, userId: string, message: string): void {
    if (actorId === userId) throw new ForbiddenException(message);
  }

  async assertNotOwner(userId: string, message: string): Promise<void> {
    if ((await this.resolver.resolve(userId)).isOwner) {
      throw new ForbiddenException(message);
    }
  }

  async assertCanGrant(actorId: string, permissions: string[]): Promise<void> {
    if (permissions.length === 0) return;
    if (this.exceeds(await this.resolver.resolve(actorId), permissions)) {
      throw new ForbiddenException('No podés otorgar permisos que no tenés');
    }
  }

  /** Los roles pedidos, si existen en la empresa y quien los da puede. */
  async assertCanGrantRoles(
    tenantId: string,
    actorId: string,
    roleIds: string[],
  ) {
    const roles = await this.rolesRepository.findManyByIds(tenantId, roleIds);
    if (roles.length !== roleIds.length) {
      throw new BadRequestException(
        'One or more roles do not belong to this tenant',
      );
    }
    if (roles.some((role) => role.isSystem)) {
      throw new ForbiddenException(
        'Cannot assign the Owner role to a regular user',
      );
    }
    await this.assertCanGrant(actorId, roles.flatMap(rolePermissionKeys));
    return roles;
  }

  /** Cambiar o borrar un rol: afecta a todos los que lo tienen. */
  async assertCanEditRole(
    actorId: string,
    role: RoleWithPermissions,
  ): Promise<void> {
    if (role.isSystem) {
      throw new ForbiddenException('Cannot modify a system role');
    }
    const actor = await this.resolver.resolve(actorId);
    if (this.exceeds(actor, rolePermissionKeys(role))) {
      throw new ForbiddenException(
        'Este rol tiene permisos que vos no tenés, así que no podés modificarlo',
      );
    }
  }

  // Un permiso que ya salió del catálogo no habilita nada: no cuenta.
  /**
   * Sumar sucursales amplía lo que ve con "mi sucursal": quien tiene algún
   * alcance limitado solo da las que él mismo ve.
   */
  async assertCanGrantBranches(
    actorId: string,
    branchIds: string[],
  ): Promise<void> {
    if (branchIds.length === 0) return;
    const actor = await this.resolver.resolve(actorId);
    if (actor.isOwner) return;
    const held = new Set(actor.permissions);
    const limited = ROW_SCOPES.some(
      (rule) =>
        !held.has(rule.all) &&
        [rule.branch, rule.own].some((p) => p !== undefined && held.has(p)),
    );
    if (!limited) return;
    const visible = await this.usersRepository.findVisibleBranchIds(actorId);
    if (branchIds.some((id) => !visible.includes(id))) {
      throw new ForbiddenException(
        'No podés dar acceso a sucursales que vos no ves',
      );
    }
  }

  private exceeds(actor: ResolvedAccess, permissions: string[]): boolean {
    if (actor.isOwner) return false;
    const held = withNarrowerScopes(actor.permissions);
    return permissions.some((key) => CATALOG.has(key) && !held.has(key));
  }
}
