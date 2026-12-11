import { UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LedgerEntry } from '../../../common/contracts/treasury-ledger.contract';
import { TreasuryLedgerService } from './treasury-ledger.service';

const tx = {} as Prisma.TransactionClient;

const ENTRY: LedgerEntry = {
  direction: 'IN',
  amount: 150000.4,
  paymentMethod: 'CASH',
  branchId: 'br-1',
  date: new Date('2026-12-11T15:00:00Z'),
  sourceType: 'PAYMENT_RECORD',
  sourceId: 'pay-1',
  userId: 'user-1',
};

const account = (over: Record<string, unknown> = {}) => ({
  id: 'acc-1',
  name: 'Caja Casa Matriz',
  currency: 'PYG',
  isActive: true,
  ...over,
});

describe('TreasuryLedgerService', () => {
  const setup = (
    opts: {
      active?: boolean;
      fallback?: { accountId: string } | null;
      accounts?: Record<string, ReturnType<typeof account> | null>;
    } = {},
  ) => {
    const accounts = {
      findById: jest.fn((_t: string, id: string) =>
        Promise.resolve(opts.accounts?.[id] ?? null),
      ),
      findDefaultFor: jest
        .fn()
        .mockResolvedValue(
          opts.fallback === undefined ? { accountId: 'acc-1' } : opts.fallback,
        ),
      applyToBalance: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const movements = {
      create: jest.fn().mockResolvedValue({ id: 'mov-1' }),
    };
    const sources = { baseCurrency: jest.fn().mockResolvedValue('PYG') };
    const modules = {
      isActive: jest.fn().mockResolvedValue(opts.active ?? true),
    };
    return {
      accounts,
      movements,
      modules,
      ledger: new TreasuryLedgerService(
        accounts as never,
        movements as never,
        sources as never,
        modules as never,
      ),
    };
  };

  it('does nothing when the company has no Tesorería', async () => {
    const { ledger, movements, modules } = setup({ active: false });

    await expect(ledger.record(tx, 't-1', ENTRY)).resolves.toBeNull();
    expect(modules.isActive).toHaveBeenCalledWith('t-1', 'treasury');
    expect(movements.create).not.toHaveBeenCalled();
  });

  it('records a collection in the default account of the method and branch', async () => {
    const { ledger, accounts, movements } = setup({
      accounts: { 'acc-1': account() },
    });

    await expect(ledger.record(tx, 't-1', ENTRY)).resolves.toEqual({
      accountId: 'acc-1',
      movementId: 'mov-1',
    });
    expect(accounts.findDefaultFor).toHaveBeenCalledWith(
      't-1',
      'CASH',
      'br-1',
      tx,
    );
    const data = movements.create.mock.calls[0][2];
    expect(data).toMatchObject({
      accountId: 'acc-1',
      direction: 'IN',
      sourceType: 'PAYMENT_RECORD',
      sourceId: 'pay-1',
      createdById: 'user-1',
    });
    // Guaraníes sin decimales; la fecha valor es el día calendario.
    expect(data.amount.toString()).toBe('150000');
    expect(data.baseAmount.toString()).toBe('150000');
    expect(data.valueDate.toISOString()).toBe('2026-12-11T00:00:00.000Z');
    expect(accounts.applyToBalance.mock.calls[0][3].toString()).toBe('150000');
  });

  it('takes a payment out of the balance', async () => {
    const { ledger, accounts } = setup({ accounts: { 'acc-1': account() } });

    await ledger.record(tx, 't-1', { ...ENTRY, direction: 'OUT' });

    expect(accounts.applyToBalance.mock.calls[0][3].toString()).toBe('-150000');
  });

  it('uses the account the user chose instead of the default', async () => {
    const { ledger, accounts } = setup({
      accounts: { 'acc-2': account({ id: 'acc-2' }) },
    });

    await expect(
      ledger.record(tx, 't-1', { ...ENTRY, accountId: 'acc-2' }),
    ).resolves.toMatchObject({ accountId: 'acc-2' });
    expect(accounts.findDefaultFor).not.toHaveBeenCalled();
  });

  it('blocks the collection when there is no account for the method', async () => {
    const { ledger, movements } = setup({ fallback: null });

    await expect(ledger.record(tx, 't-1', ENTRY)).rejects.toThrow(
      'No hay una cuenta de Tesorería para cobrar en efectivo',
    );
    expect(movements.create).not.toHaveBeenCalled();
  });

  it('rejects an inactive account, one of another company or in another currency', async () => {
    await expect(
      setup({
        accounts: { 'acc-1': account({ isActive: false }) },
      }).ledger.record(tx, 't-1', { ...ENTRY, accountId: 'acc-1' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    await expect(
      setup({ accounts: {} }).ledger.record(tx, 't-1', {
        ...ENTRY,
        accountId: 'acc-9',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    await expect(
      setup({
        accounts: { 'acc-1': account({ currency: 'USD' }) },
      }).ledger.record(tx, 't-1', { ...ENTRY, accountId: 'acc-1' }),
    ).rejects.toThrow('es en USD');
  });

  describe('assertTillAccount', () => {
    const till = (over: Record<string, unknown> = {}) =>
      account({ type: 'CASH', branchId: 'br-1', ...over });

    it('accepts a cash account of the branch or of no branch', async () => {
      await expect(
        setup({ accounts: { 'acc-1': till() } }).ledger.assertTillAccount(
          't-1',
          'acc-1',
          'br-1',
        ),
      ).resolves.toBeUndefined();
      await expect(
        setup({
          accounts: { 'acc-1': till({ branchId: null }) },
        }).ledger.assertTillAccount('t-1', 'acc-1', 'br-1'),
      ).resolves.toBeUndefined();
    });

    it('rejects a bank account, one of another branch, inactive or missing', async () => {
      const check = (acc: ReturnType<typeof account> | null) =>
        setup({ accounts: { 'acc-1': acc } }).ledger.assertTillAccount(
          't-1',
          'acc-1',
          'br-1',
        );

      await expect(check(till({ type: 'BANK' }))).rejects.toThrow(
        'cuenta de efectivo',
      );
      await expect(check(till({ branchId: 'br-2' }))).rejects.toThrow(
        'otra sucursal',
      );
      await expect(check(till({ isActive: false }))).rejects.toThrow(
        'no existe o está inactiva',
      );
      await expect(check(null)).rejects.toThrow('no existe o está inactiva');
      await expect(check(till({ currency: 'USD' }))).rejects.toThrow(
        'es en USD',
      );
    });
  });

  it('ignores a zero amount', async () => {
    const { ledger, movements } = setup({ accounts: { 'acc-1': account() } });

    await expect(
      ledger.record(tx, 't-1', { ...ENTRY, amount: 0 }),
    ).resolves.toBeNull();
    expect(movements.create).not.toHaveBeenCalled();
  });
});
