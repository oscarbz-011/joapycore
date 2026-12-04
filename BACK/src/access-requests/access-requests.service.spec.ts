import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AccessRequestsService } from './access-requests.service';

jest.mock('bcryptjs');

const employee = {
  id: 'emp-1',
  employeeCode: 'EMP-01-000001',
  firstName: 'Ana',
  lastName: 'López',
  documentType: 'CI',
  documentNumber: '1234567',
  hireDate: new Date('2026-12-01'),
  isActive: true,
  userId: null,
  branchId: 'branch-1',
  position: 'VENDEDOR',
  area: 'VENTAS',
  branch: 'Casa Matriz',
};

const request = {
  id: 'req-1',
  tenantId: 'tenant-1',
  employeeId: 'emp-1',
  pendingEmployeeId: 'emp-1',
  email: 'ana@company.com',
  note: null,
  status: 'PENDING',
  rejectionReason: null,
  requestedById: 'hr-1',
  resolvedById: null,
  userId: null,
  createdAt: new Date(),
  resolvedAt: null,
  requestedBy: { id: 'hr-1', firstName: 'Rita', lastName: 'Gómez' },
  resolvedBy: null,
};

describe('AccessRequestsService', () => {
  const tx = { tx: true };
  const order: string[] = [];
  let repository: Record<string, jest.Mock>;
  let users: Record<string, jest.Mock>;
  let roles: { findPermissionsByKeys: jest.Mock };
  let policy: {
    assertCanGrantRoles: jest.Mock;
    assertCanGrant: jest.Mock;
    assertCanManage: jest.Mock;
  };
  let mailer: { assertReady: jest.Mock; sendTempPassword: jest.Mock };
  let events: { emit: jest.Mock };
  let employees: {
    findForAccess: jest.Mock;
    linkUser: jest.Mock;
    findByUser: jest.Mock;
    colleagueUserIds: jest.Mock;
    linkedUserIds: jest.Mock;
  };
  let service: AccessRequestsService;

  const approval = {
    email: ' Ana@Company.com ',
    roleIds: ['role-1'],
    permissions: ['reports:read' as const],
  };
  const approve = (
    dto: Parameters<AccessRequestsService['approve']>[3] = approval,
  ) => service.approve('tenant-1', 'admin-1', 'req-1', dto);

  beforeEach(() => {
    order.length = 0;
    (bcrypt.hash as jest.Mock).mockResolvedValue('hashed');
    repository = {
      findAll: jest.fn().mockResolvedValue([request]),
      findById: jest.fn().mockResolvedValue(request),
      countPending: jest.fn().mockResolvedValue(3),
      findForEmployees: jest.fn(),
      findPending: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'req-1' }),
      close: jest.fn().mockResolvedValue(1),
      setUser: jest.fn(),
    };
    users = {
      findByEmailInTenant: jest.fn().mockResolvedValue(null),
      findUsernamesStartingWith: jest.fn().mockResolvedValue(['ana.lopez']),
      create: jest.fn((_tenantId: string, data: { email: string }) =>
        Promise.resolve({ id: 'user-1', email: data.email }),
      ),
      attachRoles: jest.fn(),
      attachPermissions: jest.fn(),
      findById: jest.fn().mockResolvedValue(null),
      update: jest.fn(),
      replaceAccess: jest.fn(),
      findActiveSummaries: jest.fn().mockResolvedValue([]),
      findRolesOfActive: jest.fn().mockResolvedValue([]),
    };
    roles = {
      findPermissionsByKeys: jest.fn((keys: string[]) =>
        Promise.resolve(keys.map((key) => ({ id: 'perm-1', key }))),
      ),
    };
    policy = {
      assertCanGrantRoles: jest.fn().mockResolvedValue([{ name: 'Vendedor' }]),
      assertCanGrant: jest.fn(),
      assertCanManage: jest.fn(),
    };
    mailer = {
      assertReady: jest.fn(),
      sendTempPassword: jest.fn(() => {
        order.push('mail');
        return Promise.resolve('SENT');
      }),
    };
    events = { emit: jest.fn() };
    employees = {
      findForAccess: jest.fn().mockResolvedValue([employee]),
      linkUser: jest.fn().mockResolvedValue(true),
      findByUser: jest.fn().mockResolvedValue(null),
      colleagueUserIds: jest.fn().mockResolvedValue([]),
      linkedUserIds: jest.fn().mockResolvedValue([]),
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => {
        const result = await fn(tx);
        order.push('commit');
        return result;
      }),
    };
    service = new AccessRequestsService(
      prisma as never,
      repository as never,
      users as never,
      roles as never,
      policy as never,
      mailer as never,
      events as never,
      employees,
    );
  });

  describe('list', () => {
    it('shows the employee as it is today, next to the request', async () => {
      const [view] = await service.list('tenant-1');

      expect(employees.findForAccess).toHaveBeenCalledWith('tenant-1', [
        'emp-1',
      ]);
      expect(view).toMatchObject({
        id: 'req-1',
        status: 'PENDING',
        employee: { position: 'VENDEDOR', branch: 'Casa Matriz' },
        requestedBy: { firstName: 'Rita' },
      });
      expect(view).not.toHaveProperty('tenantId');
    });

    it('keeps the request when the employee is gone', async () => {
      employees.findForAccess.mockResolvedValue([]);

      expect((await service.list('tenant-1'))[0].employee).toBeNull();
    });
  });

  describe('request', () => {
    const input = {
      employeeId: 'emp-1',
      note: '  Entra el lunes ',
    };

    it('saves it inside the caller transaction', async () => {
      await service.request(tx as never, 'tenant-1', 'hr-1', input);

      expect(repository.create).toHaveBeenCalledWith(
        'tenant-1',
        {
          employeeId: 'emp-1',
          note: 'Entra el lunes',
          requestedById: 'hr-1',
        },
        tx,
      );
    });

    it('drops the notice of an earlier termination', async () => {
      repository.findPending
        .mockResolvedValueOnce({ id: 'req-0', kind: 'TERMINATION' })
        .mockResolvedValueOnce(null);

      await service.request(tx as never, 'tenant-1', 'hr-1', input);

      expect(repository.close).toHaveBeenCalledWith(
        'tenant-1',
        'req-0',
        { status: 'CANCELLED', resolvedById: 'hr-1' },
        tx,
      );
      expect(repository.create).toHaveBeenCalled();
    });

    it('rejects a second pending request', async () => {
      repository.findPending.mockResolvedValue({ id: 'req-0' });

      await expect(
        service.request(tx as never, 'tenant-1', 'hr-1', input),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repository.create).not.toHaveBeenCalled();
    });
  });

  describe('approve', () => {
    it('creates the account, gives it what was chosen and links the employee', async () => {
      const result = await approve();

      expect(repository.close).toHaveBeenCalledWith(
        'tenant-1',
        'req-1',
        {
          status: 'APPROVED',
          resolvedById: 'admin-1',
          email: 'ana@company.com',
        },
        tx,
      );
      expect(users.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          email: 'ana@company.com',
          username: 'ana.lopez2',
          firstName: 'Ana',
          lastName: 'López',
          branchId: 'branch-1',
          mustChangePassword: true,
        }),
        tx,
      );
      expect(users.attachRoles).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        ['role-1'],
        tx,
      );
      expect(users.attachPermissions).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        ['perm-1'],
        tx,
      );
      expect(employees.linkUser).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'emp-1',
        'user-1',
        null,
      );
      expect(mailer.sendTempPassword).toHaveBeenCalledWith(
        'tenant-1',
        { id: 'user-1', email: 'ana@company.com' },
        expect.any(String),
        'created',
      );
      expect(result).toEqual({
        userId: 'user-1',
        email: 'ana@company.com',
        emailDelivery: 'SENT',
      });
      expect(order).toEqual(['commit', 'mail']);
    });

    it('audits who gave what, never the password', async () => {
      const result = await approve();
      const [[, , tempPassword]] = mailer.sendTempPassword.mock.calls as [
        unknown,
        unknown,
        string,
      ][];

      expect(events.emit).toHaveBeenCalledWith('audit.log', {
        tenantId: 'tenant-1',
        userId: 'admin-1',
        module: 'users',
        action: 'access_request.approved',
        resourceId: 'req-1',
        after: {
          userId: 'user-1',
          account: 'NEW',
          roles: ['Vendedor'],
          permissions: ['reports:read'],
        },
      });
      expect(JSON.stringify(events.emit.mock.calls)).not.toContain(
        tempPassword,
      );
      expect(JSON.stringify(result)).not.toContain(tempPassword);
    });

    it('sends the company nothing but a hint to look again', async () => {
      await approve();

      expect(events.emit).toHaveBeenCalledWith('access-request.changed', {
        tenantId: 'tenant-1',
      });
    });

    const expectNothingDone = () => {
      expect(users.create).not.toHaveBeenCalled();
      expect(mailer.sendTempPassword).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    };

    it('asks for the email of a new account', async () => {
      await expect(approve({ ...approval, email: undefined })).rejects.toThrow(
        'Escribí el correo de la cuenta',
      );
      expectNothingDone();
    });

    it('needs at least a role or a permission', async () => {
      await expect(
        approve({ ...approval, roleIds: [], permissions: [] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expectNothingDone();
    });

    it.each(['assertCanGrantRoles', 'assertCanGrant'] as const)(
      'grants nothing the administrator lacks (%s)',
      async (rule) => {
        policy[rule].mockRejectedValue(new ForbiddenException());

        await expect(approve()).rejects.toBeInstanceOf(ForbiddenException);
        expect(repository.close).not.toHaveBeenCalled();
        expectNothingDone();
      },
    );

    it('creates nothing when the password could not be emailed', async () => {
      mailer.assertReady.mockImplementation(() => {
        throw new UnprocessableEntityException();
      });

      await expect(approve()).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      expect(repository.close).not.toHaveBeenCalled();
      expectNothingDone();
    });

    it('rejects an email already used, looking only at its own company', async () => {
      users.findByEmailInTenant.mockResolvedValue({ id: 'user-9' });

      await expect(approve()).rejects.toBeInstanceOf(ConflictException);
      expect(users.findByEmailInTenant).toHaveBeenCalledWith(
        'tenant-1',
        'ana@company.com',
      );
      expectNothingDone();
    });

    it('resolves each request once', async () => {
      repository.close.mockResolvedValue(0);

      await expect(approve()).rejects.toThrow('Esta solicitud ya fue resuelta');
      expectNothingDone();
    });

    it.each([[[]], [[{ ...employee, isActive: false }]]])(
      'does not give access to someone who left',
      async (found) => {
        employees.findForAccess.mockResolvedValue(found);

        await expect(approve()).rejects.toThrow(
          'El empleado ya no está activo',
        );
        expectNothingDone();
      },
    );

    it('sends nothing when the employee file changed meanwhile', async () => {
      employees.linkUser.mockResolvedValue(false);

      await expect(approve()).rejects.toThrow('El legajo del empleado cambió');
      expect(order).toEqual([]);
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('does not open a second account for who already has one', async () => {
      employees.findForAccess.mockResolvedValue([
        { ...employee, userId: 'user-0' },
      ]);
      users.findById.mockResolvedValue({ id: 'user-0', status: 'ACTIVE' });

      await expect(approve()).rejects.toThrow(
        'El empleado ya tiene acceso al sistema',
      );
      expect(repository.close).not.toHaveBeenCalled();
      expectNothingDone();
    });

    it('does not see a request of another company', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(approve()).rejects.toBeInstanceOf(NotFoundException);
      expectNothingDone();
    });
  });

  describe('approve reopening the account of a former employee', () => {
    const previous = {
      id: 'user-0',
      email: 'ana@old.com',
      username: 'ana.lopez',
      firstName: 'Ana',
      status: 'INACTIVE',
    };
    const reactivate = (email?: string) =>
      approve({
        account: 'REACTIVATE',
        email,
        roleIds: ['role-1'],
        permissions: [],
      });

    beforeEach(() => {
      employees.findForAccess.mockResolvedValue([
        { ...employee, userId: 'user-0' },
      ]);
      users.findById.mockResolvedValue(previous);
    });

    it('reopens it with a new password and only what was chosen now', async () => {
      const result = await reactivate();

      expect(policy.assertCanManage).toHaveBeenCalledWith(
        'tenant-1',
        'admin-1',
        'user-0',
      );
      expect(users.update).toHaveBeenCalledWith(
        'tenant-1',
        'user-0',
        expect.objectContaining({
          status: 'ACTIVE',
          email: 'ana@old.com',
          branchId: 'branch-1',
          sessionsValidAfter: expect.any(Date),
          mustChangePassword: true,
        }),
        tx,
      );
      expect(users.replaceAccess).toHaveBeenCalledWith(
        'tenant-1',
        'user-0',
        { roleIds: ['role-1'], permissionIds: [] },
        tx,
      );
      expect(repository.setUser).toHaveBeenCalledWith(
        'tenant-1',
        'req-1',
        'user-0',
        tx,
      );
      expect(users.create).not.toHaveBeenCalled();
      expect(employees.linkUser).not.toHaveBeenCalled();
      expect(users.findByEmailInTenant).not.toHaveBeenCalled();
      expect(mailer.sendTempPassword).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ id: 'user-0', email: 'ana@old.com' }),
        expect.any(String),
        'reset',
      );
      expect(result).toEqual({
        userId: 'user-0',
        email: 'ana@old.com',
        emailDelivery: 'SENT',
      });
      expect(order).toEqual(['commit', 'mail']);
    });

    it('checks a new email only inside its own company', async () => {
      users.findByEmailInTenant.mockResolvedValue({ id: 'user-9' });

      await expect(reactivate('ana@new.com')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(users.findByEmailInTenant).toHaveBeenCalledWith(
        'tenant-1',
        'ana@new.com',
      );
      expect(users.update).not.toHaveBeenCalled();
    });

    it('needs an account to reopen', async () => {
      employees.findForAccess.mockResolvedValue([employee]);

      await expect(reactivate()).rejects.toThrow(
        'El empleado no tuvo una cuenta',
      );
      expect(repository.close).not.toHaveBeenCalled();
    });

    it('reopens nothing the administrator cannot manage', async () => {
      policy.assertCanManage.mockRejectedValue(new ForbiddenException());

      await expect(reactivate()).rejects.toBeInstanceOf(ForbiddenException);
      expect(repository.close).not.toHaveBeenCalled();
      expect(mailer.sendTempPassword).not.toHaveBeenCalled();
    });
  });

  describe('approve linking an existing account', () => {
    const target = {
      id: 'user-5',
      email: 'ana@company.com',
      username: 'alopez',
      firstName: 'Ana',
      status: 'ACTIVE',
    };
    const link = (roleIds: string[] = []) =>
      approve({ account: 'LINK', userId: 'user-5', roleIds, permissions: [] });

    beforeEach(() => users.findById.mockResolvedValue(target));

    it('keeps its password and adds what was chosen', async () => {
      const result = await link(['role-1']);

      expect(mailer.assertReady).not.toHaveBeenCalled();
      expect(users.update).toHaveBeenCalledWith(
        'tenant-1',
        'user-5',
        { branchId: 'branch-1' },
        tx,
      );
      expect(users.attachRoles).toHaveBeenCalledWith(
        'tenant-1',
        'user-5',
        ['role-1'],
        tx,
      );
      expect(users.replaceAccess).not.toHaveBeenCalled();
      expect(employees.linkUser).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'emp-1',
        'user-5',
        null,
      );
      expect(mailer.sendTempPassword).not.toHaveBeenCalled();
      expect(result).toEqual({
        userId: 'user-5',
        email: 'ana@company.com',
        emailDelivery: null,
      });
    });

    it('may add nothing: the account already works', async () => {
      await expect(link()).resolves.toMatchObject({ userId: 'user-5' });
    });

    it('does not take the account of another employee', async () => {
      employees.findByUser.mockResolvedValue({ id: 'emp-2' });

      await expect(link()).rejects.toThrow('Esa cuenta ya es de otro empleado');
      expect(repository.close).not.toHaveBeenCalled();
    });

    it('needs an active account', async () => {
      users.findById.mockResolvedValue({ ...target, status: 'INACTIVE' });

      await expect(link()).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(repository.close).not.toHaveBeenCalled();
    });

    it('does not find an account of another company', async () => {
      users.findById.mockResolvedValue(null);

      await expect(link()).rejects.toBeInstanceOf(NotFoundException);
      expect(users.findById).toHaveBeenCalledWith('tenant-1', 'user-5');
      expect(repository.close).not.toHaveBeenCalled();
    });
  });

  describe('review', () => {
    const before = {
      position: 'VENDEDOR',
      area: 'VENTAS',
      branch: 'Casa Matriz',
    };
    const after = { ...before, position: 'CAJERO' };
    const review = (input = { employeeId: 'emp-1', before, after }) =>
      service.review(tx as never, 'tenant-1', 'hr-1', input);

    it('asks the administrator to look at the new job, inside the caller transaction', async () => {
      await expect(review()).resolves.toBe(true);

      expect(repository.create).toHaveBeenCalledWith(
        'tenant-1',
        {
          employeeId: 'emp-1',
          requestedById: 'hr-1',
          kind: 'REVIEW',
          detail: { before, after },
        },
        tx,
      );
    });

    it('asks nothing when nothing that matters changed', async () => {
      await expect(
        review({ employeeId: 'emp-1', before, after: before }),
      ).resolves.toBe(false);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('keeps one review with the job it started from', async () => {
      repository.findPending.mockResolvedValue({
        id: 'req-7',
        kind: 'REVIEW',
        detail: { before, after },
      });
      repository.updateDetail = jest.fn();
      const later = { ...after, branch: 'Sucursal 2' };

      await review({ employeeId: 'emp-1', before: after, after: later });

      expect(repository.updateDetail).toHaveBeenCalledWith(
        'tenant-1',
        'req-7',
        { before, after: later },
        tx,
      );
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('drops the review when the change is undone', async () => {
      repository.findPending.mockResolvedValue({
        id: 'req-7',
        kind: 'REVIEW',
        detail: { before, after },
      });

      await expect(
        review({ employeeId: 'emp-1', before: after, after: before }),
      ).resolves.toBe(true);

      expect(repository.close).toHaveBeenCalledWith(
        'tenant-1',
        'req-7',
        { status: 'CANCELLED', resolvedById: 'hr-1' },
        tx,
      );
    });

    it('leaves a pending request for access alone', async () => {
      repository.findPending.mockResolvedValue({ id: 'req-1', kind: 'ACCESS' });

      await expect(review()).resolves.toBe(false);
      expect(repository.create).not.toHaveBeenCalled();
      expect(repository.close).not.toHaveBeenCalled();
    });

    it('cancels only the kind it is asked to', async () => {
      repository.findPending.mockResolvedValue({ id: 'req-7', kind: 'REVIEW' });

      await expect(
        service.cancelPending(
          tx as never,
          'tenant-1',
          'hr-1',
          'emp-1',
          'ACCESS',
        ),
      ).resolves.toBe(false);
      expect(repository.close).not.toHaveBeenCalled();
    });
  });

  describe('termination notices', () => {
    it('replaces whatever was pending with the notice', async () => {
      repository.findPending.mockResolvedValue({ id: 'req-7', kind: 'REVIEW' });

      await service.notifyTermination(tx as never, 'tenant-1', 'hr-1', {
        employeeId: 'emp-1',
        terminationDate: new Date('2027-01-31T00:00:00.000Z'),
        accountEmail: 'ana@company.com',
      });

      expect(repository.close).toHaveBeenCalledWith(
        'tenant-1',
        'req-7',
        { status: 'CANCELLED', resolvedById: 'hr-1' },
        tx,
      );
      expect(repository.create).toHaveBeenCalledWith(
        'tenant-1',
        {
          employeeId: 'emp-1',
          requestedById: 'hr-1',
          kind: 'TERMINATION',
          detail: {
            terminationDate: '2027-01-31',
            accountEmail: 'ana@company.com',
          },
        },
        tx,
      );
    });

    it('is only marked as seen', async () => {
      repository.findById.mockResolvedValue({
        ...request,
        kind: 'TERMINATION',
      });

      await service.acknowledge('tenant-1', 'admin-1', 'req-1');

      expect(repository.close).toHaveBeenCalledWith('tenant-1', 'req-1', {
        status: 'APPROVED',
        resolvedById: 'admin-1',
      });
      await expect(approve()).rejects.toThrow('marcalo como visto');
      await expect(
        service.reject('tenant-1', 'admin-1', 'req-1', 'No'),
      ).rejects.toThrow('marcalo como visto');
    });

    it('does not mark as seen anything else', async () => {
      await expect(
        service.acknowledge('tenant-1', 'admin-1', 'req-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(repository.close).not.toHaveBeenCalled();
    });

    it('does not find a notice of another company', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(
        service.acknowledge('tenant-2', 'admin-1', 'req-1'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repository.findById).toHaveBeenCalledWith('tenant-2', 'req-1');
    });

    it('cancels as the system, auditing no one', async () => {
      repository.findPending.mockResolvedValue({ id: 'req-7', kind: 'ACCESS' });

      await service.cancelPending(
        tx as never,
        'tenant-1',
        null,
        'emp-1',
        'ACCESS',
      );

      expect(repository.close).toHaveBeenCalledWith(
        'tenant-1',
        'req-7',
        { status: 'CANCELLED', resolvedById: null },
        tx,
      );
      expect(events.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.not.objectContaining({ userId: expect.anything() }),
      );
    });
  });

  describe('approve a review', () => {
    const account = {
      id: 'user-0',
      email: 'ana@company.com',
      username: 'ana.lopez',
      firstName: 'Ana',
      status: 'ACTIVE',
      userRoles: [{ roleId: 'role-0' }],
      userPermissions: [{ permission: { key: 'sales:read' } }],
    };

    beforeEach(() => {
      repository.findById.mockResolvedValue({ ...request, kind: 'REVIEW' });
      employees.findForAccess.mockResolvedValue([
        { ...employee, userId: 'user-0' },
      ]);
      users.findById.mockResolvedValue(account);
    });

    it('sets what the account can do now, without touching its password', async () => {
      const result = await approve({ roleIds: ['role-1'], permissions: [] });

      expect(mailer.assertReady).not.toHaveBeenCalled();
      expect(policy.assertCanManage).toHaveBeenCalledWith(
        'tenant-1',
        'admin-1',
        'user-0',
      );
      expect(users.update).toHaveBeenCalledWith(
        'tenant-1',
        'user-0',
        { branchId: 'branch-1' },
        tx,
      );
      expect(users.replaceAccess).toHaveBeenCalledWith(
        'tenant-1',
        'user-0',
        { roleIds: ['role-1'], permissionIds: [] },
        tx,
      );
      expect(employees.linkUser).not.toHaveBeenCalled();
      expect(mailer.sendTempPassword).not.toHaveBeenCalled();
      expect(result).toEqual({
        userId: 'user-0',
        email: 'ana@company.com',
        emailDelivery: null,
      });
      expect(events.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({
          after: expect.objectContaining({ account: 'REVIEW' }),
        }),
      );
    });

    it('needs at least a role or a permission', async () => {
      await expect(
        approve({ roleIds: [], permissions: [] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.close).not.toHaveBeenCalled();
    });

    it('asks to discard it when the account was closed meanwhile', async () => {
      users.findById.mockResolvedValue({ ...account, status: 'INACTIVE' });

      await expect(
        approve({ roleIds: ['role-1'], permissions: [] }),
      ).rejects.toThrow('descartá la revisión');
      expect(repository.close).not.toHaveBeenCalled();
    });

    it('starts from what the account can do today', async () => {
      const view = await service.getById('tenant-1', 'req-1');

      expect(view).toMatchObject({
        kind: 'REVIEW',
        currentAccess: { roleIds: ['role-0'], permissions: ['sales:read'] },
        linkableUsers: [],
      });
      expect(users.findActiveSummaries).not.toHaveBeenCalled();
    });
  });

  describe('getById', () => {
    it('shows who approves what colleagues have, and which accounts can be linked', async () => {
      employees.findForAccess.mockResolvedValue([
        { ...employee, userId: 'user-0' },
      ]);
      users.findById.mockResolvedValue({
        id: 'user-0',
        email: 'ana@old.com',
        status: 'INACTIVE',
      });
      employees.colleagueUserIds.mockResolvedValue(['u-1', 'u-2']);
      employees.linkedUserIds.mockResolvedValue(['u-1', 'u-2', 'user-0']);
      users.findRolesOfActive.mockResolvedValue([
        {
          userId: 'u-1',
          role: { id: 'r-caja', name: 'Caja', isSystem: false },
        },
        {
          userId: 'u-1',
          role: { id: 'r-vend', name: 'Vendedor', isSystem: false },
        },
        {
          userId: 'u-2',
          role: { id: 'r-vend', name: 'Vendedor', isSystem: false },
        },
        { userId: 'u-2', role: { id: 'r-own', name: 'Owner', isSystem: true } },
      ]);
      users.findActiveSummaries.mockResolvedValue([
        { id: 'u-1', email: 'a@x.com' },
        { id: 'u-7', email: 'free@x.com' },
      ]);

      const view = await service.getById('tenant-1', 'req-1');

      expect(users.findRolesOfActive).toHaveBeenCalledWith('tenant-1', [
        'u-1',
        'u-2',
      ]);
      expect(view).toMatchObject({
        previousAccount: {
          id: 'user-0',
          email: 'ana@old.com',
          status: 'INACTIVE',
        },
        colleagueRoles: [
          { id: 'r-vend', name: 'Vendedor', users: 2 },
          { id: 'r-caja', name: 'Caja', users: 1 },
        ],
        linkableUsers: [{ id: 'u-7', email: 'free@x.com' }],
      });
    });

    it('adds nothing once the request is resolved', async () => {
      repository.findById.mockResolvedValue({ ...request, status: 'APPROVED' });

      const view = await service.getById('tenant-1', 'req-1');

      expect(view).not.toHaveProperty('colleagueRoles');
      expect(users.findActiveSummaries).not.toHaveBeenCalled();
    });
  });

  describe('reject', () => {
    it('keeps the reason for HR and audits it', async () => {
      await service.reject('tenant-1', 'admin-1', 'req-1', ' No corresponde ');

      expect(repository.close).toHaveBeenCalledWith('tenant-1', 'req-1', {
        status: 'REJECTED',
        resolvedById: 'admin-1',
        rejectionReason: 'No corresponde',
      });
      expect(events.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({ action: 'access_request.rejected' }),
      );
    });

    it('resolves each request once', async () => {
      repository.close.mockResolvedValue(0);

      await expect(
        service.reject('tenant-1', 'admin-1', 'req-1', 'No'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(events.emit).not.toHaveBeenCalled();
    });
  });

  describe('cancelPending', () => {
    it('closes it inside the caller transaction', async () => {
      repository.findPending.mockResolvedValue({ id: 'req-1' });

      await expect(
        service.cancelPending(tx as never, 'tenant-1', 'hr-1', 'emp-1'),
      ).resolves.toBe(true);
      expect(repository.close).toHaveBeenCalledWith(
        'tenant-1',
        'req-1',
        { status: 'CANCELLED', resolvedById: 'hr-1' },
        tx,
      );
    });

    it('does nothing when there is no pending request', async () => {
      await expect(
        service.cancelPending(tx as never, 'tenant-1', 'hr-1', 'emp-1'),
      ).resolves.toBe(false);
      expect(events.emit).not.toHaveBeenCalled();
    });
  });

  it('gives HR the last request of each employee', async () => {
    repository.findForEmployees.mockResolvedValue([
      { ...request, id: 'req-0', status: 'REJECTED', rejectionReason: 'No' },
      request,
    ]);

    const latest = await service.latestFor('tenant-1', ['emp-1']);

    expect(latest.get('emp-1')).toMatchObject({
      id: 'req-1',
      status: 'PENDING',
    });
  });
});
