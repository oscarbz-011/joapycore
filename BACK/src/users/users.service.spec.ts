import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { UsersService } from './services/users.service';

jest.mock('bcryptjs');

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeUser(overrides = {}) {
  return {
    id: 'user-1',
    tenantId: 'tenant-1',
    branchId: null,
    email: 'user@example.com',
    username: null,
    passwordHash: 'hashed',
    firstName: 'John',
    lastName: 'Doe',
    phone: null,
    status: UserStatus.ACTIVE,
    mustChangePassword: false,
    tempPasswordEncrypted: null,
    tempPasswordExpiresAt: null,
    lastLoginAt: null,
    sessionsValidAfter: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    userRoles: [{ role: { id: 'role-1', name: 'Staff' } }],
    userPermissions: [{ permission: { key: 'users:read' } }],
    ...overrides,
  };
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('UsersService', () => {
  let service: UsersService;
  let eventEmitter: { emit: jest.Mock };
  let branchSources: { countInTenant: jest.Mock };
  let usersRepository: {
    findAll: jest.Mock;
    findById: jest.Mock;
    findByEmail: jest.Mock;
    findByEmailInsensitive: jest.Mock;
    findByEmailInTenant: jest.Mock;
    correctUnusedEmail: jest.Mock;
    findByIdForAuth: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    setRoles: jest.Mock;
    setPermissions: jest.Mock;
    setVisibleBranches: jest.Mock;
    generateUniqueUsername: jest.Mock;
  };
  let rolesRepository: {
    findManyByIds: jest.Mock;
    findPermissionsByKeys: jest.Mock;
  };
  let mailer: { assertReady: jest.Mock; sendTempPassword: jest.Mock };
  const sentPassword = () =>
    (mailer.sendTempPassword.mock.calls as [unknown, unknown, string][])[0][2];
  const notReady = () => {
    mailer.assertReady.mockImplementation(() => {
      throw new UnprocessableEntityException();
    });
  };
  let policy: {
    assertCanManage: jest.Mock;
    assertNotSelf: jest.Mock;
    assertNotOwner: jest.Mock;
    assertCanGrant: jest.Mock;
    assertCanGrantBranches: jest.Mock;
  };

  beforeEach(() => {
    usersRepository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      findByEmail: jest.fn(),
      findByEmailInsensitive: jest.fn(),
      findByEmailInTenant: jest.fn().mockResolvedValue(null),
      correctUnusedEmail: jest.fn().mockResolvedValue(1),
      findByIdForAuth: jest.fn(),
      create: jest.fn(),
      update: jest.fn().mockResolvedValue(1),
      setRoles: jest.fn(),
      setPermissions: jest.fn(),
      setVisibleBranches: jest.fn(),
      generateUniqueUsername: jest.fn().mockResolvedValue('john.doe'),
    };
    rolesRepository = {
      findManyByIds: jest.fn(),
      findPermissionsByKeys: jest.fn(),
    };

    mailer = {
      assertReady: jest.fn(),
      sendTempPassword: jest.fn().mockResolvedValue('SENT'),
    };
    policy = {
      assertCanManage: jest.fn(
        async (tenantId: string, _: string, id: string) => {
          const user: unknown = await usersRepository.findById(tenantId, id);
          if (!user) throw new NotFoundException();
          return user;
        },
      ),
      assertNotSelf: jest.fn((actorId: string, id: string) => {
        if (actorId === id) throw new ForbiddenException();
      }),
      assertNotOwner: jest.fn(),
      assertCanGrant: jest.fn(),
      assertCanGrantBranches: jest.fn(),
    };
    eventEmitter = { emit: jest.fn() };
    branchSources = { countInTenant: jest.fn() };
    service = new UsersService(
      usersRepository as any,
      rolesRepository as any,
      eventEmitter as any,
      policy as any,
      mailer as any,
      branchSources as any,
    );
  });

  // ── list ───────────────────────────────────────────────────────────────────

  describe('list', () => {
    it('returns users mapped to safe shape (no passwordHash)', async () => {
      usersRepository.findAll.mockResolvedValue([makeUser()]);

      const result = await service.list('tenant-1');

      expect(usersRepository.findAll).toHaveBeenCalledWith('tenant-1');
      expect(result[0]).not.toHaveProperty('passwordHash');
      expect(result[0]).not.toHaveProperty('tempPasswordEncrypted');
      expect(result[0].roles).toEqual([{ id: 'role-1', name: 'Staff' }]);
      expect(result[0].extraPermissions).toEqual(['users:read']);
    });
  });

  // ── getById ────────────────────────────────────────────────────────────────

  describe('getById', () => {
    it('returns the user when found', async () => {
      usersRepository.findById.mockResolvedValue(makeUser());

      const result = await service.getById('tenant-1', 'user-1');

      expect(result.id).toBe('user-1');
      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('tempPasswordEncrypted');
    });

    it('never returns the temporary password, not even a pending one', async () => {
      usersRepository.findById.mockResolvedValue(
        makeUser({
          mustChangePassword: true,
          tempPasswordEncrypted: 'left-over',
          tempPasswordExpiresAt: new Date(Date.now() + 60_000),
        }),
      );

      const result = await service.getById('tenant-1', 'user-1');

      expect(result).not.toHaveProperty('tempPassword');
      expect(result).not.toHaveProperty('tempPasswordEncrypted');
      expect(result.mustChangePassword).toBe(true);
    });

    it('throws NotFoundException when user does not exist', async () => {
      usersRepository.findById.mockResolvedValue(null);

      await expect(
        service.getById('tenant-1', 'unknown'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ── create ─────────────────────────────────────────────────────────────────

  describe('create', () => {
    it('auto-generates a temp password and creates the user', async () => {
      usersRepository.findByEmail.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-pw');
      usersRepository.create.mockResolvedValue({ id: 'user-2' });
      usersRepository.findById.mockResolvedValue(makeUser({ id: 'user-2' }));

      const result = await service.create('tenant-1', 'actor-1', {
        email: 'new@example.com',
        firstName: 'Jane',
        lastName: 'Doe',
      });

      expect(bcrypt.hash).toHaveBeenCalled();
      expect(usersRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          email: 'new@example.com',
          passwordHash: 'hashed-pw',
          mustChangePassword: true,
          tempPasswordExpiresAt: expect.any(Date),
        }),
      );
      expect(result.id).toBe('user-2');
      expect(mailer.sendTempPassword).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ id: 'user-2' }),
        expect.any(String),
        'created',
      );
      expect(result.emailDelivery).toBe('SENT');
      expect(sentPassword().length).toBeGreaterThanOrEqual(8);
      for (const seen of [
        result,
        usersRepository.create.mock.calls,
        eventEmitter.emit.mock.calls,
      ]) {
        expect(JSON.stringify(seen)).not.toContain(sentPassword());
      }
    });

    it('creates nothing when the password could not be emailed', async () => {
      notReady();

      await expect(
        service.create('tenant-1', 'actor-1', {
          email: 'new@example.com',
          firstName: 'Jane',
          lastName: 'Doe',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(usersRepository.create).not.toHaveBeenCalled();
    });

    it('throws ConflictException if email is already in use', async () => {
      usersRepository.findByEmail.mockResolvedValue(makeUser());

      await expect(
        service.create('tenant-1', 'actor-1', {
          email: 'user@example.com',
        } as any),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(usersRepository.create).not.toHaveBeenCalled();
    });
  });

  // ── change email ──────────────────────────────────────────────────────────

  describe('changeEmail', () => {
    it('normalizes and updates the email after confirming the password', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(makeUser());
      usersRepository.findByEmailInsensitive.mockResolvedValue(null);
      usersRepository.findById.mockResolvedValue(
        makeUser({
          email: 'new@example.com',
          mustChangePassword: true,
          tempPasswordEncrypted: 'left-over',
          tempPasswordExpiresAt: new Date(Date.now() + 60_000),
        }),
      );
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      const result = await service.changeEmail('tenant-1', 'user-1', {
        email: ' NEW@Example.com ',
        currentPassword: 'current-password',
      });

      expect(usersRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        { email: 'new@example.com' },
      );
      expect(result.email).toBe('new@example.com');
      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('tempPasswordEncrypted');
      expect(result).not.toHaveProperty('sessionsValidAfter');
      expect(result).not.toHaveProperty('tempPassword');
      expect(eventEmitter.emit).toHaveBeenCalledWith('audit.log', {
        tenantId: 'tenant-1',
        userId: 'user-1',
        module: 'users',
        action: 'user.email_changed',
        resourceId: 'user-1',
        before: { email: 'user@example.com' },
        after: { email: 'new@example.com' },
      });
    });

    it('rejects a wrong current password with a stable unauthorized response', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(makeUser());
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      await expect(
        service.changeEmail('tenant-1', 'user-1', {
          email: 'new@example.com',
          currentPassword: 'wrong-password',
        }),
      ).rejects.toMatchObject({
        status: 401,
        response: {
          statusCode: 401,
          message: 'La contraseña actual es incorrecta',
          error: 'Unauthorized',
        },
      });
      expect(usersRepository.update).not.toHaveBeenCalled();
    });

    it('requires the current password even when the normalized email is unchanged', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(makeUser());
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      await expect(
        service.changeEmail('tenant-1', 'user-1', {
          email: ' USER@Example.com ',
          currentPassword: 'wrong-password',
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(usersRepository.findByEmailInsensitive).not.toHaveBeenCalled();
      expect(usersRepository.update).not.toHaveBeenCalled();
    });

    it('treats an unchanged normalized email as a no-op after password verification', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(makeUser());
      usersRepository.findById.mockResolvedValue(
        makeUser({
          mustChangePassword: true,
          tempPasswordEncrypted: 'left-over',
          tempPasswordExpiresAt: new Date(Date.now() + 60_000),
        }),
      );
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      const result = await service.changeEmail('tenant-1', 'user-1', {
        email: ' USER@Example.com ',
        currentPassword: 'current-password',
      });

      expect(result.email).toBe('user@example.com');
      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('tempPassword');
      expect(usersRepository.findByEmailInsensitive).not.toHaveBeenCalled();
      expect(usersRepository.update).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('does not let an authenticated user cross the tenant boundary', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(
        makeUser({ tenantId: 'tenant-2' }),
      );

      await expect(
        service.changeEmail('tenant-1', 'user-1', {
          email: 'new@example.com',
          currentPassword: 'current-password',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(usersRepository.findByEmailInsensitive).not.toHaveBeenCalled();
      expect(usersRepository.update).not.toHaveBeenCalled();
    });

    it('rejects an email already used by another account', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(makeUser());
      usersRepository.findByEmailInsensitive.mockResolvedValue(
        makeUser({ id: 'another-user', email: 'taken@example.com' }),
      );
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(
        service.changeEmail('tenant-1', 'user-1', {
          email: 'taken@example.com',
          currentPassword: 'current-password',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(usersRepository.update).not.toHaveBeenCalled();
    });

    it('rejects a normalized email used by a historical mixed-case account', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(makeUser());
      usersRepository.findByEmailInsensitive.mockResolvedValue(
        makeUser({ id: 'another-user', email: 'Taken@Example.com' }),
      );
      usersRepository.findById.mockResolvedValue(
        makeUser({ email: 'taken@example.com' }),
      );
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(
        service.changeEmail('tenant-1', 'user-1', {
          email: 'taken@example.com',
          currentPassword: 'current-password',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(usersRepository.update).not.toHaveBeenCalled();
    });

    it('returns the stable conflict response when the unique constraint wins a race', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(makeUser());
      usersRepository.findByEmailInsensitive.mockResolvedValue(null);
      usersRepository.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique email', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(
        service.changeEmail('tenant-1', 'user-1', {
          email: 'taken@example.com',
          currentPassword: 'current-password',
        }),
      ).rejects.toMatchObject({
        status: 409,
        response: {
          statusCode: 409,
          message: 'El email ya está en uso',
          error: 'Conflict',
        },
      });
      expect(eventEmitter.emit).not.toHaveBeenCalled();
    });
  });

  // ── deactivate / reactivate ────────────────────────────────────────────────

  describe('deactivate', () => {
    it('sets status to INACTIVE, cuts existing sessions and drops the cached session', async () => {
      usersRepository.findById.mockResolvedValue(
        makeUser({ status: UserStatus.INACTIVE }),
      );

      await service.deactivate('tenant-1', 'actor-1', 'user-1');

      expect(usersRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        { status: UserStatus.INACTIVE, sessionsValidAfter: expect.any(Date) },
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'auth.session.invalidate',
        {
          userId: 'user-1',
        },
      );
    });

    it('throws NotFoundException if user does not exist', async () => {
      usersRepository.update.mockResolvedValue(0);

      await expect(
        service.deactivate('tenant-1', 'actor-1', 'ghost'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('reactivate', () => {
    it('sets status to ACTIVE', async () => {
      usersRepository.findById.mockResolvedValue(makeUser());

      await service.reactivate('tenant-1', 'actor-1', 'user-1');

      expect(usersRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        { status: UserStatus.ACTIVE },
      );
    });

    it('throws NotFoundException if user does not exist', async () => {
      usersRepository.update.mockResolvedValue(0);

      await expect(
        service.reactivate('tenant-1', 'actor-1', 'ghost'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ── resetPassword ──────────────────────────────────────────────────────────

  describe('resetPassword', () => {
    it('leaves the current password alone when there is no way to email the new one', async () => {
      usersRepository.findById.mockResolvedValue(makeUser());
      notReady();

      await expect(
        service.resetPassword('tenant-1', 'actor-1', 'user-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(usersRepository.update).not.toHaveBeenCalled();
    });

    it('emails a temp password without returning or storing it', async () => {
      usersRepository.findById.mockResolvedValue(makeUser());
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');

      const result = await service.resetPassword(
        'tenant-1',
        'actor-1',
        'user-1',
      );

      expect(result).toEqual({ emailDelivery: 'SENT' });
      expect(mailer.sendTempPassword).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ id: 'user-1' }),
        expect.any(String),
        'reset',
      );
      expect(JSON.stringify(usersRepository.update.mock.calls)).not.toContain(
        sentPassword(),
      );
      expect(usersRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        expect.objectContaining({
          mustChangePassword: true,
          tempPasswordExpiresAt: expect.any(Date),
        }),
      );
    });

    it('throws NotFoundException for an unknown user', async () => {
      usersRepository.findById.mockResolvedValue(null);

      await expect(
        service.resetPassword('tenant-1', 'actor-1', 'ghost'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ── correctEmail ───────────────────────────────────────────────────────────

  describe('correctEmail', () => {
    const correct = (id = 'user-1') =>
      service.correctEmail('tenant-1', 'actor-1', id, {
        email: ' Ana@Company.com ',
      });

    beforeEach(() => {
      usersRepository.findById.mockResolvedValue(
        makeUser({ lastLoginAt: null }),
      );
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-temp');
    });

    it('moves an unused account to the right address and emails it there', async () => {
      expect(await correct()).toEqual({ emailDelivery: 'SENT' });

      expect(usersRepository.correctUnusedEmail).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        expect.objectContaining({
          email: 'ana@company.com',
          passwordHash: 'hashed-temp',
          mustChangePassword: true,
          sessionsValidAfter: expect.any(Date),
        }),
      );
      expect(mailer.sendTempPassword).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ email: 'ana@company.com' }),
        expect.any(String),
        'created',
      );
      expect(JSON.stringify(eventEmitter.emit.mock.calls)).not.toContain(
        'ana@company.com',
      );
    });

    const expectRefused = async (promise: Promise<unknown>) => {
      await expect(promise).rejects.toBeInstanceOf(HttpException);
      expect(mailer.sendTempPassword).not.toHaveBeenCalled();
    };

    it('never takes over an account somebody already used', async () => {
      usersRepository.findById.mockResolvedValue(
        makeUser({ lastLoginAt: new Date(), mustChangePassword: true }),
      );

      await expectRefused(correct());
      expect(usersRepository.correctUnusedEmail).not.toHaveBeenCalled();
    });

    it('yields when the person signs in at that moment', async () => {
      usersRepository.correctUnusedEmail.mockResolvedValue(0);

      await expectRefused(correct());
    });

    it('rejects an address of another user of the company', async () => {
      usersRepository.findByEmailInTenant.mockResolvedValue({ id: 'user-9' });

      await expectRefused(correct());
      expect(usersRepository.findByEmailInTenant).toHaveBeenCalledWith(
        'tenant-1',
        'ana@company.com',
      );
    });

    it('is not for oneself, nor for accounts out of reach, nor without a sender', async () => {
      await expectRefused(correct('actor-1'));
      policy.assertCanManage.mockRejectedValueOnce(new ForbiddenException());
      await expectRefused(correct());
      notReady();
      await expectRefused(correct());
    });
  });

  // ── changePassword ─────────────────────────────────────────────────────────

  describe('changePassword', () => {
    it('changes the password and clears mustChangePassword and temp fields', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(makeUser());
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.hash as jest.Mock).mockResolvedValue('new-hash');

      await service.changePassword('user-1', {
        currentPassword: 'oldpass',
        newPassword: 'newpass123',
      });

      expect(usersRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        expect.objectContaining({
          passwordHash: 'new-hash',
          mustChangePassword: false,
          tempPasswordExpiresAt: null,
        }),
      );
    });

    it('throws BadRequestException for a wrong current password', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(makeUser());
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'wrong',
          newPassword: 'newpass123',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('throws NotFoundException for an unknown userId', async () => {
      usersRepository.findByIdForAuth.mockResolvedValue(null);

      await expect(
        service.changePassword('ghost', {
          currentPassword: 'x',
          newPassword: 'y',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ── assignRoles ────────────────────────────────────────────────────────────

  describe('assignRoles', () => {
    it('assigns valid non-system roles', async () => {
      usersRepository.findById.mockResolvedValue(makeUser());
      rolesRepository.findManyByIds.mockResolvedValue([
        {
          id: 'role-2',
          name: 'Editor',
          isSystem: false,
          rolePermissions: [{ permission: { key: 'sales:read' } }],
        },
      ]);

      await service.assignRoles('tenant-1', 'actor-1', 'user-1', {
        roleIds: ['role-2'],
      });

      expect(usersRepository.setRoles).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        ['role-2'],
      );
      expect(policy.assertCanGrant).toHaveBeenCalledWith('actor-1', [
        'sales:read',
      ]);
      expect(eventEmitter.emit).toHaveBeenCalledWith('audit.log', {
        tenantId: 'tenant-1',
        userId: 'actor-1',
        module: 'users',
        action: 'user.roles_changed',
        resourceId: 'user-1',
        before: { roles: ['Staff'] },
        after: { roles: ['Editor'] },
      });
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'auth.permissions.changed',
        { tenantId: 'tenant-1', userId: 'user-1' },
      );
    });

    it('throws BadRequestException if a role ID does not belong to this tenant', async () => {
      usersRepository.findById.mockResolvedValue(makeUser());
      rolesRepository.findManyByIds.mockResolvedValue([]); // found 0, requested 1

      await expect(
        service.assignRoles('tenant-1', 'actor-1', 'user-1', {
          roleIds: ['foreign-role'],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('throws ForbiddenException when trying to assign the Owner system role', async () => {
      usersRepository.findById.mockResolvedValue(makeUser());
      rolesRepository.findManyByIds.mockResolvedValue([
        { id: 'role-owner', name: 'Owner', isSystem: true },
      ]);

      await expect(
        service.assignRoles('tenant-1', 'actor-1', 'user-1', {
          roleIds: ['role-owner'],
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  // ── escalamiento ───────────────────────────────────────────────────────────

  describe('escalation', () => {
    const roleDto = { roleIds: ['role-2'] };

    beforeEach(() => {
      usersRepository.findById.mockResolvedValue(makeUser());
      rolesRepository.findManyByIds.mockResolvedValue([
        { id: 'role-2', name: 'Gerente', isSystem: false, rolePermissions: [] },
      ]);
      rolesRepository.findPermissionsByKeys.mockResolvedValue([
        { id: 'perm-1', key: 'roles:manage' },
      ]);
    });

    const actions: [string, (actor: string) => Promise<unknown>][] = [
      [
        'assignRoles',
        (a) => service.assignRoles('tenant-1', a, 'user-1', roleDto),
      ],
      [
        'setExtraPermissions',
        (a) =>
          service.setExtraPermissions('tenant-1', a, 'user-1', [
            'roles:manage',
          ]),
      ],
      ['resetPassword', (a) => service.resetPassword('tenant-1', a, 'user-1')],
      ['deactivate', (a) => service.deactivate('tenant-1', a, 'user-1')],
    ];

    const expectNothingWritten = () => {
      expect(usersRepository.update).not.toHaveBeenCalled();
      expect(usersRepository.setRoles).not.toHaveBeenCalled();
      expect(usersRepository.setPermissions).not.toHaveBeenCalled();
      expect(mailer.sendTempPassword).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalled();
    };

    it.each(actions)('%s rejects acting on oneself', async (_, run) => {
      await expect(run('user-1')).rejects.toBeInstanceOf(ForbiddenException);
      expectNothingWritten();
    });

    it.each(actions)(
      '%s rejects an account the actor cannot manage',
      async (_, run) => {
        policy.assertCanManage.mockRejectedValue(new ForbiddenException());
        await expect(run('actor-1')).rejects.toBeInstanceOf(ForbiddenException);
        expectNothingWritten();
      },
    );

    it.each(actions.filter(([name]) => name !== 'resetPassword'))(
      '%s never touches the Owner',
      async (_, run) => {
        policy.assertNotOwner.mockRejectedValue(new ForbiddenException());
        await expect(run('actor-1')).rejects.toBeInstanceOf(ForbiddenException);
        expectNothingWritten();
      },
    );

    it.each(actions.slice(0, 2))(
      '%s rejects granting what the actor lacks',
      async (_, run) => {
        policy.assertCanGrant.mockRejectedValue(new ForbiddenException());
        await expect(run('actor-1')).rejects.toBeInstanceOf(ForbiddenException);
        expectNothingWritten();
      },
    );

    it('only checks the roles and permissions being added', async () => {
      usersRepository.findById.mockResolvedValue(
        makeUser({ userRoles: [{ role: { id: 'role-2', name: 'Gerente' } }] }),
      );
      await service.assignRoles('tenant-1', 'actor-1', 'user-1', roleDto);
      rolesRepository.findPermissionsByKeys.mockResolvedValue([
        { id: 'perm-1', key: 'users:read' },
      ]);
      await service.setExtraPermissions('tenant-1', 'actor-1', 'user-1', [
        'users:read',
      ]);

      expect(policy.assertCanGrant).toHaveBeenNthCalledWith(1, 'actor-1', []);
      expect(policy.assertCanGrant).toHaveBeenNthCalledWith(2, 'actor-1', []);
    });

    it('rejects reactivating or editing an account the actor cannot manage', async () => {
      policy.assertCanManage.mockRejectedValue(new ForbiddenException());

      await expect(
        service.reactivate('tenant-1', 'actor-1', 'user-1'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.update('tenant-1', 'actor-1', 'user-1', { username: 'x.y' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expectNothingWritten();
    });

    it('audits an edit without copying personal data', async () => {
      await service.update('tenant-1', 'actor-1', 'user-1', {
        phone: '+595 981 000 000',
      });

      expect(eventEmitter.emit).toHaveBeenCalledWith('audit.log', {
        tenantId: 'tenant-1',
        userId: 'actor-1',
        module: 'users',
        action: 'user.updated',
        resourceId: 'user-1',
        after: { fields: ['phone'] },
      });
    });

    it('audits the permissions before and after', async () => {
      await service.setExtraPermissions('tenant-1', 'actor-1', 'user-1', [
        'roles:manage',
      ]);

      expect(eventEmitter.emit).toHaveBeenCalledWith('audit.log', {
        tenantId: 'tenant-1',
        userId: 'actor-1',
        module: 'users',
        action: 'user.permissions_changed',
        resourceId: 'user-1',
        before: { permissions: ['users:read'] },
        after: { permissions: ['roles:manage'] },
      });
    });
  });

  // ── setExtraPermissions ────────────────────────────────────────────────────

  describe('setExtraPermissions', () => {
    it('sets extra permissions after validating keys exist', async () => {
      usersRepository.findById.mockResolvedValue(makeUser());
      rolesRepository.findPermissionsByKeys.mockResolvedValue([
        { id: 'perm-1', key: 'users:read' },
      ]);

      await service.setExtraPermissions('tenant-1', 'actor-1', 'user-1', [
        'users:read',
      ]);

      expect(usersRepository.setPermissions).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        ['perm-1'],
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'auth.permissions.changed',
        { tenantId: 'tenant-1', userId: 'user-1' },
      );
    });

    it('throws BadRequestException for unknown permission keys', async () => {
      usersRepository.findById.mockResolvedValue(makeUser());
      rolesRepository.findPermissionsByKeys.mockResolvedValue([]); // found 0, requested 1

      await expect(
        service.setExtraPermissions('tenant-1', 'actor-1', 'user-1', [
          'invalid:key',
        ]),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('setVisibleBranches', () => {
    const withBranches = () =>
      makeUser({ visibleBranches: [{ branchId: 'b1' }] });

    it('lets nobody widen their own branches', async () => {
      await expect(
        service.setVisibleBranches('tenant-1', 'user-1', 'user-1', ['b2']),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(usersRepository.setVisibleBranches).not.toHaveBeenCalled();
    });

    it('rejects a branch outside the company', async () => {
      usersRepository.findById.mockResolvedValue(withBranches());
      branchSources.countInTenant.mockResolvedValue(1);

      await expect(
        service.setVisibleBranches('tenant-1', 'actor-1', 'user-1', [
          'b1',
          'other-company',
        ]),
      ).rejects.toThrow('Alguna de las sucursales no existe');
      expect(branchSources.countInTenant).toHaveBeenCalledWith('tenant-1', [
        'b1',
        'other-company',
      ]);
    });

    it('checks only the added branches and logs the change', async () => {
      usersRepository.findById.mockResolvedValue(withBranches());
      branchSources.countInTenant.mockResolvedValue(2);

      await service.setVisibleBranches('tenant-1', 'actor-1', 'user-1', [
        'b1',
        'b2',
      ]);

      expect(policy.assertCanGrantBranches).toHaveBeenCalledWith('actor-1', [
        'b2',
      ]);
      expect(usersRepository.setVisibleBranches).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        ['b1', 'b2'],
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'auth.session.invalidate',
        {
          userId: 'user-1',
        },
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({
          action: 'user.branches_changed',
          before: { branchIds: ['b1'] },
          after: { branchIds: ['b1', 'b2'] },
        }),
      );
    });
  });
});
