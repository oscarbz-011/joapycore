import { NotFoundException } from '@nestjs/common';
import { PositionsService } from './positions.service';

describe('PositionsService', () => {
  const repository = {
    findAll: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const service = new PositionsService(repository as never);

  beforeEach(() => jest.resetAllMocks());

  it('edits a position of the company', async () => {
    repository.findById.mockResolvedValue({ id: 'pos-1' });

    await service.update('tenant-1', 'pos-1', { name: 'Vendedor senior' });

    expect(repository.update).toHaveBeenCalledWith('tenant-1', 'pos-1', {
      name: 'Vendedor senior',
    });
  });

  it('does not find a position of another company', async () => {
    repository.findById.mockResolvedValue(null);

    await expect(
      service.update('tenant-2', 'pos-1', { name: 'X' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.findById).toHaveBeenCalledWith('tenant-2', 'pos-1');
    expect(repository.update).not.toHaveBeenCalled();
  });
});
