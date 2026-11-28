import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PERMISSIONS } from '../../common/constants/permissions.constant';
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

  async assertCanGrantRole(
    tenantId: string,
    actorId: string,
    roleId: string,
  ): Promise<void> {
    const role = await this.rolesRepository.findById(tenantId, roleId);
    if (!role) {
      throw new BadRequestException('El rol no existe en esta empresa');
    }
    if (role.isSystem) {
      throw new ForbiddenException('El rol Owner no se puede asignar');
    }
    await this.assertCanGrant(actorId, rolePermissionKeys(role));
  }

  async canGrantRole(
    tenantId: string,
    actorId: string,
    roleId: string,
  ): Promise<boolean> {
    const role = await this.rolesRepository.findById(tenantId, roleId);
    if (!role || role.isSystem) return false;
    const actor = await this.resolver.resolve(actorId);
    return !this.exceeds(actor, rolePermissionKeys(role));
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
  private exceeds(actor: ResolvedAccess, permissions: string[]): boolean {
    if (actor.isOwner) return false;
    const held = new Set(actor.permissions);
    return permissions.some((key) => CATALOG.has(key) && !held.has(key));
  }
}
