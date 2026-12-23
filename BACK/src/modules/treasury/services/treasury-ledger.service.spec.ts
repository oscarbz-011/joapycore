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
      requireCashSession?: boolean;
      till?: Array<{
        id: string;
        accountId: string;
        account: { name: string; currency: string };
      } | null>;
      openInAccount?: { id: string } | null;
    } = {},
  ) => {
    const tills = [...(opts.till ?? [])];
    const sessions = {
      findOpenByUser: jest.fn(() =>
        Promise.resolve(tills.length > 1 ? tills.shift() : (tills[0] ?? null)),
      ),
      findOpenByAccount: jest
        .fn()
        .mockResolvedValue(opts.openInAccount ?? null),
      lockAccount: jest.fn().mockResolvedValue({}),
    };
    const settings = {
      find: jest.fn().mockResolvedValue({
        requireCashSession: opts.requireCashSession ?? false,
      }),
    };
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
      sessions,
      ledger: new TreasuryLedgerService(
        accounts as never,
        movements as never,
        sources as never,
        modules as never,
        sessions as never,
        settings as never,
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

describe('TreasuryLedgerService with the till required', () => {
  const till = (over: Record<string, unknown> = {}) => ({
    id: 'ses-1',
    accountId: 'till-1',
    account: { name: 'Caja 01', currency: 'PYG' },
    ...over,
  });
  const build = (opts: {
    till?: Array<ReturnType<typeof till> | null>;
    require?: boolean;
  }) => {
    const tills = [...(opts.till ?? [])];
    const sessions = {
      findOpenByUser: jest.fn(() =>
        Promise.resolve(tills.length > 1 ? tills.shift() : (tills[0] ?? null)),
      ),
      findOpenByAccount: jest.fn().mockResolvedValue(null),
      lockAccount: jest.fn().mockResolvedValue({}),
    };
    const movements = { create: jest.fn().mockResolvedValue({ id: 'mov-1' }) };
    const accounts = {
      findById: jest.fn().mockResolvedValue({
        id: 'bank-1',
        name: 'Banco',
        currency: 'PYG',
        isActive: true,
      }),
      findDefaultFor: jest.fn().mockResolvedValue({ accountId: 'bank-1' }),
      applyToBalance: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const ledger = new TreasuryLedgerService(
      accounts as never,
      movements as never,
      { baseCurrency: jest.fn().mockResolvedValue('PYG') } as never,
      { isActive: jest.fn().mockResolvedValue(true) } as never,
      sessions as never,
      {
        find: jest
          .fn()
          .mockResolvedValue(
            opts.require === false ? { requireCashSession: false } : null,
          ),
      } as never,
    );
    return { ledger, sessions, movements, accounts };
  };

  it('puts the cash in the cashier open till and tags the session', async () => {
    const { ledger, sessions, movements, accounts } = build({ till: [till()] });

    await expect(ledger.record(tx, 't-1', ENTRY)).resolves.toEqual({
      accountId: 'till-1',
      movementId: 'mov-1',
    });
    expect(sessions.lockAccount).toHaveBeenCalledWith(tx, 't-1', 'till-1');
    expect(accounts.findDefaultFor).not.toHaveBeenCalled();
    expect(movements.create).toHaveBeenCalledWith(
      tx,
      't-1',
      expect.objectContaining({ accountId: 'till-1', cashSessionId: 'ses-1' }),
    );
  });

  it('refuses cash when the cashier has no open till', async () => {
    const { ledger, movements } = build({ till: [null] });

    await expect(ledger.record(tx, 't-1', ENTRY)).rejects.toThrow(
      'Abrí tu caja para cobrar en efectivo',
    );
    expect(movements.create).not.toHaveBeenCalled();
  });

  it('refuses cash into an account that is not the cashier till', async () => {
    const { ledger } = build({ till: [till()] });

    await expect(
      ledger.record(tx, 't-1', { ...ENTRY, accountId: 'other' }),
    ).rejects.toThrow('solo puede entrar en tu caja abierta, Caja 01');
  });

  it('refuses when the till closed while collecting', async () => {
    const { ledger } = build({ till: [till(), null] });

    await expect(ledger.record(tx, 't-1', ENTRY)).rejects.toThrow(
      'Tu caja se cerró mientras cobrabas',
    );
  });

  it('does not ask for a till for transfers, payments out or when the company turned it off', async () => {
    for (const entry of [
      { ...ENTRY, paymentMethod: 'BANK_TRANSFER' as const },
      { ...ENTRY, direction: 'OUT' as const },
    ]) {
      const { ledger } = build({ till: [null] });
      await expect(ledger.record(tx, 't-1', entry)).resolves.toEqual({
        accountId: 'bank-1',
        movementId: 'mov-1',
      });
    }
    const off = build({ till: [null], require: false });
    await expect(off.ledger.record(tx, 't-1', ENTRY)).resolves.toEqual({
      accountId: 'bank-1',
      movementId: 'mov-1',
    });
  });

  it('records the card collection in the bank but in the cashier session', async () => {
    const { ledger, movements, sessions } = build({ till: [till()] });

    await expect(
      ledger.record(tx, 't-1', { ...ENTRY, paymentMethod: 'CARD' }),
    ).resolves.toEqual({ accountId: 'bank-1', movementId: 'mov-1' });
    expect(sessions.lockAccount).not.toHaveBeenCalled();
    expect(movements.create).toHaveBeenCalledWith(
      tx,
      't-1',
      expect.objectContaining({
        accountId: 'bank-1',
        paymentMethod: 'CARD',
        cashSessionId: 'ses-1',
      }),
    );
  });

  it('leaves out of any session what is paid out or collected without a till', async () => {
    const cases = [
      { entry: { ...ENTRY, paymentMethod: 'CARD' as const }, open: null },
      { entry: { ...ENTRY, direction: 'OUT' as const }, open: till() },
    ];
    for (const { entry, open } of cases) {
      const { ledger, movements } = build({ till: [open] });
      await ledger.record(tx, 't-1', entry);
      expect(movements.create).toHaveBeenCalledWith(
        tx,
        't-1',
        expect.objectContaining({ cashSessionId: null }),
      );
    }
  });
});
