import { ForbiddenException } from '@nestjs/common';
import { UserAccountsService } from './user-accounts.service';

describe('UserAccountsService', () => {
  const tx = {} as never;
  let users: { update: jest.Mock };
  let policy: { assertNotSelf: jest.Mock; assertNotOwner: jest.Mock };
  let service: UserAccountsService;

  beforeEach(() => {
    users = { update: jest.fn().mockResolvedValue(1) };
    policy = { assertNotSelf: jest.fn(), assertNotOwner: jest.fn() };
    service = new UserAccountsService(users as never, policy as never);
  });

  it('deactivates within the tenant and the caller transaction', async () => {
    await service.deactivate(tx, 'tenant-1', 'actor-1', 'user-1');

    expect(users.update).toHaveBeenCalledWith(
      'tenant-1',
      'user-1',
      { status: 'INACTIVE', sessionsValidAfter: expect.any(Date) },
      tx,
    );
  });

  it('does not deactivate the Owner or oneself', async () => {
    policy.assertNotOwner.mockRejectedValueOnce(new ForbiddenException());
    await expect(
      service.deactivate(tx, 'tenant-1', 'actor-1', 'owner'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    policy.assertNotSelf.mockImplementationOnce(() => {
      throw new ForbiddenException();
    });
    await expect(
      service.deactivate(tx, 'tenant-1', 'actor-1', 'actor-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(users.update).not.toHaveBeenCalled();
  });

  it('moves the user to another branch or none', async () => {
    await service.setBranch('tenant-1', 'user-1', null);

    expect(users.update).toHaveBeenCalledWith('tenant-1', 'user-1', {
      branchId: null,
    });
  });
});
