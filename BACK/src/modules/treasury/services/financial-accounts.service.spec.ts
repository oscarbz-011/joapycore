import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FinancialAccountsService } from './financial-accounts.service';

const pyg = {
  id: 'acc-pyg',
  name: 'Banco Gs',
  currency: 'PYG',
  isActive: true,
};
const usd = {
  id: 'acc-usd',
  name: 'Banco US$',
  currency: 'USD',
  isActive: true,
};

describe('FinancialAccountsService', () => {
  const setup = (
    opts: {
      enabled?: string[];
      rates?: Record<string, number>;
      found?: unknown[];
      account?: unknown;
      defaults?: number;
      clash?: { id: string; branch: { id: string; name: string } | null };
    } = {},
  ) => {
    const tx = {};
    const prisma = {
      $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)),
    };
    const accounts = {
      create: jest.fn((_t: string, data: object) =>
        Promise.resolve({ id: 'acc-new', ...data }),
      ),
      findById: jest
        .fn()
        .mockResolvedValue(
          opts.account === undefined ? { ...pyg, id: 'acc-new' } : opts.account,
        ),
      findManyById: jest.fn().mockResolvedValue(opts.found ?? [pyg, usd]),
      countDefaultsOf: jest.fn().mockResolvedValue(opts.defaults ?? 0),
      update: jest.fn().mockResolvedValue({ id: 'acc-new' }),
      findNameClash: jest.fn().mockResolvedValue(opts.clash ?? null),
    };
    const rates = {
      findEffective: jest.fn((_t: string, currency: string) => {
        const rate = opts.rates?.[currency];
        return Promise.resolve(
          rate === undefined ? null : { rate: new Prisma.Decimal(rate) },
        );
      }),
    };
    const settings = {
      find: jest
        .fn()
        .mockResolvedValue({ enabledCurrencies: opts.enabled ?? ['USD'] }),
    };
    const sources = {
      baseCurrency: jest.fn().mockResolvedValue('PYG'),
      findBranch: jest.fn().mockResolvedValue({ id: 'br-1' }),
    };
    const ledger = { post: jest.fn().mockResolvedValue({ id: 'mov-1' }) };
    const events = { emit: jest.fn() };
    const service = new FinancialAccountsService(
      prisma as never,
      accounts as never,
      {} as never,
      rates as never,
      settings as never,
      sources as never,
      ledger as never,
      events as never,
    );
    return { service, accounts, ledger, events };
  };

  const posted = (ledger: { post: jest.Mock }, call = 0) =>
    ledger.post.mock.calls[call][2] as {
      accountId: string;
      direction: string;
      amount: Prisma.Decimal;
      exchangeRate: Prisma.Decimal;
      baseAmount: Prisma.Decimal;
      sourceType: string;
    };

  describe('create', () => {
    const DTO = {
      name: ' Banco Casa Matriz ',
      type: 'BANK' as const,
      currency: 'PYG',
      openingDate: '2026-12-01',
    };

    it('starts the account with its opening balance as a movement', async () => {
      const { service, accounts, ledger, events } = setup();

      await service.create('t-1', 'user-1', { ...DTO, openingBalance: 500000 });

      expect(accounts.create.mock.calls[0][1]).toMatchObject({
        name: 'Banco Casa Matriz',
        currency: 'PYG',
      });
      const opening = posted(ledger);
      expect(opening).toMatchObject({
        accountId: 'acc-new',
        direction: 'IN',
        sourceType: 'OPENING',
      });
      expect(opening.amount.toString()).toBe('500000');
      expect(opening.baseAmount.toString()).toBe('500000');
      expect(events.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({ action: 'treasury.account.created' }),
      );
    });

    it('records an overdrawn opening balance as money out', async () => {
      const { service, ledger } = setup();

      await service.create('t-1', 'user-1', { ...DTO, openingBalance: -2000 });

      expect(posted(ledger).direction).toBe('OUT');
      expect(posted(ledger).amount.toString()).toBe('2000');
    });

    it('creates a till without balance: its fund comes in when it opens', async () => {
      const { service, accounts, ledger } = setup();

      await expect(
        service.create('t-1', 'user-1', {
          ...DTO,
          type: 'CASH',
          openingBalance: 500000,
        }),
      ).rejects.toThrow('sin saldo');
      expect(accounts.create).not.toHaveBeenCalled();
      expect(ledger.post).not.toHaveBeenCalled();
    });

    it('creates an account without opening balance without movements', async () => {
      const { service, ledger } = setup();

      await service.create('t-1', 'user-1', DTO);

      expect(ledger.post).not.toHaveBeenCalled();
    });

    it('values a foreign opening balance at the rate of that day', async () => {
      const { service, ledger } = setup({ rates: { USD: 7300 } });

      await service.create('t-1', 'user-1', {
        ...DTO,
        currency: 'USD',
        openingBalance: 1000.555,
      });

      expect(posted(ledger).amount.toString()).toBe('1000.56');
      expect(posted(ledger).baseAmount.toString()).toBe('7304088');
    });

    it('asks for the rate when there is none for the opening date', async () => {
      const { service } = setup();

      await expect(
        service.create('t-1', 'user-1', {
          ...DTO,
          currency: 'USD',
          openingBalance: 10,
        }),
      ).rejects.toThrow('Falta la cotización de USD al 01/12/26');
    });

    it('only accepts the base currency or an enabled one', async () => {
      await expect(
        setup({ enabled: [] }).service.create('t-1', 'user-1', {
          ...DTO,
          currency: 'USD',
        }),
      ).rejects.toThrow('La moneda USD no está habilitada');
    });

    it('repeats a name only in another branch', async () => {
      const { service, accounts } = setup();

      await service.create('t-1', 'user-1', { ...DTO, branchId: 'br-1' });

      expect(accounts.findNameClash).toHaveBeenCalledWith(
        't-1',
        'Banco Casa Matriz',
        'br-1',
        undefined,
      );
      expect(accounts.create).toHaveBeenCalled();
    });

    it('names the branch that already has that name', async () => {
      const { service, accounts } = setup({
        clash: { id: 'acc-2', branch: { id: 'br-1', name: 'Casa Matriz' } },
      });

      await expect(
        service.create('t-1', 'user-1', { ...DTO, branchId: 'br-1' }),
      ).rejects.toThrow('Ya hay una cuenta con ese nombre en Casa Matriz');
      expect(accounts.create).not.toHaveBeenCalled();
    });

    it('does not repeat the name of an account for all branches', async () => {
      const { service } = setup({ clash: { id: 'acc-2', branch: null } });

      await expect(service.create('t-1', 'user-1', DTO)).rejects.toThrow(
        'Ya hay una cuenta con ese nombre para todas las sucursales',
      );
    });

    it('explains a repeated name', async () => {
      const { service, accounts } = setup();
      accounts.create.mockRejectedValue({ code: 'P2002' });

      await expect(service.create('t-1', 'user-1', DTO)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('update', () => {
    it('does not deactivate an account used as default', async () => {
      const { service, accounts } = setup({ defaults: 1 });

      await expect(
        service.update('t-1', 'user-1', 'acc-new', { isActive: false }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(accounts.update).not.toHaveBeenCalled();
    });

    it('checks the name against the branch the account ends up in', async () => {
      const { service, accounts } = setup({
        account: { ...pyg, id: 'acc-new', name: 'Caja 1', branchId: 'br-1' },
      });

      await service.update('t-1', 'user-1', 'acc-new', { branchId: null });

      expect(accounts.findNameClash).toHaveBeenCalledWith(
        't-1',
        'Caja 1',
        null,
        'acc-new',
      );
    });

    it('does not check the name when only the bank changes', async () => {
      const { service, accounts } = setup();

      await service.update('t-1', 'user-1', 'acc-new', {
        bankName: 'Banco Atlas',
      });

      expect(accounts.findNameClash).not.toHaveBeenCalled();
    });

    it('does not find an account of another company', async () => {
      await expect(
        setup({ account: null }).service.update('t-2', 'user-1', 'acc-new', {
          name: 'X',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('transfer', () => {
    const DTO = {
      fromAccountId: 'acc-usd',
      toAccountId: 'acc-pyg',
      amount: 100,
      date: '2026-12-11',
    };

    it('moves the same amount between accounts of the same currency', async () => {
      const other = { ...pyg, id: 'acc-pyg-2' };
      const { service, ledger } = setup({ found: [pyg, other] });

      const result = await service.transfer('t-1', 'user-1', {
        ...DTO,
        fromAccountId: 'acc-pyg',
        toAccountId: 'acc-pyg-2',
        amount: 300000,
      });

      expect(posted(ledger, 0)).toMatchObject({
        accountId: 'acc-pyg',
        direction: 'OUT',
        sourceType: 'TRANSFER',
      });
      expect(posted(ledger, 1)).toMatchObject({
        accountId: 'acc-pyg-2',
        direction: 'IN',
      });
      expect(result.toAmount).toBe('300000');
      expect(result.exchangeDifference).toBe('0');
    });

    it('converts with the rates of the day', async () => {
      const { service, ledger } = setup({ rates: { USD: 7300 } });

      const result = await service.transfer('t-1', 'user-1', DTO);

      expect(result.toAmount).toBe('730000');
      expect(posted(ledger, 0).baseAmount.toString()).toBe('730000');
      expect(posted(ledger, 0).exchangeRate.toString()).toBe('7300');
    });

    it('records the exchange difference when the bank paid another amount', async () => {
      const { service, ledger } = setup({ rates: { USD: 7300 } });

      const result = await service.transfer('t-1', 'user-1', {
        ...DTO,
        toAmount: 725000,
      });

      expect(posted(ledger, 1).amount.toString()).toBe('725000');
      expect(result.exchangeDifference).toBe('-5000');
    });

    it('needs both accounts active and different', async () => {
      await expect(
        setup().service.transfer('t-1', 'user-1', {
          ...DTO,
          toAccountId: 'acc-usd',
        }),
      ).rejects.toThrow('Elegí dos cuentas distintas');
      await expect(
        setup({ found: [usd] }).service.transfer('t-1', 'user-1', DTO),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  describe('adjust', () => {
    it('records the adjustment with its reason', async () => {
      const { service, ledger } = setup({ account: pyg });

      await service.adjust('t-1', 'user-1', {
        accountId: 'acc-pyg',
        direction: 'OUT',
        amount: 5000,
        date: '2026-12-11',
        reason: ' Faltante de arqueo ',
      });

      expect(posted(ledger)).toMatchObject({
        accountId: 'acc-pyg',
        direction: 'OUT',
        sourceType: 'ADJUSTMENT',
        description: 'Faltante de arqueo',
      });
    });

    it('does not adjust an inactive account', async () => {
      await expect(
        setup({ account: { ...pyg, isActive: false } }).service.adjust(
          't-1',
          'user-1',
          {
            accountId: 'acc-pyg',
            direction: 'IN',
            amount: 1,
            date: '2026-12-11',
            reason: 'Sobrante',
          },
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });
});
