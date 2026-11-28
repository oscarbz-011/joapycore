import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PositionsService } from './positions.service';

describe('PositionsService', () => {
  let repository: {
    findAll: jest.Mock;
    findById: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
  };
  let accounts: { assertCanGrantRole: jest.Mock };
  let service: PositionsService;

  beforeEach(() => {
    repository = {
      findAll: jest.fn(),
      findById: jest.fn().mockResolvedValue({ id: 'pos-1', roleId: 'role-1' }),
      create: jest.fn(),
      update: jest.fn(),
    };
    accounts = { assertCanGrantRole: jest.fn().mockResolvedValue(undefined) };
    service = new PositionsService(repository as never, accounts as never);
  });

  const refuse = () =>
    accounts.assertCanGrantRole.mockRejectedValue(new ForbiddenException());

  it('creates a position with a role the actor can grant', async () => {
    await service.create('tenant-1', 'actor-1', {
      name: 'Vendedor',
      roleId: 'role-1',
    });

    expect(accounts.assertCanGrantRole).toHaveBeenCalledWith(
      'tenant-1',
      'actor-1',
      'role-1',
    );
    expect(repository.create).toHaveBeenCalled();
  });

  it('rejects a role the actor cannot grant', async () => {
    refuse();

    await expect(
      service.create('tenant-1', 'actor-1', {
        name: 'Gerente',
        roleId: 'role-2',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.update('tenant-1', 'actor-1', 'pos-1', { roleId: 'role-2' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('edits the rest of a position without touching its role', async () => {
    refuse();

    await service.update('tenant-1', 'actor-1', 'pos-1', {
      name: 'Vendedor senior',
      roleId: 'role-1',
    });
    await service.update('tenant-1', 'actor-1', 'pos-1', { roleId: null });

    expect(repository.update).toHaveBeenCalledTimes(2);
    expect(accounts.assertCanGrantRole).not.toHaveBeenCalled();
  });

  it('does not find a position of another company', async () => {
    repository.findById.mockResolvedValue(null);

    await expect(
      service.update('tenant-2', 'actor-1', 'pos-1', { name: 'X' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.findById).toHaveBeenCalledWith('tenant-2', 'pos-1');
  });
});
