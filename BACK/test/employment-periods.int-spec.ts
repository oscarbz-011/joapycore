import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'node:crypto';
import { AccessRequestsRepository } from '../src/access-requests/access-requests.repository';
import { AccessRequestsService } from '../src/access-requests/access-requests.service';
import { EventBus } from '../src/common/events/event-bus';
import { EmployeesRepository } from '../src/modules/hr/repositories/employees.repository';
import { HrSourcesRepository } from '../src/modules/hr/repositories/hr-sources.repository';
import { EmployeesService } from '../src/modules/hr/services/employees.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/prisma/tenant-context';
import { RolesRepository } from '../src/users/repositories/roles.repository';
import { UsersRepository } from '../src/users/repositories/users.repository';
import { AccountPolicy } from '../src/users/services/account-policy';
import { PermissionsResolver } from '../src/users/services/permissions.resolver';
import { UserAccountsService } from '../src/users/services/user-accounts.service';

// El reingreso abre un período nuevo en el mismo legajo: no hay otro legajo
// ni datos personales repetidos, y los períodos anteriores quedan cerrados.
describe('períodos de empleo y reingreso (PostgreSQL)', () => {
  const prisma = new PrismaService(
    new ConfigService({ DATABASE_URL: process.env.DATABASE_URL }),
  );
  const [tenantA, tenantB] = [randomUUID(), randomUUID()];
  const users = new UsersRepository(prisma);
  const roles = new RolesRepository(prisma);
  const policy = new AccountPolicy(
    new PermissionsResolver(users),
    users,
    roles,
  );
  const events = new EventBus(new EventEmitter2());
  const employees = new EmployeesRepository(prisma);
  const access = new AccessRequestsService(
    prisma,
    new AccessRequestsRepository(prisma),
    users,
    roles,
    policy,
    { assertReady: () => undefined } as never,
    events,
    employees,
  );
  const service = new EmployeesService(
    employees,
    prisma,
    events,
    new UserAccountsService(users, policy),
    access,
    new HrSourcesRepository(prisma),
  );
  const asA = <T>(fn: () => Promise<T>) => TenantContext.run(tenantA, fn);
  const actorId = randomUUID();
  const documentNumber = randomUUID().slice(0, 12);
  let sellerId: string;
  let cashierId: string;

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.createMany({
      data: [
        { id: tenantA, name: `TEST periods A ${tenantA}` },
        { id: tenantB, name: `TEST periods B ${tenantB}` },
      ],
    });
    [sellerId, cashierId] = await Promise.all(
      ['Vendedor', 'Cajero'].map(async (name) => {
        const position = await prisma.position.create({
          data: { tenantId: tenantA, name },
        });
        return position.id;
      }),
    );
  });

  afterAll(async () => {
    const where = { tenantId: { in: [tenantA, tenantB] } };
    await prisma.employmentPeriod.deleteMany({ where });
    await prisma.employee.deleteMany({ where });
    await prisma.position.deleteMany({ where });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantA, tenantB] } },
    });
    await prisma.onModuleDestroy();
  });

  it('opens, closes and reopens periods within the same file', async () => {
    const { employee } = await asA(() =>
      service.create(tenantA, actorId, {
        firstName: 'marta',
        lastName: 'gómez',
        documentType: 'CI',
        documentNumber,
        birthDate: '1990-05-15',
        hireDate: '2024-03-01',
        positionId: sellerId,
        baseSalary: 2_800_000,
      }),
    );

    await asA(() =>
      service.update(tenantA, actorId, employee.id, { baseSalary: 3_000_000 }),
    );
    await asA(() =>
      service.terminate(tenantA, actorId, employee.id, '2025-06-30'),
    );

    await expect(
      asA(() =>
        service.create(tenantA, actorId, {
          firstName: 'Marta',
          lastName: 'Gómez',
          documentType: 'CI',
          documentNumber,
          birthDate: '1990-05-15',
          hireDate: '2027-02-01',
          baseSalary: 3_500_000,
        }),
      ),
    ).rejects.toThrow('Reingresalo desde su legajo');

    const rehired = await asA(() =>
      service.rehire(tenantA, actorId, employee.id, {
        hireDate: '2027-02-01',
        positionId: cashierId,
        baseSalary: 3_500_000,
      }),
    );

    expect(rehired).toMatchObject({
      id: employee.id,
      employeeNumber: employee.employeeNumber,
      employeeCode: employee.employeeCode,
      firstName: 'Marta',
      isActive: true,
      terminationDate: null,
      hireDate: new Date('2027-02-01'),
      positionId: cashierId,
    });
    expect(
      rehired.periods.map((p) => ({
        hireDate: p.hireDate.toISOString().slice(0, 10),
        terminationDate: p.terminationDate?.toISOString().slice(0, 10) ?? null,
        position: p.position?.name,
        baseSalary: Number(p.baseSalary),
      })),
    ).toEqual([
      {
        hireDate: '2027-02-01',
        terminationDate: null,
        position: 'Cajero',
        baseSalary: 3_500_000,
      },
      {
        hireDate: '2024-03-01',
        terminationDate: '2025-06-30',
        position: 'Vendedor',
        baseSalary: 3_000_000,
      },
    ]);
    expect(
      await prisma.employee.count({
        where: { tenantId: tenantA, documentNumber },
      }),
    ).toBe(1);
  });

  it('does not rehire someone who is still working', async () => {
    const { employee } = await asA(() =>
      service.create(tenantA, actorId, {
        firstName: 'Pedro',
        lastName: 'Ruiz',
        documentType: 'CI',
        documentNumber: randomUUID().slice(0, 12),
        birthDate: '1991-01-01',
        hireDate: '2024-01-01',
        baseSalary: 2_800_000,
      }),
    );

    await expect(
      asA(() =>
        service.rehire(tenantA, actorId, employee.id, {
          hireDate: '2027-01-01',
          baseSalary: 1,
        }),
      ),
    ).rejects.toThrow('solo se reingresa a quien fue dado de baja');
    expect(
      await prisma.employmentPeriod.count({
        where: { employeeId: employee.id },
      }),
    ).toBe(1);
  });

  it('never rehires a file of another company', async () => {
    const left = await prisma.employee.findFirstOrThrow({
      where: { tenantId: tenantA, documentNumber },
    });
    await prisma.employee.update({
      where: { id: left.id },
      data: { isActive: false, terminationDate: new Date('2027-06-30') },
    });

    await expect(
      TenantContext.run(tenantB, () =>
        service.rehire(tenantB, actorId, left.id, {
          hireDate: '2028-01-01',
          baseSalary: 1,
        }),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      await prisma.employee.findUniqueOrThrow({ where: { id: left.id } }),
    ).toMatchObject({ isActive: false, tenantId: tenantA });
  });
});
