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
  let policy: { assertCanGrantRoles: jest.Mock; assertCanGrant: jest.Mock };
  let mailer: { assertReady: jest.Mock; sendTempPassword: jest.Mock };
  let events: { emit: jest.Mock };
  let employees: { findForAccess: jest.Mock; linkUser: jest.Mock };
  let service: AccessRequestsService;

  const approval = {
    email: ' Ana@Company.com ',
    roleIds: ['role-1'],
    permissions: ['reports:read' as const],
  };
  const approve = (dto = approval) =>
    service.approve('tenant-1', 'admin-1', 'req-1', dto);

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
      create: jest.fn().mockResolvedValue({ id: 'user-1' }),
      attachRoles: jest.fn(),
      attachPermissions: jest.fn(),
    };
    roles = {
      findPermissionsByKeys: jest
        .fn()
        .mockResolvedValue([{ id: 'perm-1', key: 'reports:read' }]),
    };
    policy = {
      assertCanGrantRoles: jest.fn().mockResolvedValue([{ name: 'Vendedor' }]),
      assertCanGrant: jest.fn(),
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

    it('sends nothing when the employee already had an account', async () => {
      employees.linkUser.mockResolvedValue(false);

      await expect(approve()).rejects.toBeInstanceOf(ConflictException);
      expect(order).toEqual([]);
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('does not see a request of another company', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(approve()).rejects.toBeInstanceOf(NotFoundException);
      expectNothingDone();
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
