import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { EmployeesService } from './employees.service';
import { UsersRepository } from '../../../users/repositories/users.repository';
import { UserAccountsService } from '../../../users/services/user-accounts.service';
import { EmployeesRepository } from '../repositories/employees.repository';
import { HrSourcesRepository } from '../repositories/hr-sources.repository';
import { PositionsRepository } from '../repositories/positions.repository';

jest.mock('bcryptjs');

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
    findByUserId: jest.Mock;
    findByDocument: jest.Mock;
    nextEmployeeNumber: jest.Mock;
    create: jest.Mock;
    terminate: jest.Mock;
    update: jest.Mock;
    linkUser: jest.Mock;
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
    position: {
      findFirst: jest.Mock;
    };
    userRole: {
      create: jest.Mock;
    };
  };
  let eventEmitter: { emit: jest.Mock };
  const canGrantRole = jest.fn();
  const sendTempPassword = jest.fn();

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
      position: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      userRole: {
        create: jest.fn(),
      },
    };
    employeesRepository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      findByUserId: jest.fn(),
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
      linkUser: jest.fn(),
    };
    eventEmitter = { emit: jest.fn() };
    canGrantRole.mockResolvedValue(true);
    sendTempPassword.mockReset().mockResolvedValue('SENT');

    service = new EmployeesService(
      employeesRepository as any,
      prisma as any,
      eventEmitter as any,
      new UserAccountsService(
        new UsersRepository(prisma as any),
        {
          canGrantRole,
          assertCanManage: jest.fn().mockResolvedValue({ id: 'user-1' }),
          assertNotSelf: jest.fn(),
          assertNotOwner: jest.fn(),
        } as any,
        { sendTempPassword } as any,
      ),
      new PositionsRepository(prisma as any),
      new HrSourcesRepository(prisma as any),
    );
  });

  // ── list ───────────────────────────────────────────────────────────────────

  describe('list', () => {
    it('delegates to repository', async () => {
      const employees = [makeEmployee()];
      employeesRepository.findAll.mockResolvedValue(employees);

      await service.list('tenant-1');

      expect(employeesRepository.findAll).toHaveBeenCalledWith('tenant-1');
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
      expect(result.tempPassword).toBeUndefined();
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.any(Object),
      );
    });

    it('creates employee and linked user when email is provided', async () => {
      const createdUser = { id: 'user-new' };
      const created = makeEmployee({ userId: 'user-new' });

      prisma.user.findUnique.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');
      prisma.user.create.mockResolvedValue(createdUser);
      prisma.employee.create.mockResolvedValue(created);

      const result = await service.create('tenant-1', 'actor-1', {
        ...baseDto,
        email: 'ana@company.com',
      });

      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'ana@company.com',
            mustChangePassword: true,
          }),
        }),
      );
      expect(result.tempPassword).toBeDefined();
    });

    it('gives the new user the role linked to the position', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');
      prisma.user.create.mockResolvedValue({ id: 'user-new' });
      prisma.position.findFirst.mockResolvedValue({ roleId: 'role-seller' });
      prisma.employee.create.mockResolvedValue(
        makeEmployee({ userId: 'user-new' }),
      );

      await service.create('tenant-1', 'actor-1', {
        ...baseDto,
        email: 'ana@company.com',
        positionId: 'pos-1',
      });

      expect(prisma.position.findFirst).toHaveBeenCalledWith({
        where: { id: 'pos-1', tenantId: 'tenant-1' },
        select: { roleId: true },
      });
      expect(prisma.userRole.create).toHaveBeenCalledWith({
        data: {
          tenantId: 'tenant-1',
          userId: 'user-new',
          roleId: 'role-seller',
        },
      });
    });

    it('emails the password only once the employee is saved', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');
      prisma.user.create.mockResolvedValue({ id: 'user-new' });
      prisma.employee.create.mockImplementation(() => {
        expect(sendTempPassword).not.toHaveBeenCalled();
        return Promise.resolve(makeEmployee({ userId: 'user-new' }));
      });

      const result = await service.create('tenant-1', 'actor-1', {
        ...baseDto,
        email: 'ana@company.com',
      });

      expect(result.emailDelivery).toBe('SENT');
      expect(sendTempPassword).toHaveBeenCalledWith(
        'tenant-1',
        { id: 'user-new' },
        result.tempPassword,
        'created',
      );
    });

    it('does not email anything when the employee could not be saved', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');
      prisma.user.create.mockResolvedValue({ id: 'user-new' });
      prisma.employee.create.mockRejectedValue(new Error('db'));

      await expect(
        service.create('tenant-1', 'actor-1', {
          ...baseDto,
          email: 'ana@company.com',
        }),
      ).rejects.toThrow('db');
      expect(sendTempPassword).not.toHaveBeenCalled();
    });

    it('says the role is pending when the actor cannot grant it', async () => {
      canGrantRole.mockResolvedValue(false);
      prisma.user.findUnique.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');
      prisma.user.create.mockResolvedValue({ id: 'user-new' });
      prisma.position.findFirst.mockResolvedValue({ roleId: 'role-manager' });
      prisma.employee.create.mockResolvedValue(
        makeEmployee({ userId: 'user-new' }),
      );

      const result = await service.create('tenant-1', 'actor-1', {
        ...baseDto,
        email: 'ana@company.com',
        positionId: 'pos-1',
      });

      expect(result.rolePending).toBe(true);
      expect(prisma.userRole.create).not.toHaveBeenCalled();
    });

    it('throws ConflictException if email is already taken', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'existing-user' });

      await expect(
        service.create('tenant-1', 'actor-1', {
          ...baseDto,
          email: 'taken@company.com',
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(prisma.employee.create).not.toHaveBeenCalled();
    });

    it('names the employee who already has that document', async () => {
      employeesRepository.findByDocument.mockResolvedValue({
        firstName: 'Ana',
        lastName: 'Huber',
      });

      await expect(
        service.create('tenant-1', 'actor-1', {
          ...baseDto,
          email: 'new@company.com',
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

    it('mirrors branchId onto the linked user account when created with an email', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');
      prisma.user.create.mockResolvedValue({ id: 'user-new' });
      prisma.employee.create.mockResolvedValue(
        makeEmployee({ userId: 'user-new', branchId: 'branch-1' }),
      );

      await service.create('tenant-1', 'actor-1', {
        ...baseDto,
        email: 'ana@company.com',
        branchId: 'branch-1',
      });

      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: 'branch-1' }),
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

  // ── resetUserPassword ──────────────────────────────────────────────────────

  describe('resetUserPassword', () => {
    it('returns a temp password and sets mustChangePassword on the linked user', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ userId: 'user-1' }),
      );
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');

      const result = await service.resetUserPassword(
        'tenant-1',
        'actor-1',
        'emp-1',
      );

      expect(result.tempPassword).toBeDefined();
      expect(prisma.user.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1', tenantId: 'tenant-1' },
          data: expect.objectContaining({
            mustChangePassword: true,
            sessionsValidAfter: expect.any(Date),
          }),
        }),
      );
    });

    it('closes the open sessions before emailing the new password', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ userId: 'user-1' }),
      );
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');
      sendTempPassword.mockImplementation(() => {
        expect(eventEmitter.emit).toHaveBeenCalledWith(
          'auth.session.invalidate',
          { userId: 'user-1' },
        );
        return Promise.resolve('FAILED');
      });

      const result = await service.resetUserPassword(
        'tenant-1',
        'actor-1',
        'emp-1',
      );

      expect(result.emailDelivery).toBe('FAILED');
      expect(sendTempPassword).toHaveBeenCalledWith(
        'tenant-1',
        { id: 'user-new' },
        result.tempPassword,
        'reset',
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith('audit.log', {
        tenantId: 'tenant-1',
        userId: 'actor-1',
        module: 'users',
        action: 'user.password_reset',
        resourceId: 'user-1',
      });
    });

    it('throws UnprocessableEntityException if employee has no linked user', async () => {
      employeesRepository.findById.mockResolvedValue(
        makeEmployee({ userId: null }),
      );

      await expect(
        service.resetUserPassword('tenant-1', 'actor-1', 'emp-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  // ── linkUser ───────────────────────────────────────────────────────────────

  describe('linkUser', () => {
    it('links an existing tenant user to the employee', async () => {
      const emp = makeEmployee();
      const user = { id: 'user-1', tenantId: 'tenant-1' };

      employeesRepository.findById.mockResolvedValue(emp);
      prisma.user.findUnique.mockResolvedValue(user);
      employeesRepository.findByUserId.mockResolvedValue(null);
      employeesRepository.findById
        .mockResolvedValueOnce(emp)
        .mockResolvedValueOnce(makeEmployee({ userId: 'user-1' }));

      await service.linkUser('tenant-1', 'emp-1', 'user@example.com');

      expect(employeesRepository.linkUser).toHaveBeenCalledWith(
        'tenant-1',
        'emp-1',
        'user-1',
      );
    });

    it('throws NotFoundException if no user with that email exists', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.linkUser('tenant-1', 'emp-1', 'nobody@example.com'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('answers the same for a user of another company as for a missing one', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        tenantId: 'other-tenant',
      });

      await expect(
        service.linkUser('tenant-1', 'emp-1', 'foreign@example.com'),
      ).rejects.toThrow('Usuario no encontrado con ese email');
    });

    it('throws ConflictException if user is already linked to another employee', async () => {
      employeesRepository.findById.mockResolvedValue(makeEmployee());
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        tenantId: 'tenant-1',
      });
      employeesRepository.findByUserId.mockResolvedValue(
        makeEmployee({ id: 'emp-other' }),
      );

      await expect(
        service.linkUser('tenant-1', 'emp-1', 'linked@example.com'),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
