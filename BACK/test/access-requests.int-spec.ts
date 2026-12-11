/**
 * Integración contra PostgreSQL real: RRHH carga el legajo y pide el acceso;
 * el administrador crea la cuenta, le da los roles y queda vinculada.
 *
 * Correr con: pnpm test:int
 */
import 'dotenv/config';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'node:crypto';
import { AccessRequestsRepository } from '../src/access-requests/access-requests.repository';
import { AccessRequestsService } from '../src/access-requests/access-requests.service';
import { EventBus } from '../src/common/events/event-bus';
import { EmployeesRepository } from '../src/modules/hr/repositories/employees.repository';
import { HrSourcesRepository } from '../src/modules/hr/repositories/hr-sources.repository';
import { EmployeeTerminationsScheduler } from '../src/modules/hr/services/employee-terminations.scheduler';
import { EmployeesService } from '../src/modules/hr/services/employees.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RolesRepository } from '../src/users/repositories/roles.repository';
import { UsersRepository } from '../src/users/repositories/users.repository';
import { AccountPolicy } from '../src/users/services/account-policy';
import { PermissionsResolver } from '../src/users/services/permissions.resolver';
import { UserAccountsService } from '../src/users/services/user-accounts.service';

describe('Access requests (PostgreSQL)', () => {
  const prisma = new PrismaService(new ConfigService(process.env));
  const [tenantId, otherTenantId] = [randomUUID(), randomUUID()];
  const mailer = {
    assertReady: jest.fn(),
    sendTempPassword: jest.fn().mockResolvedValue('SENT'),
  };
  let hr: EmployeesService;
  let access: AccessRequestsService;
  let owner: string;
  let clerk: string;
  let admin: string;
  let sellerRole: string;
  let managerRole: string;
  let positionId: string;
  let cashierId: string;

  const createRole = async (name: string, keys: string[], isSystem = false) => {
    const role = await prisma.role.create({
      data: { tenantId, name, isSystem },
    });
    for (const key of keys) {
      const permission = await prisma.permission.upsert({
        where: { key },
        create: { key },
        update: {},
      });
      await prisma.rolePermission.create({
        data: { tenantId, roleId: role.id, permissionId: permission.id },
      });
    }
    return role.id;
  };

  const createUser = async (roleId: string) => {
    const user = await prisma.user.create({
      data: {
        tenantId,
        email: `${randomUUID()}@company.test`,
        passwordHash: 'unchanged',
        firstName: 'Prueba',
        lastName: 'Acceso',
      },
    });
    await prisma.userRole.create({
      data: { tenantId, userId: user.id, roleId },
    });
    return user.id;
  };

  const email = () => `nueva-${randomUUID()}@company.test`;
  const dto = (requestAccess = false) => ({
    firstName: 'ana',
    lastName: 'lópez',
    documentType: 'CI' as const,
    documentNumber: randomUUID(),
    birthDate: '1990-05-15',
    hireDate: '2026-12-01',
    baseSalary: 2_500_000,
    positionId,
    personalEmail: 'ana@personal.test',
    ...(requestAccess && { requestAccess, accessNote: 'Entra el lunes' }),
  });

  /** Da de alta un empleado con su pedido de acceso, y un correo para dárselo. */
  const hire = async () => {
    const { employee, accessRequestId } = await hr.create(
      tenantId,
      clerk,
      dto(true),
    );
    return { employee, id: accessRequestId ?? '', email: email() };
  };

  const approve = (id: string, address: string, actor = admin) =>
    access.approve(tenantId, actor, id, {
      email: address,
      roleIds: [sellerRole],
      permissions: [],
    });

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.createMany({
      data: [
        { id: tenantId, name: `TEST access ${tenantId}` },
        { id: otherTenantId, name: `TEST access other ${otherTenantId}` },
      ],
    });
    const users = new UsersRepository(prisma);
    const roles = new RolesRepository(prisma);
    const policy = new AccountPolicy(
      new PermissionsResolver(users),
      users,
      roles,
    );
    const events = new EventBus(new EventEmitter2());
    const employees = new EmployeesRepository(prisma);
    access = new AccessRequestsService(
      prisma,
      new AccessRequestsRepository(prisma),
      users,
      roles,
      policy,
      mailer as never,
      events,
      employees,
    );
    hr = new EmployeesService(
      employees,
      prisma,
      events,
      new UserAccountsService(users, policy),
      access,
      new HrSourcesRepository(prisma),
    );
    owner = await createUser(await createRole('Owner', [], true));
    sellerRole = await createRole('Vendedor', ['sales:read']);
    managerRole = await createRole('Gerente', ['sales:read', 'reports:read']);
    clerk = await createUser(
      await createRole('RRHH', ['hr:read', 'hr:employees:create']),
    );
    admin = await createUser(
      await createRole('Administrador', [
        'users:create',
        'users:update',
        'roles:manage',
        'sales:read',
      ]),
    );
    const position = await prisma.position.create({
      data: { tenantId, name: 'VENDEDOR' },
    });
    positionId = position.id;
    cashierId = (
      await prisma.position.create({ data: { tenantId, name: 'CAJERO' } })
    ).id;
  });

  beforeEach(() => mailer.sendTempPassword.mockClear());

  afterAll(async () => {
    const where = { tenantId: { in: [tenantId, otherTenantId] } };
    await prisma.accessRequest.deleteMany({ where });
    await prisma.employmentPeriod.deleteMany({ where });
    await prisma.employee.deleteMany({ where });
    await prisma.userPermission.deleteMany({ where });
    await prisma.userRole.deleteMany({ where });
    await prisma.rolePermission.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.position.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantId, otherTenantId] } },
    });
    await prisma.onModuleDestroy();
  });

  it('saves the employee without an account and the request for the administrator', async () => {
    const { employee, id } = await hire();

    expect(employee.userId).toBeNull();
    expect(await access.getById(tenantId, id)).toMatchObject({
      status: 'PENDING',
      email: null,
      note: 'Entra el lunes',
      requestedBy: { id: clerk },
      employee: {
        firstName: 'Ana',
        lastName: 'López',
        position: 'VENDEDOR',
        personalEmail: 'ana@personal.test',
      },
    });
    expect(mailer.sendTempPassword).not.toHaveBeenCalled();
  });

  it('shows the administrator no salary and no bank data', async () => {
    const { id } = await hire();

    const view = JSON.stringify(await access.getById(tenantId, id));
    expect(view).not.toContain('baseSalary');
    expect(view).not.toContain('bankAccount');
    expect(view).not.toContain('2500000');
  });

  it('creates the account with the chosen role, linked to the employee', async () => {
    const { employee, id, email: address } = await hire();

    const result = await approve(id, address);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: address },
      include: { userRoles: true },
    });
    expect(user).toMatchObject({
      id: result.userId,
      tenantId,
      firstName: 'Ana',
      mustChangePassword: true,
    });
    expect(user.userRoles.map((r) => r.roleId)).toEqual([sellerRole]);
    const after = await hr.getById(tenantId, employee.id);
    expect(after.userId).toBe(user.id);
    expect(after.accessRequest).toMatchObject({ status: 'APPROVED' });
  });

  it('keeps the email the administrator assigned', async () => {
    const { id, email: assigned } = await hire();

    await approve(id, assigned);

    expect(await access.getById(tenantId, id)).toMatchObject({
      email: assigned,
    });
  });

  it('grants nothing the administrator does not hold', async () => {
    const { employee, id, email: address } = await hire();

    await expect(
      access.approve(tenantId, admin, id, {
        email: address,
        roleIds: [managerRole],
        permissions: [],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      access.approve(tenantId, admin, id, {
        email: address,
        roleIds: [sellerRole],
        permissions: ['reports:read'],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect((await hr.getById(tenantId, employee.id)).userId).toBeNull();
    expect((await access.getById(tenantId, id)).status).toBe('PENDING');
  });

  it('lets the Owner grant any role', async () => {
    const { id, email: address } = await hire();

    await expect(
      access.approve(tenantId, owner, id, {
        email: address,
        roleIds: [managerRole],
        permissions: [],
      }),
    ).resolves.toMatchObject({ emailDelivery: 'SENT' });
  });

  it('creates one account when two administrators resolve at the same time', async () => {
    const { employee, id, email: address } = await hire();

    const results = await Promise.allSettled([
      approve(id, address),
      approve(id, email(), owner),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const after = await hr.getById(tenantId, employee.id);
    expect(after.userId).not.toBeNull();
    expect(mailer.sendTempPassword).toHaveBeenCalledTimes(1);
  });

  it('keeps one pending request per employee, even at the same time', async () => {
    const { employee } = await hr.create(tenantId, clerk, dto());

    const results = await Promise.allSettled([
      hr.requestAccess(tenantId, clerk, employee.id, {}),
      hr.requestAccess(tenantId, clerk, employee.id, {}),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(
      await prisma.accessRequest.count({
        where: { tenantId, employeeId: employee.id },
      }),
    ).toBe(1);
  });

  it('leaves nothing behind when the email is already in use', async () => {
    const first = await hire();
    await approve(first.id, first.email);
    const { employee, id } = await hire();

    await expect(approve(id, first.email)).rejects.toThrow(
      'Ese correo ya es de un usuario del sistema',
    );

    expect((await hr.getById(tenantId, employee.id)).userId).toBeNull();
    expect((await access.getById(tenantId, id)).status).toBe('PENDING');
  });

  it('shows HR the reason of a rejection and lets it ask again', async () => {
    const { employee, id } = await hire();

    await access.reject(tenantId, admin, id, 'Falta la firma del gerente');
    expect(
      (await hr.getById(tenantId, employee.id)).accessRequest,
    ).toMatchObject({
      status: 'REJECTED',
      rejectionReason: 'Falta la firma del gerente',
    });

    const again = await hr.requestAccess(tenantId, clerk, employee.id, {});
    expect(again.accessRequest).toMatchObject({ status: 'PENDING' });
  });

  it('drops the request when the employee leaves before it is resolved', async () => {
    const { employee, id, email: address } = await hire();

    await hr.terminate(tenantId, owner, employee.id);

    expect((await access.getById(tenantId, id)).status).toBe('CANCELLED');
    await expect(approve(id, address)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(await prisma.user.findUnique({ where: { email: address } })).toBe(
      null,
    );
  });

  it('closes the account when the employee leaves', async () => {
    const { employee, id, email: address } = await hire();
    await approve(id, address);

    await hr.terminate(tenantId, owner, employee.id);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: address },
    });
    expect(user.status).toBe('INACTIVE');
    expect(user.sessionsValidAfter).not.toBeNull();
  });

  it('does not close the Owner account by terminating their employee record', async () => {
    const { employee } = await hr.create(tenantId, clerk, dto());
    await prisma.employee.update({
      where: { id: employee.id },
      data: { userId: owner },
    });

    await expect(hr.terminate(tenantId, clerk, employee.id)).rejects.toThrow(
      'La cuenta del Owner no se puede desactivar',
    );

    const after = await prisma.employee.findUniqueOrThrow({
      where: { id: employee.id },
      include: { user: true },
    });
    expect(after.terminationDate).toBeNull();
    expect(after.user?.status).toBe('ACTIVE');
    await prisma.employee.update({
      where: { id: employee.id },
      data: { userId: null },
    });
  });

  const linkable = (view: object) =>
    ((view as { linkableUsers?: { id: string }[] }).linkableUsers ?? []).map(
      (u) => u.id,
    );

  /** Alguien con cuenta que se fue y vuelve: queda su pedido de acceso. */
  const leftAndBack = async () => {
    const { employee, id, email: address } = await hire();
    const { userId } = await approve(id, address);
    await hr.terminate(tenantId, owner, employee.id);
    await hr.rehire(tenantId, clerk, employee.id, {
      hireDate: '2027-02-01',
      positionId,
      baseSalary: 2_700_000,
      requestAccess: true,
    });
    const request = await prisma.accessRequest.findFirstOrThrow({
      where: { tenantId, employeeId: employee.id, status: 'PENDING' },
    });
    return { employee, userId, address, id: request.id };
  };

  it('shows the closed account and what colleagues of the same position have', async () => {
    const { userId, address, id } = await leftAndBack();

    const view = await access.getById(tenantId, id);

    expect(view).toMatchObject({
      previousAccount: { id: userId, email: address, status: 'INACTIVE' },
    });
    expect('colleagueRoles' in view ? view.colleagueRoles : undefined).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: sellerRole, name: 'Vendedor' }),
      ]),
    );
  });

  it('reopens the old account with a new password and only the roles chosen now', async () => {
    const { employee, userId, address, id } = await leftAndBack();

    const result = await access.approve(tenantId, owner, id, {
      account: 'REACTIVATE',
      roleIds: [managerRole],
      permissions: [],
    });

    expect(result).toEqual({ userId, email: address, emailDelivery: 'SENT' });
    expect(mailer.sendTempPassword).toHaveBeenLastCalledWith(
      tenantId,
      expect.objectContaining({ id: userId }),
      expect.any(String),
      'reset',
    );
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { userRoles: true },
    });
    expect(user).toMatchObject({ status: 'ACTIVE', mustChangePassword: true });
    expect(user.userRoles.map((r) => r.roleId)).toEqual([managerRole]);
    expect((await hr.getById(tenantId, employee.id)).userId).toBe(userId);
    expect(await prisma.user.count({ where: { email: address } })).toBe(1);
  });

  it('links an account already in use, keeping its password', async () => {
    const { employee, id } = await hire();
    const existing = await createUser(sellerRole);

    const before = await access.getById(tenantId, id);
    expect(linkable(before)).toContain(existing);

    const result = await access.approve(tenantId, admin, id, {
      account: 'LINK',
      userId: existing,
      roleIds: [],
      permissions: [],
    });

    expect(result).toMatchObject({ userId: existing, emailDelivery: null });
    expect(mailer.sendTempPassword).not.toHaveBeenCalled();
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: existing },
    });
    expect(user.passwordHash).toBe('unchanged');
    expect((await hr.getById(tenantId, employee.id)).userId).toBe(existing);
  });

  it('does not link the account of another employee', async () => {
    const first = await hire();
    const { userId } = await approve(first.id, first.email);
    const { employee, id } = await hire();

    const view = await access.getById(tenantId, id);
    expect(linkable(view)).not.toContain(userId);
    await expect(
      access.approve(tenantId, admin, id, {
        account: 'LINK',
        userId,
        roleIds: [],
        permissions: [],
      }),
    ).rejects.toThrow('Esa cuenta ya es de otro empleado');
    expect((await hr.getById(tenantId, employee.id)).userId).toBeNull();
  });

  it('does not offer or link an account of another company', async () => {
    const foreign = await prisma.user.create({
      data: {
        tenantId: otherTenantId,
        email: email(),
        passwordHash: 'unchanged',
        firstName: 'Ajena',
        lastName: 'Cuenta',
      },
    });
    const { employee, id } = await hire();

    const view = await access.getById(tenantId, id);
    expect(linkable(view)).not.toContain(foreign.id);
    await expect(
      access.approve(tenantId, owner, id, {
        account: 'LINK',
        userId: foreign.id,
        roleIds: [],
        permissions: [],
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect((await hr.getById(tenantId, employee.id)).userId).toBeNull();
    expect((await access.getById(tenantId, id)).status).toBe('PENDING');
  });

  it('asks to review the access of who changes position, and keeps it meanwhile', async () => {
    const { employee, id, email: address } = await hire();
    const { userId } = await approve(id, address);

    await hr.update(tenantId, clerk, employee.id, { positionId: cashierId });

    const review = await prisma.accessRequest.findFirstOrThrow({
      where: { tenantId, employeeId: employee.id, status: 'PENDING' },
    });
    expect(review).toMatchObject({
      kind: 'REVIEW',
      detail: {
        before: { position: 'VENDEDOR' },
        after: { position: 'CAJERO' },
      },
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.status).toBe('ACTIVE');
    await expect(
      hr.cancelAccessRequest(tenantId, clerk, employee.id),
    ).rejects.toBeInstanceOf(ConflictException);

    const result = await access.approve(tenantId, owner, review.id, {
      roleIds: [managerRole],
      permissions: [],
    });

    expect(result).toEqual({ userId, email: address, emailDelivery: null });
    expect(mailer.sendTempPassword).toHaveBeenCalledTimes(1);
    const roles = await prisma.userRole.findMany({ where: { userId } });
    expect(roles.map((r) => r.roleId)).toEqual([managerRole]);
  });

  it('drops the review when the change is undone', async () => {
    const { employee, id, email: address } = await hire();
    await approve(id, address);

    await hr.update(tenantId, clerk, employee.id, { positionId: cashierId });
    await hr.update(tenantId, clerk, employee.id, { positionId });

    const requests = await prisma.accessRequest.findMany({
      where: { tenantId, employeeId: employee.id, kind: 'REVIEW' },
    });
    expect(requests.map((r) => r.status)).toEqual(['CANCELLED']);
  });

  it('tells the administrator when an account closes because its employee left', async () => {
    const { employee, id, email: address } = await hire();
    await approve(id, address);

    await hr.terminate(tenantId, owner, employee.id);

    const notice = await prisma.accessRequest.findFirstOrThrow({
      where: { tenantId, employeeId: employee.id, status: 'PENDING' },
    });
    expect(notice).toMatchObject({
      kind: 'TERMINATION',
      detail: { accountEmail: address },
    });
    await expect(
      access.acknowledge(otherTenantId, admin, notice.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    await access.acknowledge(tenantId, admin, notice.id);
    expect((await access.getById(tenantId, notice.id)).status).toBe('APPROVED');
  });

  it('keeps who leaves later working until the date, and lets HR take it back', async () => {
    const { employee, id, email: address } = await hire();
    const { userId } = await approve(id, address);

    await hr.terminate(tenantId, owner, employee.id, '2099-01-31');

    const scheduled = await prisma.employee.findUniqueOrThrow({
      where: { id: employee.id },
      include: { user: true },
    });
    expect(scheduled).toMatchObject({ isActive: true });
    expect(scheduled.terminationDate).toEqual(new Date('2099-01-31'));
    expect(scheduled.user?.status).toBe('ACTIVE');
    const notice = await prisma.accessRequest.findFirstOrThrow({
      where: { tenantId, employeeId: employee.id, status: 'PENDING' },
    });
    expect(notice.kind).toBe('TERMINATION');

    await hr.cancelTermination(tenantId, clerk, employee.id);

    const after = await prisma.employee.findUniqueOrThrow({
      where: { id: employee.id },
    });
    expect(after.terminationDate).toBeNull();
    expect(
      (
        await prisma.accessRequest.findUniqueOrThrow({
          where: { id: notice.id },
        })
      ).status,
    ).toBe('CANCELLED');
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).status,
    ).toBe('ACTIVE');
  });

  it('closes the account on the date of a scheduled termination', async () => {
    const { employee, id, email: address } = await hire();
    const { userId } = await approve(id, address);
    await hr.terminate(tenantId, owner, employee.id, '2099-01-31');
    const scheduler = new EmployeeTerminationsScheduler(
      new EmployeesRepository(prisma),
      hr,
    );

    await scheduler.applyDue(new Date('2099-01-30'));
    expect(
      (await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } }))
        .isActive,
    ).toBe(true);

    const result = await scheduler.applyDue(new Date('2099-01-31'));

    expect(result.applied).toBeGreaterThanOrEqual(1);
    const after = await prisma.employee.findUniqueOrThrow({
      where: { id: employee.id },
      include: { user: true },
    });
    expect(after.isActive).toBe(false);
    expect(after.user).toMatchObject({ id: userId, status: 'INACTIVE' });
    const notice = await prisma.accessRequest.findFirstOrThrow({
      where: { tenantId, employeeId: employee.id, kind: 'TERMINATION' },
    });
    expect(notice.status).toBe('PENDING');
  });

  it('never shows or resolves a request of another company', async () => {
    const { employee, id } = await hire();

    await expect(access.getById(otherTenantId, id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      access.reject(otherTenantId, owner, id, 'No'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      hr.requestAccess(otherTenantId, owner, employee.id, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await access.list(otherTenantId)).toEqual([]);
    expect(await access.countPending(otherTenantId)).toEqual({ count: 0 });
    expect((await access.getById(tenantId, id)).status).toBe('PENDING');
  });
});
