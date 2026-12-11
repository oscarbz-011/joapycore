/**
 * Integración contra PostgreSQL real: nadie llega a más permisos de los que
 * tiene administrando usuarios, roles o empleados.
 *
 * Correr con: pnpm test:int
 */
import 'dotenv/config';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'node:crypto';
import { EventBus } from '../src/common/events/event-bus';
import { PrismaService } from '../src/prisma/prisma.service';
import { RolesRepository } from '../src/users/repositories/roles.repository';
import { BranchSourcesRepository } from '../src/users/repositories/branch-sources.repository';
import { UsersRepository } from '../src/users/repositories/users.repository';
import { AccountPolicy } from '../src/users/services/account-policy';
import { PermissionsResolver } from '../src/users/services/permissions.resolver';
import { RolesService } from '../src/users/services/roles.service';
import { UsersService } from '../src/users/services/users.service';

describe('AccountPolicy (PostgreSQL)', () => {
  const prisma = new PrismaService(new ConfigService(process.env));
  const [tenantId, otherTenantId] = [randomUUID(), randomUUID()];
  let users: UsersService;
  let roles: RolesService;
  let ids: Record<
    'owner' | 'admin' | 'seller' | 'manager' | 'outsider',
    string
  >;
  let roleIds: Record<
    'owner' | 'admin' | 'seller' | 'manager' | 'foreign',
    string
  >;

  const createRole = async (
    name: string,
    keys: string[],
    tenant = tenantId,
    isSystem = false,
  ) => {
    const permissions = await Promise.all(
      keys.map((key) =>
        prisma.permission.upsert({
          where: { key },
          create: { key },
          update: {},
        }),
      ),
    );
    const role = await prisma.role.create({
      data: { tenantId: tenant, name, isSystem },
    });
    await prisma.rolePermission.createMany({
      data: permissions.map((p) => ({
        tenantId: tenant,
        roleId: role.id,
        permissionId: p.id,
      })),
    });
    return role.id;
  };

  const createUser = async (roleId: string, tenant = tenantId) => {
    const user = await prisma.user.create({
      data: {
        tenantId: tenant,
        email: `${randomUUID()}@company.test`,
        passwordHash: 'unchanged',
        firstName: 'Prueba',
        lastName: 'Política',
      },
    });
    await prisma.userRole.create({
      data: { tenantId: tenant, userId: user.id, roleId },
    });
    return user.id;
  };

  const rolesOf = async (userId: string) =>
    (await prisma.userRole.findMany({ where: { userId } })).map(
      (ur) => ur.roleId,
    );

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.createMany({
      data: [
        { id: tenantId, name: `TEST policy ${tenantId}` },
        { id: otherTenantId, name: `TEST policy other ${otherTenantId}` },
      ],
    });
    const usersRepository = new UsersRepository(prisma);
    const rolesRepository = new RolesRepository(prisma);
    const policy = new AccountPolicy(
      new PermissionsResolver(usersRepository),
      usersRepository,
      rolesRepository,
    );
    const events = new EventBus(new EventEmitter2());
    users = new UsersService(
      usersRepository,
      rolesRepository,
      events,
      policy,
      {
        assertReady: () => undefined,
        sendTempPassword: () => Promise.resolve('SENT'),
      } as never,
      new BranchSourcesRepository(prisma),
    );
    roles = new RolesService(rolesRepository, events, policy);
  });

  beforeEach(async () => {
    roleIds = {
      owner: await createRole(`Owner ${randomUUID()}`, [], tenantId, true),
      admin: await createRole(`Admin ${randomUUID()}`, [
        'users:read',
        'users:update',
        'users:deactivate',
        'roles:manage',
        'sales:read',
      ]),
      seller: await createRole(`Vendedor ${randomUUID()}`, ['sales:read']),
      manager: await createRole(`Gerente ${randomUUID()}`, [
        'sales:read',
        'reports:read',
      ]),
      foreign: await createRole(`Ajeno ${randomUUID()}`, [], otherTenantId),
    };
    ids = {
      owner: await createUser(roleIds.owner),
      admin: await createUser(roleIds.admin),
      seller: await createUser(roleIds.seller),
      manager: await createUser(roleIds.manager),
      outsider: await createUser(roleIds.foreign, otherTenantId),
    };
  });

  afterAll(async () => {
    const where = { tenantId: { in: [tenantId, otherTenantId] } };
    await prisma.userPermission.deleteMany({ where });
    await prisma.userRole.deleteMany({ where });
    await prisma.rolePermission.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantId, otherTenantId] } },
    });
    await prisma.onModuleDestroy();
  });

  it('does not let an administrator take over the Owner account', async () => {
    await expect(
      users.resetPassword(tenantId, ids.admin, ids.owner),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      users.deactivate(tenantId, ids.admin, ids.owner),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const owner = await prisma.user.findUniqueOrThrow({
      where: { id: ids.owner },
    });
    expect(owner).toMatchObject({
      passwordHash: 'unchanged',
      status: 'ACTIVE',
    });
  });

  it('does not let anyone strip the Owner of their role', async () => {
    await expect(
      users.assignRoles(tenantId, ids.owner, ids.owner, { roleIds: [] }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(await rolesOf(ids.owner)).toEqual([roleIds.owner]);
  });

  it('does not let an administrator give themselves more', async () => {
    await expect(
      users.assignRoles(tenantId, ids.admin, ids.admin, {
        roleIds: [roleIds.admin, roleIds.manager],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      users.setExtraPermissions(tenantId, ids.admin, ids.admin, [
        'reports:read',
      ]),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      roles.assignPermissions(tenantId, ids.admin, roleIds.admin, {
        permissions: ['users:update', 'reports:read'],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(await rolesOf(ids.admin)).toEqual([roleIds.admin]);
  });

  it('does not let an administrator reach it through someone else', async () => {
    await expect(
      users.assignRoles(tenantId, ids.admin, ids.seller, {
        roleIds: [roleIds.manager],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      users.resetPassword(tenantId, ids.admin, ids.manager),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(await rolesOf(ids.seller)).toEqual([roleIds.seller]);
  });

  it('still lets an administrator manage accounts within their permissions', async () => {
    await users.resetPassword(tenantId, ids.admin, ids.seller);
    await users.assignRoles(tenantId, ids.admin, ids.seller, {
      roleIds: [roleIds.admin],
    });

    const seller = await prisma.user.findUniqueOrThrow({
      where: { id: ids.seller },
    });
    expect(seller.mustChangePassword).toBe(true);
    expect(await rolesOf(ids.seller)).toEqual([roleIds.admin]);
  });

  it('keeps the previous roles when the new set cannot be saved', async () => {
    const repository = new UsersRepository(prisma);

    await expect(
      repository.setRoles(tenantId, ids.seller, [
        roleIds.manager,
        randomUUID(),
      ]),
    ).rejects.toThrow();

    expect(await rolesOf(ids.seller)).toEqual([roleIds.seller]);
  });

  it('does not see accounts or roles of another company', async () => {
    await expect(
      users.resetPassword(tenantId, ids.owner, ids.outsider),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      users.assignRoles(tenantId, ids.owner, ids.seller, {
        roleIds: [roleIds.foreign],
      }),
    ).rejects.toThrow('One or more roles do not belong to this tenant');
    await expect(
      roles.delete(tenantId, ids.owner, roleIds.foreign),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lets the Owner do it all', async () => {
    await users.resetPassword(tenantId, ids.owner, ids.manager);
    await users.assignRoles(tenantId, ids.owner, ids.seller, {
      roleIds: [roleIds.manager],
    });
    await roles.assignPermissions(tenantId, ids.owner, roleIds.seller, {
      permissions: ['reports:read'],
    });

    expect(await rolesOf(ids.seller)).toEqual([roleIds.manager]);
  });
});
