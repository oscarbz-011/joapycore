import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EmployeesService } from './employees.service';
import { UsersRepository } from '../../../users/repositories/users.repository';
import { UserAccountsService } from '../../../users/services/user-accounts.service';
import { EmployeesRepository } from '../repositories/employees.repository';
import { HrSourcesRepository } from '../repositories/hr-sources.repository';

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeEmployee(overrides = {}) {
  return {
    id: 'emp-1',
    tenantId: 'tenant-1',
    employeeNumber: 1,
    firstName: 'Ana',
    lastName: 'Lopez',
    documentType: 'CI',
    documentNumber: '1234567',
    birthDate: new Date('1990-05-15'),
    hireDate: new Date('2023-01-10'),
    contractType: 'PERMANENT',
    baseSalary: 2_500_000,
    paymentMethod: 'BANK_TRANSFER',
    isActive: true,
    terminationDate: null,
    userId: null,
    area: null,
    position: null,
    manager: null,
    user: null,
    ...overrides,
  };
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('EmployeesService', () => {
  let service: EmployeesService;
  let employeesRepository: {
    findAll: jest.Mock;
    findById: jest.Mock;
    findByDocument: jest.Mock;
    nextEmployeeNumber: jest.Mock;
    create: jest.Mock;
    terminate: jest.Mock;
    update: jest.Mock;
  };
  let prisma: {
    $transaction: jest.Mock;
    user: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    employee: {
      create: jest.Mock;
      updateMany: jest.Mock;
    };
    branch: {
      findMany: jest.Mock;
    };
  };
  let eventEmitter: { emit: jest.Mock };
  let access: {
    request: jest.Mock;
    cancelPending: jest.Mock;
    latestFor: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      $transaction: jest.fn((callback: (tx: typeof prisma) => unknown) =>
        callback(prisma),
      ),
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn().mockResolvedValue({ id: 'user-new' }),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      employee: {
        create: jest.fn(),
        updateMany: jest.fn(),
      },
      branch: {
        findMany: jest.fn().mockResolvedValue([{ id: 'branch-1' }]),
      },
    };
    employeesRepository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      findByDocument: jest.fn().mockResolvedValue(null),
      nextEmployeeNumber: jest.fn().mockResolvedValue(1),
      // create/terminate: implementación real sobre el mock de Prisma.
      create: jest.fn((data: any, client: any) =>
        new EmployeesRepository(prisma as any).create(data, client),
      ),
      terminate: jest.fn((...args: [string, string, Date, any]) =>
        new EmployeesRepository(prisma as any).terminate(...args),
      ),
      update: jest.fn(),
    };
    eventEmitter = { emit: jest.fn() };
    access = {
      request: jest.fn().mockResolvedValue({ id: 'request-1' }),
      cancelPending: jest.fn().mockResolvedValue(false),
      latestFor: jest.fn().mockResolvedValue(new Map()),
    };

    service = new EmployeesService(
      employeesRepository as any,
      prisma as any,
      eventEmitter as any,
      new UserAccountsService(new UsersRepository(prisma as any), {
        assertNotSelf: jest.fn(),
        assertNotOwner: jest.fn(),
      } as any),
      access,
      new HrSourcesRepository(prisma as any),
    );
  });

  // ── list ───────────────────────────────────────────────────────────────────

  describe('list', () => {
    it('delegates to repository', async () => {
      const employees = [makeEmployee()];
      employeesRepository.findAll.mockResolvedValue(employees);

      await service.list('tenant-1', { kind: 'all' });

      expect(employeesRepository.findAll).toHaveBeenCalledWith('tenant-1', {
        kind: 'all',
      });
    });
  });

  // ── alcance por sucursal ───────────────────────────────────────────────────

  describe('alcance por sucursal', () => {
    const ONE = { kind: 'branch' as const, branchIds: ['br-1'] };
    const TWO = { kind: 'branch' as const, branchIds: ['br-1', 'br-2'] };

    it('lists only the employees of the branches the user sees', async () => {
      employeesRepository.findAll.mockResolvedValue([]);
      await service.list('tenant-1', TWO);
      expect(employeesRepository.findAll).toHaveBeenCalledWith('tenant-1', TWO);
    });

    it('hides an employee of another branch', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ branchId: 'br-9' }),
      );
      await expect(
        service.getByIdInScope('tenant-1', 'emp-1', ONE),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('opens an employee of a branch the user sees', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ branchId: 'br-1' }),
      );
      const result = await service.getByIdInScope('tenant-1', 'emp-1', ONE);
      expect(result.id).toBe('emp-1');
    });

    it('assigns the only branch the user sees without asking', () => {
      expect(service.branchFor(ONE, undefined)).toBe('br-1');
    });

    it('asks which branch when the user sees more than one', () => {
      expect(() => service.branchFor(TWO, undefined)).toThrow(
        'Elegí la sucursal del empleado',
      );
    });

    it('refuses a branch the user does not see', () => {
      expect(() => service.branchFor(ONE, 'br-9')).toThrow(
        'No podés asignar una sucursal que no ves',
      );
    });

    it('leaves the branch as asked for whoever sees all', () => {
      expect(service.branchFor({ kind: 'all' }, undefined)).toBeUndefined();
      expect(service.branchFor({ kind: 'all' }, 'br-9')).toBe('br-9');
    });
  });

  // ── getById ────────────────────────────────────────────────────────────────

  describe('getById', () => {
    it('returns the employee when found', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());

      const result = await service.getById('tenant-1', 'emp-1');

      expect(result.id).toBe('emp-1');
    });

    it('throws NotFoundException when employee does not exist', async () => {
      employeesRepository.findById.mockResolvedValue(null);

      await expect(service.getById('tenant-1', 'ghost')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  // ── create ─────────────────────────────────────────────────────────────────

  describe('create', () => {
    const baseDto = {
      firstName: 'Ana',
      lastName: 'Lopez',
      documentType: 'CI' as const,
      documentNumber: '1234567',
      birthDate: '1990-05-15',
      hireDate: '2023-01-10',
      baseSalary: 2_500_000,
    };

    it('creates employee without a user account when no email is provided', async () => {
      const created = makeEmployee();
      prisma.employee.create.mockResolvedValue(created);
      employeesRepository.nextEmployeeNumber.mockResolvedValue(1);

      const result = await service.create('tenant-1', 'actor-1', baseDto);

      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(prisma.employee.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tenantId: 'tenant-1',
            employeeNumber: 1,
          }),
        }),
      );
      expect(access.request).not.toHaveBeenCalled();
      expect(result.accessRequestId).toBeNull();
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.any(Object),
      );
    });

    it('asks for access in the same transaction, without creating an account', async () => {
      prisma.employee.create.mockResolvedValue(makeEmployee());

      const result = await service.create('tenant-1', 'actor-1', {
        ...baseDto,
        requestAccess: true,
        personalEmail: ' Ana@Correo.com ',
        accessNote: 'Entra el lunes',
      });

      expect(access.request).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'actor-1',
        {
          employeeId: 'emp-1',
          note: 'Entra el lunes',
        },
      );
      expect(prisma.employee.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ personalEmail: 'ana@correo.com' }),
        }),
      );
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(result).toEqual({
        employee: expect.objectContaining({ id: 'emp-1' }),
        accessRequestId: 'request-1',
      });
      expect(eventEmitter.emit).toHaveBeenCalledWith('access-request.changed', {
        tenantId: 'tenant-1',
      });
    });

    it('does not notify when the request could not be saved', async () => {
      prisma.employee.create.mockResolvedValue(makeEmployee());
      access.request.mockRejectedValue(new ConflictException());

      await expect(
        service.create('tenant-1', 'actor-1', {
          ...baseDto,
          requestAccess: true,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(eventEmitter.emit).not.toHaveBeenCalledWith(
        'access-request.changed',
        expect.anything(),
      );
    });

    it('names the employee who already has that document', async () => {
      employeesRepository.findByDocument.mockResolvedValue({
        firstName: 'Ana',
        lastName: 'Huber',
      });

      await expect(
        service.create('tenant-1', 'actor-1', {
          ...baseDto,
          requestAccess: true,
        }),
      ).rejects.toThrow(
        new ConflictException(
          'Ya hay un empleado con el documento CI 1234567: Ana Huber',
        ),
      );

      expect(employeesRepository.findByDocument).toHaveBeenCalledWith(
        'tenant-1',
        'CI',
        '1234567',
      );
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(prisma.employee.create).not.toHaveBeenCalled();
    });

    it('persists branchId on the created employee and returns the branch relation', async () => {
      prisma.employee.create.mockResolvedValue(
        makeEmployee({ branchId: 'branch-1' }),
      );

      await service.create('tenant-1', 'actor-1', {
        ...baseDto,
        branchId: 'branch-1',
      });

      expect(prisma.employee.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: 'branch-1' }),
          include: expect.objectContaining({
            branch: { select: { id: true, name: true } },
          }),
        }),
      );
    });
  });

  // ── update ─────────────────────────────────────────────────────────────────

  describe('update', () => {
    it('updates the employee via the repository', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());
      employeesRepository.update.mockResolvedValue(
        makeEmployee({ firstName: 'Andrea' }),
      );

      const result = await service.update('tenant-1', 'emp-1', {
        firstName: 'Andrea',
      });

      expect(employeesRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'emp-1',
        expect.objectContaining({ firstName: 'Andrea' }),
      );
      expect(result?.firstName).toBe('Andrea');
    });

    it('mirrors branchId onto the linked user when the employee has one', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ userId: 'user-1' }),
      );
      employeesRepository.update.mockResolvedValue(
        makeEmployee({ userId: 'user-1', branchId: 'branch-2' }),
      );

      await service.update('tenant-1', 'emp-1', { branchId: 'branch-2' });

      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'user-1', tenantId: 'tenant-1' },
        data: { branchId: 'branch-2' },
      });
    });

    it('does not touch the user account when the employee has no linked user', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ userId: null }),
      );
      employeesRepository.update.mockResolvedValue(
        makeEmployee({ branchId: 'branch-2' }),
      );

      await service.update('tenant-1', 'emp-1', { branchId: 'branch-2' });

      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    });

    it('does not touch the user account when branchId is not part of the update', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ userId: 'user-1' }),
      );
      employeesRepository.update.mockResolvedValue(
        makeEmployee({ userId: 'user-1' }),
      );

      await service.update('tenant-1', 'emp-1', { firstName: 'Andrea' });

      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    });
  });

  // ── terminate ─────────────────────────────────────────────────────────────

  describe('terminate', () => {
    it('terminates an active employee', async () => {
      const emp = makeEmployee();
      employeesRepository.findById
        .mockResolvedValueOnce(emp) // first call in terminate
        .mockResolvedValueOnce(
          makeEmployee({ terminationDate: new Date(), isActive: false }),
        ); // final getById

      await service.terminate('tenant-1', 'actor-1', 'emp-1');

      expect(prisma.employee.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isActive: false }),
        }),
      );
    });

    it('also deactivates the linked user account when present', async () => {
      const emp = makeEmployee({ userId: 'user-1' });
      employeesRepository.findById
        .mockResolvedValueOnce(emp)
        .mockResolvedValueOnce(
          makeEmployee({ isActive: false, terminationDate: new Date() }),
        );

      await service.terminate('tenant-1', 'actor-1', 'emp-1');

      expect(prisma.user.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1', tenantId: 'tenant-1' },
          data: { status: 'INACTIVE', sessionsValidAfter: expect.any(Date) },
        }),
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'auth.session.invalidate',
        {
          userId: 'user-1',
        },
      );
    });

    it('throws UnprocessableEntityException if already terminated', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ terminationDate: new Date('2024-01-01') }),
      );

      await expect(
        service.terminate('tenant-1', 'actor-1', 'emp-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  // ── acceso al sistema ──────────────────────────────────────────────────────

  describe('access to the system', () => {
    const dto = { note: 'Pasó a caja' };

    it('shows the last request of each employee', async () => {
      const request = { id: 'request-1', status: 'REJECTED' };
      employeesRepository.findAll.mockResolvedValue([
        makeEmployee(),
        makeEmployee({ id: 'emp-2' }),
      ]);
      access.latestFor.mockResolvedValue(new Map([['emp-1', request]]));

      const result = await service.list('tenant-1', { kind: 'all' });

      expect(access.latestFor).toHaveBeenCalledWith('tenant-1', [
        'emp-1',
        'emp-2',
      ]);
      expect(result.map((e) => e.accessRequest)).toEqual([request, null]);
    });

    it('asks for access for someone already working', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());

      await service.requestAccess('tenant-1', 'actor-1', 'emp-1', dto);

      expect(access.request).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'actor-1',
        { employeeId: 'emp-1', ...dto },
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith('access-request.changed', {
        tenantId: 'tenant-1',
      });
    });

    it.each([
      [{ userId: 'user-1' }, ConflictException],
      [{ isActive: false }, UnprocessableEntityException],
    ])('does not ask for access for %o', async (overrides, error) => {
      employeesRepository.findById.mockResolvedValue(makeEmployee(overrides));

      await expect(
        service.requestAccess('tenant-1', 'actor-1', 'emp-1', dto),
      ).rejects.toBeInstanceOf(error);
      expect(access.request).not.toHaveBeenCalled();
    });

    it('cancels the pending request', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());
      access.cancelPending.mockResolvedValue(true);

      await service.cancelAccessRequest('tenant-1', 'actor-1', 'emp-1');

      expect(access.cancelPending).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'actor-1',
        'emp-1',
      );
    });

    it('says so when there is nothing to cancel', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());

      await expect(
        service.cancelAccessRequest('tenant-1', 'actor-1', 'emp-1'),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('drops the pending request when the employee leaves', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());

      await service.terminate('tenant-1', 'actor-1', 'emp-1');

      expect(access.cancelPending).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'actor-1',
        'emp-1',
      );
    });

    it.each(['requestAccess', 'cancelAccessRequest'] as const)(
      '%s does not find an employee of another company',
      async (method) => {
        employeesRepository.findById.mockResolvedValue(null);

        await expect(
          service[method]('tenant-2', 'actor-1', 'emp-1', dto),
        ).rejects.toBeInstanceOf(NotFoundException);
        expect(access.request).not.toHaveBeenCalled();
        expect(access.cancelPending).not.toHaveBeenCalled();
      },
    );
  });
});
