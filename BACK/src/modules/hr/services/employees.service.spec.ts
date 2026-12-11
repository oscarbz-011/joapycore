import {
  ConflictException,
  ForbiddenException,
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
    scheduleTermination: jest.Mock;
    cancelScheduledTermination: jest.Mock;
    applyDueTermination: jest.Mock;
    update: jest.Mock;
    rehire: jest.Mock;
    createPeriod: jest.Mock;
    updateCurrentPeriod: jest.Mock;
    findPeriods: jest.Mock;
    findForAccess: jest.Mock;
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
  let accountPolicy: { assertNotSelf: jest.Mock; assertNotOwner: jest.Mock };
  let access: {
    request: jest.Mock;
    review: jest.Mock;
    notifyTermination: jest.Mock;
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
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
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
      scheduleTermination: jest.fn((...args: [string, string, Date, any]) =>
        new EmployeesRepository(prisma as any).scheduleTermination(...args),
      ),
      cancelScheduledTermination: jest.fn((...args: [string, string, any]) =>
        new EmployeesRepository(prisma as any).cancelScheduledTermination(
          ...args,
        ),
      ),
      applyDueTermination: jest.fn((...args: [string, string, Date, any]) =>
        new EmployeesRepository(prisma as any).applyDueTermination(...args),
      ),
      update: jest.fn(),
      rehire: jest.fn().mockResolvedValue(true),
      createPeriod: jest.fn().mockResolvedValue({ id: 'period-1' }),
      updateCurrentPeriod: jest.fn(),
      findPeriods: jest.fn().mockResolvedValue([]),
      findForAccess: jest
        .fn()
        .mockResolvedValue([
          { position: 'CAJERO', area: 'VENTAS', branch: 'Sucursal 2' },
        ]),
    };
    eventEmitter = { emit: jest.fn() };
    accountPolicy = { assertNotSelf: jest.fn(), assertNotOwner: jest.fn() };
    access = {
      request: jest.fn().mockResolvedValue({ id: 'request-1' }),
      review: jest.fn().mockResolvedValue(true),
      notifyTermination: jest.fn(),
      cancelPending: jest.fn().mockResolvedValue(false),
      latestFor: jest.fn().mockResolvedValue(new Map()),
    };

    service = new EmployeesService(
      employeesRepository as any,
      prisma as any,
      eventEmitter as any,
      new UserAccountsService(
        new UsersRepository(prisma as any),
        accountPolicy as any,
      ),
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
      expect(employeesRepository.createPeriod).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-1',
          employeeId: 'emp-1',
          hireDate: created.hireDate,
          baseSalary: created.baseSalary,
        }),
        prisma,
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
        isActive: true,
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

    it('points to the file of someone who already left, to rehire them', async () => {
      employeesRepository.findByDocument.mockResolvedValue({
        firstName: 'Ana',
        lastName: 'Huber',
        isActive: false,
      });

      await expect(
        service.create('tenant-1', 'actor-1', baseDto),
      ).rejects.toThrow(
        'Ana Huber ya trabajó en la empresa con el documento CI 1234567. Reingresalo desde su legajo.',
      );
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
      employeesRepository.findById
        .mockResolvedValueOnce(makeEmployee())
        .mockResolvedValueOnce(makeEmployee({ firstName: 'Andrea' }));

      const result = await service.update('tenant-1', 'actor-1', 'emp-1', {
        firstName: 'Andrea',
      });

      expect(employeesRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'emp-1',
        expect.objectContaining({ firstName: 'Andrea' }),
        prisma,
      );
      expect(employeesRepository.updateCurrentPeriod).not.toHaveBeenCalled();
      expect(result.firstName).toBe('Andrea');
    });

    it('keeps the current period in step with a change of job', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());

      await service.update('tenant-1', 'actor-1', 'emp-1', {
        positionId: 'pos-2',
        baseSalary: 3_000_000,
        phone: '0981',
      });

      expect(employeesRepository.updateCurrentPeriod).toHaveBeenCalledWith(
        'tenant-1',
        'emp-1',
        { positionId: 'pos-2', baseSalary: 3_000_000 },
        prisma,
      );
    });

    it('mirrors branchId onto the linked user when the employee has one', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ userId: 'user-1' }),
      );
      employeesRepository.update.mockResolvedValue(
        makeEmployee({ userId: 'user-1', branchId: 'branch-2' }),
      );

      await service.update('tenant-1', 'actor-1', 'emp-1', {
        branchId: 'branch-2',
      });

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

      await service.update('tenant-1', 'actor-1', 'emp-1', {
        branchId: 'branch-2',
      });

      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    });

    describe('of someone who uses the system', () => {
      const withAccount = makeEmployee({
        userId: 'user-1',
        user: { id: 'user-1', status: 'ACTIVE' },
        position: { id: 'pos-1', name: 'VENDEDOR' },
        area: { id: 'area-1', name: 'VENTAS' },
        branch: { id: 'branch-1', name: 'Casa Matriz' },
      });

      it.each([
        { positionId: 'pos-2' },
        { areaId: 'area-2' },
        { branchId: 'branch-2' },
      ])(
        'asks to review their access when the job changes (%o)',
        async (dto) => {
          employeesRepository.findById.mockResolvedValue(withAccount);

          await service.update('tenant-1', 'actor-1', 'emp-1', dto);

          expect(employeesRepository.findForAccess).toHaveBeenCalledWith(
            'tenant-1',
            ['emp-1'],
            prisma,
          );
          expect(access.review).toHaveBeenCalledWith(
            prisma,
            'tenant-1',
            'actor-1',
            {
              employeeId: 'emp-1',
              before: {
                position: 'VENDEDOR',
                area: 'VENTAS',
                branch: 'Casa Matriz',
              },
              after: {
                position: 'CAJERO',
                area: 'VENTAS',
                branch: 'Sucursal 2',
              },
            },
          );
          expect(eventEmitter.emit).toHaveBeenCalledWith(
            'access-request.changed',
            { tenantId: 'tenant-1' },
          );
        },
      );

      it.each([
        [
          'the change is not about the job',
          withAccount,
          { phone: '0981', baseSalary: 1 },
        ],
        [
          'the account is closed',
          { ...withAccount, user: { id: 'user-1', status: 'INACTIVE' } },
          { positionId: 'pos-2' },
        ],
        ['there is no account', makeEmployee(), { positionId: 'pos-2' }],
      ])('asks for nothing when %s', async (_, employee, dto) => {
        employeesRepository.findById.mockResolvedValue(employee);

        await service.update('tenant-1', 'actor-1', 'emp-1', dto);

        expect(access.review).not.toHaveBeenCalled();
        expect(eventEmitter.emit).not.toHaveBeenCalledWith(
          'access-request.changed',
          expect.anything(),
        );
      });

      it('does not notify when the inbox did not change', async () => {
        employeesRepository.findById.mockResolvedValue(withAccount);
        access.review.mockResolvedValue(false);

        await service.update('tenant-1', 'actor-1', 'emp-1', {
          positionId: 'pos-2',
        });

        expect(eventEmitter.emit).not.toHaveBeenCalledWith(
          'access-request.changed',
          expect.anything(),
        );
      });
    });

    it('does not touch the user account when branchId is not part of the update', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ userId: 'user-1' }),
      );
      employeesRepository.update.mockResolvedValue(
        makeEmployee({ userId: 'user-1' }),
      );

      await service.update('tenant-1', 'actor-1', 'emp-1', {
        firstName: 'Andrea',
      });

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
      expect(employeesRepository.updateCurrentPeriod).toHaveBeenCalledWith(
        'tenant-1',
        'emp-1',
        { terminationDate: expect.any(Date) },
        prisma,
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

    it('rejects a termination before the hire date', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());

      await expect(
        service.terminate('tenant-1', 'actor-1', 'emp-1', '2023-01-09'),
      ).rejects.toThrow(
        'La baja no puede ser anterior al ingreso del 10/01/23',
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('throws UnprocessableEntityException if already terminated', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ terminationDate: new Date('2024-01-01') }),
      );

      await expect(
        service.terminate('tenant-1', 'actor-1', 'emp-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    const withAccount = makeEmployee({
      userId: 'user-1',
      user: { id: 'user-1', email: 'ana@company.com', status: 'ACTIVE' },
    });

    it('tells the administrator, instead of leaving a pending request', async () => {
      employeesRepository.findById.mockResolvedValue(withAccount);

      await service.terminate('tenant-1', 'actor-1', 'emp-1', '2024-01-31');

      expect(access.notifyTermination).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'actor-1',
        {
          employeeId: 'emp-1',
          terminationDate: new Date('2024-01-31'),
          accountEmail: 'ana@company.com',
        },
      );
      expect(access.cancelPending).not.toHaveBeenCalled();
    });

    it('keeps who leaves later working, with their account, until the date', async () => {
      employeesRepository.findById.mockResolvedValue(withAccount);

      await service.terminate('tenant-1', 'actor-1', 'emp-1', '2099-01-31');

      expect(prisma.employee.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'emp-1',
          tenantId: 'tenant-1',
          isActive: true,
          terminationDate: null,
        },
        data: { terminationDate: new Date('2099-01-31') },
      });
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalledWith(
        'auth.session.invalidate',
        expect.anything(),
      );
      expect(access.notifyTermination).toHaveBeenCalled();
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({ action: 'employee.termination_scheduled' }),
      );
    });

    it('does not schedule what could not be applied on the date', async () => {
      employeesRepository.findById.mockResolvedValue(withAccount);
      accountPolicy.assertNotOwner.mockRejectedValue(
        new ForbiddenException('La cuenta del Owner no se puede desactivar'),
      );

      await expect(
        service.terminate('tenant-1', 'actor-1', 'emp-1', '2099-01-31'),
      ).rejects.toThrow('La cuenta del Owner no se puede desactivar');
      expect(prisma.employee.updateMany).not.toHaveBeenCalled();
    });

    it('fails without side effects when someone else terminated first', async () => {
      employeesRepository.findById.mockResolvedValue(withAccount);
      prisma.employee.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.terminate('tenant-1', 'actor-1', 'emp-1'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(access.notifyTermination).not.toHaveBeenCalled();
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('cancelTermination', () => {
    it('undoes a termination that did not reach its date', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ terminationDate: new Date('2099-01-31') }),
      );

      await service.cancelTermination('tenant-1', 'actor-1', 'emp-1');

      expect(prisma.employee.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'emp-1',
          tenantId: 'tenant-1',
          isActive: true,
          terminationDate: { not: null },
        },
        data: { terminationDate: null },
      });
      expect(employeesRepository.updateCurrentPeriod).toHaveBeenCalledWith(
        'tenant-1',
        'emp-1',
        { terminationDate: null },
        prisma,
      );
      expect(access.cancelPending).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'actor-1',
        'emp-1',
        'TERMINATION',
      );
    });

    it.each([
      ['nothing scheduled', makeEmployee()],
      [
        'already applied',
        makeEmployee({
          isActive: false,
          terminationDate: new Date('2024-01-31'),
        }),
      ],
    ])('refuses when there is %s', async (_, employee) => {
      employeesRepository.findById.mockResolvedValue(employee);

      await expect(
        service.cancelTermination('tenant-1', 'actor-1', 'emp-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  describe('applyScheduledTermination', () => {
    beforeEach(() =>
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({
          userId: 'user-1',
          terminationDate: new Date('2024-01-31'),
        }),
      ),
    );

    it('closes the account on the date, as the system', async () => {
      await expect(
        service.applyScheduledTermination('tenant-1', 'emp-1'),
      ).resolves.toBe(true);

      expect(prisma.employee.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'emp-1',
          tenantId: 'tenant-1',
          isActive: true,
          terminationDate: { lte: expect.any(Date) },
        },
        data: { isActive: false },
      });
      expect(accountPolicy.assertNotSelf).not.toHaveBeenCalled();
      expect(accountPolicy.assertNotOwner).toHaveBeenCalled();
      expect(prisma.user.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: 'INACTIVE', sessionsValidAfter: expect.any(Date) },
        }),
      );
      expect(access.cancelPending).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        null,
        'emp-1',
        'ACCESS',
      );
      expect(access.cancelPending).not.toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        null,
        'emp-1',
        'TERMINATION',
      );
    });

    it('does nothing when it was cancelled or applied before', async () => {
      prisma.employee.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.applyScheduledTermination('tenant-1', 'emp-1'),
      ).resolves.toBe(false);
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalled();
    });
  });

  // ── rehire ────────────────────────────────────────────────────────────────

  describe('rehire', () => {
    const left = makeEmployee({
      isActive: false,
      terminationDate: new Date('2025-06-30'),
      positionId: 'pos-old',
    });
    const dto = {
      hireDate: '2027-02-01',
      positionId: 'pos-new',
      branchId: 'branch-2',
      baseSalary: 3_200_000,
    };

    it('opens a new period in the same file and closes nothing else', async () => {
      employeesRepository.findById.mockResolvedValue(left);

      await service.rehire('tenant-1', 'actor-1', 'emp-1', dto);

      expect(employeesRepository.rehire).toHaveBeenCalledWith(
        'tenant-1',
        'emp-1',
        expect.objectContaining({
          hireDate: new Date('2027-02-01'),
          positionId: 'pos-new',
          branchId: 'branch-2',
          areaId: null,
          contractType: 'PERMANENT',
          baseSalary: 3_200_000,
        }),
        prisma,
      );
      expect(employeesRepository.createPeriod).toHaveBeenCalledWith(
        {
          tenantId: 'tenant-1',
          employeeId: 'emp-1',
          hireDate: new Date('2027-02-01'),
          contractType: 'PERMANENT',
          areaId: null,
          positionId: 'pos-new',
          branchId: 'branch-2',
          baseSalary: 3_200_000,
        },
        prisma,
      );
      expect(prisma.employee.create).not.toHaveBeenCalled();
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({ action: 'employee.rehired' }),
      );
    });

    it('asks for access in the same step, without notifying before saving', async () => {
      employeesRepository.findById.mockResolvedValue(left);
      prisma.$transaction.mockImplementationOnce(
        async (callback: (tx: typeof prisma) => unknown) => {
          const result = await callback(prisma);
          expect(eventEmitter.emit).not.toHaveBeenCalled();
          return result;
        },
      );

      await service.rehire('tenant-1', 'actor-1', 'emp-1', {
        ...dto,
        requestAccess: true,
        accessNote: 'Vuelve a caja',
      });

      expect(access.request).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'actor-1',
        { employeeId: 'emp-1', note: 'Vuelve a caja' },
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith('access-request.changed', {
        tenantId: 'tenant-1',
      });
    });

    it('asks for nothing unless told to', async () => {
      employeesRepository.findById.mockResolvedValue(left);

      await service.rehire('tenant-1', 'actor-1', 'emp-1', dto);

      expect(access.request).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalledWith(
        'access-request.changed',
        expect.anything(),
      );
    });

    it('does not rehire someone who is still working', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());

      await expect(
        service.rehire('tenant-1', 'actor-1', 'emp-1', dto),
      ).rejects.toThrow('solo se reingresa a quien fue dado de baja');
      expect(employeesRepository.rehire).not.toHaveBeenCalled();
    });

    it('asks for a date after the last termination', async () => {
      employeesRepository.findById.mockResolvedValue(left);

      await expect(
        service.rehire('tenant-1', 'actor-1', 'emp-1', {
          ...dto,
          hireDate: '2025-06-30',
        }),
      ).rejects.toThrow('después de la baja del 30/06/25');
    });

    it('fails without a new period when someone else rehired first', async () => {
      employeesRepository.findById.mockResolvedValue(left);
      employeesRepository.rehire.mockResolvedValue(false);

      await expect(
        service.rehire('tenant-1', 'actor-1', 'emp-1', dto),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(employeesRepository.createPeriod).not.toHaveBeenCalled();
    });

    it('does not find a file of another company', async () => {
      employeesRepository.findById.mockResolvedValue(null);

      await expect(
        service.rehire('tenant-2', 'actor-1', 'emp-1', dto),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(employeesRepository.findById).toHaveBeenCalledWith(
        'tenant-2',
        'emp-1',
      );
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

    it('asks again for someone whose account was closed', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({
          userId: 'user-1',
          user: { id: 'user-1', status: 'INACTIVE' },
        }),
      );

      await service.requestAccess('tenant-1', 'actor-1', 'emp-1', dto);

      expect(access.request).toHaveBeenCalled();
    });

    it.each([
      [
        { userId: 'user-1', user: { id: 'user-1', status: 'ACTIVE' } },
        ConflictException,
      ],
      [{ isActive: false }, UnprocessableEntityException],
    ])('does not ask for access for %o', async (overrides, error) => {
      employeesRepository.findById.mockResolvedValue(makeEmployee(overrides));

      await expect(
        service.requestAccess('tenant-1', 'actor-1', 'emp-1', dto),
      ).rejects.toBeInstanceOf(error);
      expect(access.request).not.toHaveBeenCalled();
    });

    it('cancels the pending request for access, never a review', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());
      access.cancelPending.mockResolvedValue(true);

      await service.cancelAccessRequest('tenant-1', 'actor-1', 'emp-1');

      expect(access.cancelPending).toHaveBeenCalledWith(
        prisma,
        'tenant-1',
        'actor-1',
        'emp-1',
        'ACCESS',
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
