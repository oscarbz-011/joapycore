import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import type {
  NewUserAccount,
  UserAccounts,
} from '../../common/contracts/user-accounts.contract';
import {
  buildTempPasswordExpiry,
  encryptTempPassword,
  generateTempPassword,
} from '../../common/utils/temp-password.util';
import {
  buildUsernameBase,
  resolveUsername,
} from '../../common/utils/username.util';
import { UsersRepository } from '../repositories/users.repository';
import { AccountPolicy } from './account-policy';

const SALT_ROUNDS = 10;

@Injectable()
export class UserAccountsService implements UserAccounts {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly policy: AccountPolicy,
  ) {}

  async createWithTempPassword(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    account: NewUserAccount,
  ) {
    if (await this.usersRepository.findByEmail(account.email, tx)) {
      throw new ConflictException('El email ya está en uso');
    }
    const roleId =
      account.roleId &&
      (await this.policy.canGrantRole(tenantId, actorId, account.roleId))
        ? account.roleId
        : null;
    const base = buildUsernameBase(account.firstName, account.lastName);
    const taken = await this.usersRepository.findUsernamesStartingWith(base);
    const temp = await this.newTempPassword();
    const user = await this.usersRepository.create(
      tenantId,
      {
        email: account.email,
        username: resolveUsername(base, taken),
        firstName: account.firstName,
        lastName: account.lastName,
        branchId: account.branchId ?? undefined,
        mustChangePassword: true,
        ...temp.fields,
      },
      tx,
    );
    if (roleId) {
      await this.usersRepository.attachRole(tenantId, user.id, roleId, tx);
    }
    return {
      userId: user.id,
      tempPassword: temp.plain,
      rolePending: Boolean(account.roleId) && !roleId,
    };
  }

  async resetTempPassword(tenantId: string, actorId: string, userId: string) {
    this.policy.assertNotSelf(
      actorId,
      userId,
      'Cambiá tu propia contraseña desde tu perfil',
    );
    await this.policy.assertCanManage(tenantId, actorId, userId);
    const temp = await this.newTempPassword();
    await this.usersRepository.update(tenantId, userId, {
      ...temp.fields,
      mustChangePassword: true,
      sessionsValidAfter: new Date(),
    });
    return { tempPassword: temp.plain };
  }

  async deactivate(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    userId: string,
  ) {
    this.policy.assertNotSelf(
      actorId,
      userId,
      'No podés desactivar tu propia cuenta',
    );
    await this.policy.assertNotOwner(
      userId,
      'La cuenta del Owner no se puede desactivar',
    );
    await this.usersRepository.update(
      tenantId,
      userId,
      { status: 'INACTIVE', sessionsValidAfter: new Date() },
      tx,
    );
  }

  assertCanGrantRole(tenantId: string, actorId: string, roleId: string) {
    return this.policy.assertCanGrantRole(tenantId, actorId, roleId);
  }

  async setBranch(tenantId: string, userId: string, branchId: string | null) {
    await this.usersRepository.update(tenantId, userId, { branchId });
  }

  async findByEmail(email: string) {
    const user = await this.usersRepository.findByEmail(email);
    return user ? { id: user.id, tenantId: user.tenantId } : null;
  }

  private async newTempPassword() {
    const plain = generateTempPassword();
    return {
      plain,
      fields: {
        passwordHash: await bcrypt.hash(plain, SALT_ROUNDS),
        tempPasswordEncrypted: encryptTempPassword(plain),
        tempPasswordExpiresAt: buildTempPasswordExpiry(),
      },
    };
  }
}
