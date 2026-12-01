import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { LogisticsSourcesRepository } from '../src/modules/logistics/repositories/logistics-sources.repository';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Couriers come from the user permissions (PostgreSQL)', () => {
  const prisma = new PrismaService(new ConfigService(process.env));
  const sources = new LogisticsSourcesRepository(prisma);
  const [tenantId, otherTenantId] = [randomUUID(), randomUUID()];
  let track: string;
  let courierRole: string;
  let sellerRole: string;
  let ownerRole: string;
  let number = 0;

  const createEmployee = async ({
    roleId,
    extra = false,
    account = true,
    status = 'ACTIVE',
    isActive = true,
    isCourier = false,
  }: {
    roleId?: string;
    extra?: boolean;
    account?: boolean;
    status?: 'ACTIVE' | 'INACTIVE';
    isActive?: boolean;
    isCourier?: boolean;
  }) => {
    const user = account
      ? await prisma.user.create({
          data: {
            tenantId,
            email: `${randomUUID()}@company.test`,
            passwordHash: 'x',
            firstName: 'Prueba',
            lastName: 'Reparto',
            status,
          },
        })
      : null;
    if (user && roleId) {
      await prisma.userRole.create({
        data: { tenantId, userId: user.id, roleId },
      });
    }
    if (user && extra) {
      await prisma.userPermission.create({
        data: { tenantId, userId: user.id, permissionId: track },
      });
    }
    const { id } = await prisma.employee.create({
      data: {
        tenantId,
        userId: user?.id,
        employeeNumber: ++number,
        firstName: 'Prueba',
        lastName: 'Reparto',
        documentNumber: randomUUID(),
        birthDate: new Date('1990-01-01'),
        hireDate: new Date('2026-12-01'),
        baseSalary: 1,
        isActive,
        isCourier,
      },
    });
    return id;
  };

  const isCourier = async (employeeId: string, tenant = tenantId) => {
    const listed = (await sources.findCouriers(tenant)).some(
      (c) => c.id === employeeId,
    );
    const found = await sources.findActiveCourier(tenant, employeeId);
    expect(Boolean(found)).toBe(listed);
    return listed;
  };

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.createMany({
      data: [
        { id: tenantId, name: `TEST couriers ${tenantId}` },
        { id: otherTenantId, name: `TEST couriers ${otherTenantId}` },
      ],
    });
    const permission = await prisma.permission.upsert({
      where: { key: 'logistics:track' },
      create: { key: 'logistics:track' },
      update: {},
    });
    track = permission.id;
    const createRole = async (name: string, isSystem = false) =>
      (await prisma.role.create({ data: { tenantId, name, isSystem } })).id;
    courierRole = await createRole('Repartidor');
    sellerRole = await createRole('Vendedor');
    ownerRole = await createRole('Owner', true);
    await prisma.rolePermission.create({
      data: { tenantId, roleId: courierRole, permissionId: track },
    });
  });

  afterAll(async () => {
    const where = { tenantId };
    await prisma.employee.deleteMany({ where });
    await prisma.userPermission.deleteMany({ where });
    await prisma.userRole.deleteMany({ where });
    await prisma.rolePermission.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantId, otherTenantId] } },
    });
    await prisma.$disconnect();
  });

  it('takes who has the permission: by role, aside, or being the Owner', async () => {
    for (const options of [
      { roleId: courierRole },
      { roleId: sellerRole, extra: true },
      { roleId: ownerRole },
    ]) {
      expect(await isCourier(await createEmployee(options))).toBe(true);
    }
  });

  it('leaves out who does not have it, whatever the old mark said', async () => {
    for (const options of [
      { roleId: sellerRole, isCourier: true },
      { account: false, isCourier: true },
    ]) {
      expect(await isCourier(await createEmployee(options))).toBe(false);
    }
  });

  it('leaves out closed accounts and people who left', async () => {
    for (const options of [
      { status: 'INACTIVE' as const },
      { isActive: false },
    ]) {
      const id = await createEmployee({ roleId: courierRole, ...options });
      expect(await isCourier(id)).toBe(false);
    }
  });

  it('follows the role: without it, the person is no longer offered', async () => {
    const id = await createEmployee({ roleId: courierRole });
    expect(await isCourier(id)).toBe(true);

    await prisma.userRole.deleteMany({
      where: { tenantId, user: { employee: { id } } },
    });

    expect(await isCourier(id)).toBe(false);
  });

  it('never offers couriers of another company', async () => {
    const id = await createEmployee({ roleId: courierRole });

    expect(await isCourier(id, otherTenantId)).toBe(false);
  });
});
