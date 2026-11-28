import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  NewUserAccount,
  TempPasswordDelivery,
  UserAccounts,
} from '../../common/contracts/user-accounts.contract';
import {
  buildUsernameBase,
  resolveUsername,
} from '../../common/utils/username.util';
import { UsersRepository } from '../repositories/users.repository';
import { AccountMailer } from './account-mailer';
import { AccountPolicy } from './account-policy';
import { newTempPassword } from './temp-password';

@Injectable()
export class UserAccountsService implements UserAccounts {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly policy: AccountPolicy,
    private readonly mailer: AccountMailer,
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
    const temp = await newTempPassword();
    const user = await this.usersRepository.create(
      tenantId,
      {
        email: account.email,
        username: resolveUsername(base, taken),
        firstName: account.firstName,
        lastName: account.lastName,
        branchId: account.branchId ?? undefined,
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
    const temp = await newTempPassword();
    await this.usersRepository.update(tenantId, userId, {
      ...temp.fields,
      sessionsValidAfter: new Date(),
    });
    return { tempPassword: temp.plain };
  }

  async sendTempPassword(
    tenantId: string,
    userId: string,
    tempPassword: string,
    reason: 'created' | 'reset',
  ): Promise<TempPasswordDelivery> {
    const user = await this.usersRepository.findById(tenantId, userId);
    if (!user) return 'FAILED';
    return this.mailer.sendTempPassword(tenantId, user, tempPassword, reason);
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
}
