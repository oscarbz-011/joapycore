import { Logger } from '@nestjs/common';
import { TreasuryBalanceCheckScheduler } from './treasury-balance-check.scheduler';

describe('TreasuryBalanceCheckScheduler', () => {
  it('reports every account whose balance is not the sum of its movements', async () => {
    const movements = {
      findBalanceMismatches: jest
        .fn()
        .mockResolvedValue([
          { tenantId: 't-1', accountId: 'acc-1', balance: '100', ledger: '90' },
        ]),
    };
    const error = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    const result = await new TreasuryBalanceCheckScheduler(
      movements as never,
    ).check();

    expect(result).toEqual({ mismatches: 1 });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('acc-1'));
    error.mockRestore();
  });

  it('stays quiet when every balance matches', async () => {
    const movements = {
      findBalanceMismatches: jest.fn().mockResolvedValue([]),
    };

    await expect(
      new TreasuryBalanceCheckScheduler(movements as never).check(),
    ).resolves.toEqual({ mismatches: 0 });
  });
});
