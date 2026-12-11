import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { UserAccounts } from '../../common/contracts/user-accounts.contract';
import { UsersRepository } from '../repositories/users.repository';
import { AccountPolicy } from './account-policy';

const OWNER_MESSAGE = 'La cuenta del Owner no se puede desactivar';

@Injectable()
export class UserAccountsService implements UserAccounts {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly policy: AccountPolicy,
  ) {}

  async deactivate(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string | null,
    userId: string,
  ) {
    if (actorId) {
      await this.assertCanDeactivate(actorId, userId);
    } else {
      await this.policy.assertNotOwner(userId, OWNER_MESSAGE);
    }
    await this.usersRepository.update(
      tenantId,
      userId,
      { status: 'INACTIVE', sessionsValidAfter: new Date() },
      tx,
    );
  }

  async assertCanDeactivate(actorId: string, userId: string) {
    this.policy.assertNotSelf(
      actorId,
      userId,
      'No podés desactivar tu propia cuenta',
    );
    await this.policy.assertNotOwner(userId, OWNER_MESSAGE);
  }

  async setBranch(tenantId: string, userId: string, branchId: string | null) {
    await this.usersRepository.update(tenantId, userId, { branchId });
  }
}
