import { UnprocessableEntityException } from '@nestjs/common';
import { TreasuryConfigService } from './treasury-config.service';

const account = (over: Record<string, unknown> = {}) => ({
  id: 'acc-1',
  currency: 'PYG',
  isActive: true,
  branchId: null,
  ...over,
});

describe('TreasuryConfigService', () => {
  const setup = (
    opts: {
      enabled?: string[];
      activeIn?: number;
      account?: unknown;
      payable?: { id: string }[];
      fallback?: { accountId: string } | null;
      requireCash?: boolean;
      openTill?: { id: string; accountId: string } | null;
    } = {},
  ) => {
    const settings = {
      find: jest.fn().mockResolvedValue({
        enabledCurrencies: opts.enabled ?? ['USD'],
        requireCashSession: opts.requireCash ?? false,
      }),
      saveCurrencies: jest.fn().mockResolvedValue({}),
    };
    const rates = {
      upsert: jest.fn().mockResolvedValue({ id: 'rate-1' }),
      findEffective: jest.fn().mockResolvedValue(null),
    };
    const accounts = {
      countActiveIn: jest.fn().mockResolvedValue(opts.activeIn ?? 0),
      findById: jest
        .fn()
        .mockResolvedValue(
          opts.account === undefined ? account() : opts.account,
        ),
      setDefault: jest.fn().mockResolvedValue({ id: 'def-1' }),
      findPayable: jest
        .fn()
        .mockResolvedValue(opts.payable ?? [{ id: 'acc-1' }, { id: 'acc-2' }]),
      findDefaultFor: jest
        .fn()
        .mockResolvedValue(
          opts.fallback === undefined ? { accountId: 'acc-2' } : opts.fallback,
        ),
    };
    const sources = {
      baseCurrency: jest.fn().mockResolvedValue('PYG'),
      findBranch: jest.fn().mockResolvedValue({ id: 'br-1' }),
    };
    const cashSessions = {
      openOf: jest
        .fn()
        .mockResolvedValue(
          opts.openTill
            ? { ...opts.openTill, account: { name: 'Caja 01' } }
            : null,
        ),
    };
    const service = new TreasuryConfigService(
      settings as never,
      rates as never,
      accounts as never,
      sources as never,
      { emit: jest.fn() } as never,
      cashSessions as never,
    );
    return { service, settings, rates, accounts, cashSessions };
  };

  describe('monedas', () => {
    it('keeps the base currency out of the enabled ones', async () => {
      const { service, settings } = setup({ enabled: [] });

      await service.updateSettings('t-1', 'user-1', {
        enabledCurrencies: ['USD', 'PYG', 'USD', 'BRL'],
      });

      expect(settings.saveCurrencies).toHaveBeenCalledWith('t-1', [
        'USD',
        'BRL',
      ]);
    });

    it('accepts any ISO 4217 currency, not only the usual ones', async () => {
      const { service, settings } = setup({ enabled: [] });

      await service.updateSettings('t-1', 'user-1', {
        enabledCurrencies: ['UYU', 'CLP'],
      });

      expect(settings.saveCurrencies).toHaveBeenCalledWith('t-1', [
        'UYU',
        'CLP',
      ]);
    });

    it('rejects a currency it does not know', async () => {
      await expect(
        setup().service.updateSettings('t-1', 'user-1', {
          enabledCurrencies: ['XYZ'],
        }),
      ).rejects.toThrow('Moneda no admitida: XYZ');
    });

    it('does not remove a currency that still has active accounts', async () => {
      const { service, settings } = setup({ enabled: ['USD'], activeIn: 2 });

      await expect(
        service.updateSettings('t-1', 'user-1', { enabledCurrencies: [] }),
      ).rejects.toThrow('Hay cuentas activas en USD');
      expect(settings.saveCurrencies).not.toHaveBeenCalled();
    });
  });

  describe('cotizaciones', () => {
    it('saves the rate of an enabled currency for that day', async () => {
      const { service, rates } = setup();

      await service.upsertRate('t-1', 'user-1', {
        currency: 'USD',
        date: '2026-12-11',
        rate: 7300.5,
      });

      const [, currency, date, rate] = rates.upsert.mock.calls[0];
      expect(currency).toBe('USD');
      expect(date.toISOString()).toBe('2026-12-11T00:00:00.000Z');
      expect(rate.toString()).toBe('7300.5');
    });

    it('does not take rates for the base currency or a disabled one', async () => {
      const { service } = setup({ enabled: ['USD'] });

      for (const currency of ['PYG', 'BRL']) {
        await expect(
          service.upsertRate('t-1', 'user-1', {
            currency,
            date: '2026-12-11',
            rate: 1,
          }),
        ).rejects.toBeInstanceOf(UnprocessableEntityException);
      }
    });

    it('the base currency is always worth one', async () => {
      await expect(
        setup().service.effectiveRate('t-1', 'PYG', '2026-12-11'),
      ).resolves.toMatchObject({ rate: '1' });
    });
  });

  describe('cuentas por defecto', () => {
    const DTO = { paymentMethod: 'CASH' as const, accountId: 'acc-1' };

    it('only takes an active account in the base currency', async () => {
      await expect(
        setup({ account: account({ isActive: false }) }).service.setDefault(
          't-1',
          'user-1',
          DTO,
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      await expect(
        setup({ account: account({ currency: 'USD' }) }).service.setDefault(
          't-1',
          'user-1',
          DTO,
        ),
      ).rejects.toThrow('Los cobros y pagos son en PYG');
    });

    it('a branch account is only the default of its branch', async () => {
      const { service, accounts } = setup({
        account: account({ branchId: 'br-1' }),
      });

      await expect(
        service.setDefault('t-1', 'user-1', DTO),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      await service.setDefault('t-1', 'user-1', { ...DTO, branchId: 'br-1' });
      expect(accounts.setDefault).toHaveBeenCalledWith(
        't-1',
        'CASH',
        'br-1',
        'acc-1',
      );
    });
  });

  describe('cuentas para cobrar y pagar', () => {
    it('proposes the default account of the method and branch', async () => {
      const { service, accounts } = setup();

      await expect(
        service.payableAccounts('t-1', 'u-1', {
          paymentMethod: 'CARD',
          branchId: 'br-1',
        }),
      ).resolves.toEqual({
        accounts: [{ id: 'acc-1' }, { id: 'acc-2' }],
        defaultAccountId: 'acc-2',
        till: { required: false, session: null },
      });
      expect(accounts.findPayable).toHaveBeenCalledWith('t-1', 'PYG');
      expect(accounts.findDefaultFor).toHaveBeenCalledWith(
        't-1',
        'CARD',
        'br-1',
      );
    });

    it('proposes nothing when there is no default or it is no longer usable', async () => {
      await expect(
        setup({ fallback: null }).service.payableAccounts('t-1', 'u-1', {
          paymentMethod: 'CASH',
        }),
      ).resolves.toMatchObject({ defaultAccountId: null });
      await expect(
        setup({ fallback: { accountId: 'acc-9' } }).service.payableAccounts(
          't-1',
          'u-1',
          { paymentMethod: 'CASH' },
        ),
      ).resolves.toMatchObject({ defaultAccountId: null });
    });

    it('sends cash into the open till of the user when the till is required', async () => {
      const { service, cashSessions } = setup({
        requireCash: true,
        openTill: { id: 'cs-1', accountId: 'acc-1' },
      });

      await expect(
        service.payableAccounts('t-1', 'u-1', {
          paymentMethod: 'CASH',
          direction: 'IN',
        }),
      ).resolves.toEqual({
        accounts: [{ id: 'acc-1' }],
        defaultAccountId: 'acc-1',
        till: {
          required: true,
          session: { id: 'cs-1', accountId: 'acc-1', accountName: 'Caja 01' },
        },
      });
      expect(cashSessions.openOf).toHaveBeenCalledWith('t-1', 'u-1');
    });

    it('reports a missing till when cash needs one and none is open', async () => {
      await expect(
        setup({ requireCash: true }).service.payableAccounts('t-1', 'u-1', {
          paymentMethod: 'CASH',
          direction: 'IN',
        }),
      ).resolves.toMatchObject({ till: { required: true, session: null } });
    });

    it('does not ask for a till for cash going out or for other methods', async () => {
      const { service, cashSessions } = setup({ requireCash: true });

      await expect(
        service.payableAccounts('t-1', 'u-1', {
          paymentMethod: 'CASH',
          direction: 'OUT',
        }),
      ).resolves.toMatchObject({ till: { required: false } });
      await expect(
        service.payableAccounts('t-1', 'u-1', { paymentMethod: 'CARD' }),
      ).resolves.toMatchObject({ till: { required: false } });
      // Sin dirección es una consulta de configuración (la caja de una terminal).
      await expect(
        service.payableAccounts('t-1', 'u-1', { paymentMethod: 'CASH' }),
      ).resolves.toMatchObject({ till: { required: false } });
      expect(cashSessions.openOf).not.toHaveBeenCalled();
    });
  });
});
