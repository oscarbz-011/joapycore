/**
 * Integración contra PostgreSQL real del libro de Tesorería: el saldo de cada
 * cuenta es siempre la suma de sus movimientos (también con cobros en
 * paralelo), un documento no mueve dos veces la misma cuenta y una empresa no
 * ve las cuentas de otra.
 *
 * Correr con: pnpm test:int
 */
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { LedgerEntry } from '../src/common/contracts/treasury-ledger.contract';
import { CashSessionsRepository } from '../src/modules/treasury/repositories/cash-sessions.repository';
import { ExchangeRatesRepository } from '../src/modules/treasury/repositories/exchange-rates.repository';
import { FinancialAccountsRepository } from '../src/modules/treasury/repositories/financial-accounts.repository';
import { TreasuryMovementsRepository } from '../src/modules/treasury/repositories/treasury-movements.repository';
import { TreasurySettingsRepository } from '../src/modules/treasury/repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from '../src/modules/treasury/repositories/treasury-sources.repository';
import { FinancialAccountsService } from '../src/modules/treasury/services/financial-accounts.service';
import { TreasuryConfigService } from '../src/modules/treasury/services/treasury-config.service';
import { TreasuryLedgerService } from '../src/modules/treasury/services/treasury-ledger.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/prisma/tenant-context';

describe('Libro de Tesorería (PostgreSQL)', () => {
  const prisma = new PrismaService(new ConfigService(process.env));
  const accountsRepo = new FinancialAccountsRepository(prisma);
  const movements = new TreasuryMovementsRepository(prisma);
  const sources = new TreasurySourcesRepository(prisma);
  const settings = new TreasurySettingsRepository(prisma);
  const rates = new ExchangeRatesRepository(prisma);
  const events = { emit: () => undefined };
  // Las cajas obligatorias tienen su propia suite (cash-sessions.int-spec).
  const ledger = new TreasuryLedgerService(
    accountsRepo,
    movements,
    sources,
    { isActive: () => Promise.resolve(true) } as never,
    new CashSessionsRepository(prisma),
    { find: () => Promise.resolve({ requireCashSession: false }) } as never,
  );
  const accounts = new FinancialAccountsService(
    prisma,
    accountsRepo,
    movements,
    rates,
    settings,
    sources,
    ledger,
    events as never,
  );
  const config = new TreasuryConfigService(
    settings,
    rates,
    accountsRepo,
    sources,
    events as never,
    new CashSessionsRepository(prisma),
  );

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userId = randomUUID();
  const asA = <T>(fn: () => Promise<T>) => TenantContext.run(tenantA, fn);
  const asB = <T>(fn: () => Promise<T>) => TenantContext.run(tenantB, fn);
  let cashId: string;

  const collect = (sourceId: string, amount: number): Promise<unknown> =>
    asA(() =>
      prisma.$transaction((tx) =>
        ledger.record(tx, tenantA, {
          direction: 'IN',
          amount,
          paymentMethod: 'CASH',
          date: new Date('2026-12-11T13:00:00Z'),
          sourceType: 'PAYMENT_RECORD',
          sourceId,
        } satisfies LedgerEntry),
      ),
    );

  const balanceOf = async (id: string) =>
    (await asA(() => accounts.findOne(tenantA, id))).balance.toString();

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.createMany({
      data: [
        { id: tenantA, name: `TEST tesorería A ${tenantA}` },
        { id: tenantB, name: `TEST tesorería B ${tenantB}` },
      ],
    });
    const cash = await asA(() =>
      accounts.create(tenantA, userId, {
        name: 'Banco Casa Matriz',
        type: 'BANK',
        currency: 'PYG',
        openingBalance: 1_000_000,
        openingDate: '2026-12-01',
      }),
    );
    cashId = cash.id;
    await asA(() =>
      config.setDefault(tenantA, userId, {
        paymentMethod: 'CASH',
        accountId: cashId,
      }),
    );
  });

  afterAll(async () => {
    const where = { tenantId: { in: [tenantA, tenantB] } };
    await prisma.treasuryMovement.deleteMany({ where });
    await prisma.financialAccountDefault.deleteMany({ where });
    await prisma.financialAccount.deleteMany({ where });
    await prisma.exchangeRate.deleteMany({ where });
    await prisma.treasurySettings.deleteMany({ where });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantA, tenantB] } },
    });
    await prisma.onModuleDestroy();
  });

  it('starts the account with its opening balance as a movement', async () => {
    expect(await balanceOf(cashId)).toBe('1000000');
    const list = await asA(() => accounts.findMovements(tenantA, cashId, {}));
    expect(list).toEqual([
      expect.objectContaining({ sourceType: 'OPENING', direction: 'IN' }),
    ]);
  });

  it('adds a collection to the default account in the same transaction', async () => {
    const before = Number(await balanceOf(cashId));

    await collect(randomUUID(), 250_000);

    expect(Number(await balanceOf(cashId))).toBe(before + 250_000);
  });

  it('does not move the same account twice for the same document', async () => {
    const sourceId = randomUUID();
    await collect(sourceId, 1_000);
    const before = await balanceOf(cashId);

    await expect(collect(sourceId, 1_000)).rejects.toMatchObject({
      code: 'P2002',
    });
    expect(await balanceOf(cashId)).toBe(before);
  });

  it('keeps the balance exact with collections in parallel', async () => {
    const before = Number(await balanceOf(cashId));

    await Promise.all(
      Array.from({ length: 8 }, () => collect(randomUUID(), 1_000)),
    );

    expect(Number(await balanceOf(cashId))).toBe(before + 8_000);
  });

  it('transfers to a dollar account at the rate of the day', async () => {
    await asA(() =>
      config.updateSettings(tenantA, userId, { enabledCurrencies: ['USD'] }),
    );
    await asA(() =>
      config.upsertRate(tenantA, userId, {
        currency: 'USD',
        date: '2026-12-10',
        rate: 7_300,
      }),
    );
    const dollars = await asA(() =>
      accounts.create(tenantA, userId, {
        name: 'Banco en dólares',
        type: 'BANK',
        currency: 'USD',
        openingDate: '2026-12-01',
      }),
    );
    const before = Number(await balanceOf(cashId));

    const result = await asA(() =>
      accounts.transfer(tenantA, userId, {
        fromAccountId: cashId,
        toAccountId: dollars.id,
        amount: 730_000,
        date: '2026-12-11',
      }),
    );

    expect(result.toAmount).toBe('100');
    expect(Number(await balanceOf(cashId))).toBe(before - 730_000);
    expect(await balanceOf(dollars.id)).toBe('100');
  });

  it('keeps every balance equal to the sum of its movements', async () => {
    const mismatches = await TenantContext.runAsPlatform(() =>
      movements.findBalanceMismatches(1000),
    );
    expect(mismatches.filter((m) => m.tenantId === tenantA)).toEqual([]);
  });

  it('does not show one company the accounts of another', async () => {
    await expect(
      asB(() => accounts.findOne(tenantB, cashId)),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(asB(() => accounts.findAll(tenantB))).resolves.toEqual([]);
    const leaked = await asB(() =>
      prisma.financialAccount.findMany({ where: { id: cashId } }),
    );
    expect(leaked).toEqual([]);
  });
});
