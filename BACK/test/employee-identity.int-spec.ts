import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'node:crypto';
import { AccessRequestsRepository } from '../src/access-requests/access-requests.repository';
import { AccessRequestsService } from '../src/access-requests/access-requests.service';
import { EventBus } from '../src/common/events/event-bus';
import { buildUsernameBase } from '../src/common/utils/username.util';
import { EmployeesRepository } from '../src/modules/hr/repositories/employees.repository';
import { HrSourcesRepository } from '../src/modules/hr/repositories/hr-sources.repository';
import { EmployeesService } from '../src/modules/hr/services/employees.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/prisma/tenant-context';
import { RolesRepository } from '../src/users/repositories/roles.repository';
import { BranchSourcesRepository } from '../src/users/repositories/branch-sources.repository';
import { UsersRepository } from '../src/users/repositories/users.repository';
import { AccountPolicy } from '../src/users/services/account-policy';
import { PermissionsResolver } from '../src/users/services/permissions.resolver';
import { UsersService } from '../src/users/services/users.service';
import { UserAccountsService } from '../src/users/services/user-accounts.service';

// Una empresa nunca ve ni deduce los usuarios de otra. El nombre de usuario es
// único en toda la plataforma, así que se elige uno libre sin decir de quién es
// el ocupado.
const describeAsApp = process.env.MIGRATE_DATABASE_URL
  ? describe
  : describe.skip;

describeAsApp('alta de empleado con datos de otra empresa (PostgreSQL)', () => {
  const prisma = new PrismaService(
    new ConfigService({ DATABASE_URL: process.env.DATABASE_URL }),
  );
  const [tenantA, tenantB] = [randomUUID(), randomUUID()];
  const lastName = `Prueba${randomUUID()
    .replace(/[^a-z]/g, '')
    .slice(0, 8)}`;
  const usernameBase = buildUsernameBase('Luis', lastName);
  const users = new UsersRepository(prisma);
  const roles = new RolesRepository(prisma);
  const policy = new AccountPolicy(
    new PermissionsResolver(users),
    users,
    roles,
  );
  const events = new EventBus(new EventEmitter2());
  const employees = new EmployeesRepository(prisma);
  const mailer = {
    assertReady: () => undefined,
    sendTempPassword: () => Promise.resolve('SENT'),
  } as never;
  const accounts = new UsersService(
    users,
    roles,
    events,
    policy,
    mailer,
    new BranchSourcesRepository(prisma),
  );
  const access = new AccessRequestsService(
    prisma,
    new AccessRequestsRepository(prisma),
    users,
    roles,
    policy,
    mailer,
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
  const dto = (documentNumber: string) => ({
    firstName: 'Luis',
    lastName,
    documentType: 'CI' as const,
    documentNumber,
    birthDate: '1990-05-15',
    hireDate: '2023-01-10',
    baseSalary: 2_500_000,
    requestAccess: true,
  });
  const actorId = randomUUID();
  let emailOfB: string;

  const approve = (id: string | null, email: string) =>
    asA(() =>
      access.approve(tenantA, actorId, id ?? '', {
        email,
        roleIds: [],
        permissions: ['sales:read'],
      }),
    );

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.createMany({
      data: [
        { id: tenantA, name: `TEST identity A ${tenantA}` },
        { id: tenantB, name: `TEST identity B ${tenantB}` },
      ],
    });
    const owner = await prisma.role.create({
      data: { tenantId: tenantA, name: 'Owner', isSystem: true },
    });
    await prisma.permission.upsert({
      where: { key: 'sales:read' },
      create: { key: 'sales:read' },
      update: {},
    });
    await prisma.user.create({
      data: {
        id: actorId,
        tenantId: tenantA,
        email: `owner-${actorId}@company.test`,
        passwordHash: 'x',
        firstName: 'Olga',
        lastName: 'Dueña',
        userRoles: { create: { tenantId: tenantA, roleId: owner.id } },
      },
    });
    emailOfB = `luis-${randomUUID()}@company.test`;
    await prisma.user.create({
      data: {
        tenantId: tenantB,
        email: emailOfB,
        username: usernameBase,
        passwordHash: 'x',
        firstName: 'Luis',
        lastName,
      },
    });
  });

  afterAll(async () => {
    const where = { tenantId: { in: [tenantA, tenantB] } };
    await prisma.accessRequest.deleteMany({ where });
    await prisma.employmentPeriod.deleteMany({ where });
    await prisma.employee.deleteMany({ where });
    await prisma.userPermission.deleteMany({ where });
    await prisma.userRole.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantA, tenantB] } },
    });
    await prisma.onModuleDestroy();
  });

  it('gives the account a free username when another company has the same one', async () => {
    const email = `luis-${randomUUID()}@company.test`;

    const { accessRequestId } = await asA(() =>
      service.create(tenantA, actorId, dto(randomUUID())),
    );
    const { userId } = await approve(accessRequestId, email);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.username).toBe(`${usernameBase}2`);
  });

  it('does not reveal that another company uses the email', async () => {
    const { accessRequestId } = await asA(() =>
      service.create(tenantA, actorId, dto(randomUUID())),
    );

    expect(accessRequestId).not.toBeNull();
    // Lo frena la restricción única y responde el mensaje genérico del filtro.
    await expect(approve(accessRequestId, emailOfB)).rejects.toMatchObject({
      code: 'P2002',
    });
    const request = await asA(() =>
      access.getById(tenantA, accessRequestId ?? ''),
    );
    expect(request.status).toBe('PENDING');
  });

  it('corrects the email of its own unused accounts only', async () => {
    const { id } = await asA(() =>
      accounts.create(tenantA, actorId, {
        firstName: 'Iris',
        lastName,
        email: `iris-${randomUUID()}@company.test`,
      }),
    );
    const correct = (tenantId: string, email: string) =>
      TenantContext.run(tenantId, () =>
        accounts.correctEmail(tenantId, actorId, id, { email }),
      );
    const right = `iris-${randomUUID()}@company.test`;

    // El correo de otra empresa responde el mensaje genérico del filtro.
    await expect(correct(tenantA, emailOfB)).rejects.toMatchObject({
      code: 'P2002',
    });
    await expect(correct(tenantB, right)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await correct(tenantA, right);
    expect((await asA(() => accounts.getById(tenantA, id))).email).toBe(right);

    await asA(() => users.update(tenantA, id, { lastLoginAt: new Date() }));
    expect(
      await asA(() =>
        users.correctUnusedEmail(tenantA, id, { email: `x-${right}` }),
      ),
    ).toBe(0);
  });

  it('names the employee who already has the document', async () => {
    const documentNumber = randomUUID();
    await asA(() => service.create(tenantA, actorId, dto(documentNumber)));

    await expect(
      asA(() => service.create(tenantA, actorId, dto(documentNumber))),
    ).rejects.toThrow(
      `Ya hay un empleado con el documento CI ${documentNumber}: Luis ${lastName}`,
    );
  });

  it('keeps other companies out of sight on the Users screen', async () => {
    const users = new UsersRepository(prisma);

    const found = await asA(() => users.findByEmail(emailOfB));
    const username = await asA(() =>
      users.generateUniqueUsername('Luis', lastName),
    );

    expect(found).toBeNull();
    expect(username).not.toBe(usernameBase);
  });
});
