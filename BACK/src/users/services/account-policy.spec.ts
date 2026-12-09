import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PERMISSIONS } from '../../common/constants/permissions.constant';
import { AccountPolicy } from './account-policy';

const access = (permissions: string[], isOwner = false) => ({
  roles: [],
  permissions,
  isOwner,
});

const role = (permissions: string[], isSystem = false) => ({
  id: 'role-1',
  isSystem,
  rolePermissions: permissions.map((key) => ({ permission: { key } })),
});

describe('AccountPolicy', () => {
  const people: Record<string, ReturnType<typeof access>> = {
    owner: access([...PERMISSIONS], true),
    admin: access(['users:read', 'users:update', 'sales:read']),
    seller: access(['sales:read']),
    accountant: access(['sales:read', 'reports:read']),
    ownSeller: access(['sales:read:own']),
    zoneAdmin: access(['users:update', 'sales:read:branch']),
  };
  let users: { findById: jest.Mock; findVisibleBranchIds: jest.Mock };
  let roles: { findManyByIds: jest.Mock };
  let policy: AccountPolicy;

  beforeEach(() => {
    users = {
      findById: jest.fn((tenantId: string, id: string) =>
        Promise.resolve(tenantId === 'tenant-1' && people[id] ? { id } : null),
      ),
      findVisibleBranchIds: jest.fn().mockResolvedValue(['b1', 'b2']),
    };
    roles = { findManyByIds: jest.fn() };
    policy = new AccountPolicy(
      { resolve: (id: string) => Promise.resolve(people[id]) } as never,
      users as never,
      roles as never,
    );
  });

  describe('narrower read scopes', () => {
    it('counts seeing everything as covering seeing only one’s own', async () => {
      await expect(
        policy.assertCanManage('tenant-1', 'admin', 'ownSeller'),
      ).resolves.toEqual({ id: 'ownSeller' });
      await expect(
        policy.assertCanGrant('admin', ['sales:read:branch', 'sales:read:own']),
      ).resolves.toBeUndefined();
    });

    it('does not let a narrower scope grant a wider one', async () => {
      await expect(
        policy.assertCanGrant('zoneAdmin', ['sales:read']),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('assertCanGrantBranches', () => {
    it('lets who sees everything give any branch', async () => {
      await expect(
        policy.assertCanGrantBranches('admin', ['b9']),
      ).resolves.toBeUndefined();
      expect(users.findVisibleBranchIds).not.toHaveBeenCalled();
    });

    it('limits who sees only some branches to those', async () => {
      await expect(
        policy.assertCanGrantBranches('zoneAdmin', ['b2']),
      ).resolves.toBeUndefined();
      await expect(
        policy.assertCanGrantBranches('zoneAdmin', ['b2', 'b9']),
      ).rejects.toThrow('No podés dar acceso a sucursales que vos no ves');
    });
  });

  describe('assertCanManage', () => {
    it('lets someone manage an account with a subset of their permissions', async () => {
      await expect(
        policy.assertCanManage('tenant-1', 'admin', 'seller'),
      ).resolves.toEqual({ id: 'seller' });
    });

    it('rejects an account with a permission the actor lacks', async () => {
      await expect(
        policy.assertCanManage('tenant-1', 'admin', 'accountant'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('keeps the Owner account out of reach of everyone else', async () => {
      await expect(
        policy.assertCanManage('tenant-1', 'admin', 'owner'),
      ).rejects.toThrow('Solo el Owner puede modificar la cuenta del Owner');
    });

    it('protects the Owner even from someone holding every permission', async () => {
      people.everything = access([...PERMISSIONS]);

      await expect(
        policy.assertCanManage('tenant-1', 'everything', 'owner'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lets the Owner manage anyone and their own account', async () => {
      await expect(
        policy.assertCanManage('tenant-1', 'owner', 'accountant'),
      ).resolves.toBeDefined();
      await expect(
        policy.assertCanManage('tenant-1', 'owner', 'owner'),
      ).resolves.toBeDefined();
    });

    it('does not see accounts of another company', async () => {
      await expect(
        policy.assertCanManage('tenant-2', 'owner', 'seller'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(users.findById).toHaveBeenCalledWith('tenant-2', 'seller');
    });
  });

  describe('assertCanGrant', () => {
    it('only grants permissions the actor holds', async () => {
      await expect(
        policy.assertCanGrant('admin', ['sales:read']),
      ).resolves.toBeUndefined();
      await expect(
        policy.assertCanGrant('admin', ['sales:read', 'roles:manage']),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lets the Owner grant everything', async () => {
      await expect(
        policy.assertCanGrant('owner', [...PERMISSIONS]),
      ).resolves.toBeUndefined();
    });

    it('ignores keys that left the catalog: they enable nothing', async () => {
      await expect(
        policy.assertCanGrant('admin', ['retired:permission']),
      ).resolves.toBeUndefined();
    });
  });

  describe('roles', () => {
    it('never edits a system role, not even the Owner', async () => {
      await expect(
        policy.assertCanEditRole('owner', role([], true)),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects editing a role with permissions the actor lacks', async () => {
      await expect(
        policy.assertCanEditRole('admin', role(['sales:read'])),
      ).resolves.toBeUndefined();
      await expect(
        policy.assertCanEditRole('admin', role(['roles:manage'])),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects granting a role of another company', async () => {
      roles.findManyByIds.mockResolvedValue([role([])]);

      await expect(
        policy.assertCanGrantRoles('tenant-1', 'owner', ['role-1', 'foreign']),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(roles.findManyByIds).toHaveBeenCalledWith('tenant-1', [
        'role-1',
        'foreign',
      ]);
    });

    it('never grants the Owner role', async () => {
      roles.findManyByIds.mockResolvedValue([role([], true)]);

      await expect(
        policy.assertCanGrantRoles('tenant-1', 'owner', ['role-1']),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('grants a role only when the actor holds all of it', async () => {
      const manager = role(['sales:read', 'reports:read']);
      roles.findManyByIds.mockResolvedValue([manager]);

      await expect(
        policy.assertCanGrantRoles('tenant-1', 'admin', ['role-1']),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        policy.assertCanGrantRoles('tenant-1', 'accountant', ['role-1']),
      ).resolves.toEqual([manager]);
    });
  });

  it('blocks acting on oneself and on the Owner when asked to', async () => {
    expect(() => policy.assertNotSelf('admin', 'admin', 'no')).toThrow('no');
    expect(() => policy.assertNotSelf('admin', 'seller', 'no')).not.toThrow();
    await expect(policy.assertNotOwner('owner', 'no')).rejects.toThrow('no');
    await expect(
      policy.assertNotOwner('seller', 'no'),
    ).resolves.toBeUndefined();
  });
});
