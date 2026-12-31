/**
 * Integración contra PostgreSQL real de la caja chica: el fondo sale de otra
 * cuenta, cada gasto y cada vale baja el efectivo, lo que espera aprobación no
 * mueve plata, la rendición repone lo aceptado y el responsable devuelve lo
 * rechazado. En todo momento saldo + gastos sin reponer + vales abiertos =
 * fondo fijo, y una empresa no ve la caja chica de otra.
 *
 * Correr con: pnpm test:int
 */
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CashSessionsRepository } from '../src/modules/treasury/repositories/cash-sessions.repository';
import { ExchangeRatesRepository } from '../src/modules/treasury/repositories/exchange-rates.repository';
import { FinancialAccountsRepository } from '../src/modules/treasury/repositories/financial-accounts.repository';
import { PettyCashRepository } from '../src/modules/treasury/repositories/petty-cash.repository';
import { TreasuryMovementsRepository } from '../src/modules/treasury/repositories/treasury-movements.repository';
import { TreasurySettingsRepository } from '../src/modules/treasury/repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from '../src/modules/treasury/repositories/treasury-sources.repository';
import { FinancialAccountsService } from '../src/modules/treasury/services/financial-accounts.service';
import { PettyCashService } from '../src/modules/treasury/services/petty-cash.service';
import { TreasuryLedgerService } from '../src/modules/treasury/services/treasury-ledger.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/prisma/tenant-context';

describe('Caja chica (PostgreSQL)', () => {
  const prisma = new PrismaService(new ConfigService(process.env));
  const accountsRepo = new FinancialAccountsRepository(prisma);
  const movements = new TreasuryMovementsRepository(prisma);
  const sources = new TreasurySourcesRepository(prisma);
  const settings = new TreasurySettingsRepository(prisma);
  const sessionsRepo = new CashSessionsRepository(prisma);
  const events = { emit: () => undefined };
  const modules = { isActive: () => Promise.resolve(true) } as never;
  const ledger = new TreasuryLedgerService(
    accountsRepo,
    movements,
    sources,
    modules,
    sessionsRepo,
    settings,
  );
  const accounts = new FinancialAccountsService(
    prisma,
    accountsRepo,
    movements,
    new ExchangeRatesRepository(prisma),
    settings,
    sources,
    ledger,
    events as never,
  );
  const files = { getById: () => Promise.resolve({}) };
  const petty = new PettyCashService(
    prisma,
    new PettyCashRepository(prisma),
    sessionsRepo,
    settings,
    sources,
    ledger,
    accounts,
    files as never,
    events as never,
  );

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const OPERATE = ['treasury:petty-cash:operate'];
  const APPROVE = [
    'treasury:petty-cash:operate',
    'treasury:petty-cash:approve',
  ];
  const ana = { id: randomUUID(), permissions: OPERATE };
  const luis = { id: randomUUID(), permissions: OPERATE };
  const sup = { id: randomUUID(), permissions: APPROVE };
  const eva = { id: randomUUID(), permissions: APPROVE };
  const outsider = { id: randomUUID(), permissions: APPROVE };
  const asA = <T>(fn: () => Promise<T>) => TenantContext.run(tenantA, fn);
  const asB = <T>(fn: () => Promise<T>) => TenantContext.run(tenantB, fn);
  let vault: string;
  let fundId: string;
  let pettyAccount: string;
  let category: string;

  const balanceOf = async (id: string) =>
    Number((await asA(() => accounts.findOne(tenantA, id))).balance);
  const position = () => asA(() => petty.fund(tenantA, sup, fundId));

  const invoice = (amount: number, extra: Record<string, unknown> = {}) => ({
    categoryId: category,
    date: '2026-12-20',
    amount,
    description: 'Productos de limpieza',
    supplierName: 'Limpieza SA',
    supplierRuc: '80012345-0',
    receiptType: 'INVOICE' as const,
    receiptNumber: '001-001-0000123',
    timbrado: '12345678',
    taxed10: amount,
    ...extra,
  });
  const ticket = (amount: number, extra: Record<string, unknown> = {}) => ({
    categoryId: category,
    date: '2026-12-20',
    amount,
    description: 'Taxi al banco',
    supplierName: 'Taxi',
    receiptType: 'TICKET' as const,
    ...extra,
  });

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.createMany({
      data: [
        { id: tenantA, name: `TEST caja chica A ${tenantA}` },
        { id: tenantB, name: `TEST caja chica B ${tenantB}` },
      ],
    });
    await prisma.user.createMany({
      data: [
        [ana, 'Ana'],
        [luis, 'Luis'],
        [sup, 'Sara'],
        [eva, 'Eva'],
      ].map(([u, name]) => ({
        id: (u as { id: string }).id,
        tenantId: tenantA,
        email: `${(u as { id: string }).id}@petty.test`,
        passwordHash: 'x',
        firstName: name as string,
        lastName: 'Prueba',
      })),
    });
    await prisma.user.create({
      data: {
        id: outsider.id,
        tenantId: tenantB,
        email: `${outsider.id}@petty.test`,
        passwordHash: 'x',
        firstName: 'Otra',
        lastName: 'Empresa',
      },
    });
    vault = (
      await asA(() =>
        accounts.create(tenantA, sup.id, {
          name: 'Bóveda',
          type: 'BANK',
          currency: 'PYG',
          openingBalance: 5_000_000,
          openingDate: '2026-12-01',
        }),
      )
    ).id;
    category = (await asA(() => petty.categories(tenantA))).find(
      (c) => c.name === 'Limpieza',
    )!.id;
  });

  afterAll(async () => {
    const where = { tenantId: { in: [tenantA, tenantB] } };
    await prisma.pettyCashCount.deleteMany({ where });
    await prisma.pettyCashExpense.deleteMany({ where });
    await prisma.pettyCashSettlement.deleteMany({ where });
    await prisma.pettyCashAdvance.deleteMany({ where });
    await prisma.pettyCashFund.deleteMany({ where });
    await prisma.expenseCategory.deleteMany({ where });
    await prisma.treasuryMovement.deleteMany({ where });
    await prisma.financialAccount.deleteMany({ where });
    await prisma.treasurySettings.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantA, tenantB] } },
    });
    await prisma.onModuleDestroy();
  });

  it('only creates a petty cash when the company uses it, funded from another account', async () => {
    const dto = {
      name: 'Caja chica central',
      custodianId: ana.id,
      fixedAmount: 500_000,
      expenseCap: 200_000,
      fromAccountId: vault,
    };
    await expect(
      asA(() => petty.createFund(tenantA, sup.id, dto)),
    ).rejects.toThrow('Activá la caja chica');
    await asA(() => petty.updateSettings(tenantA, sup.id, { enabled: true }));
    const fund = await asA(() => petty.createFund(tenantA, sup.id, dto));
    fundId = fund.id;
    pettyAccount = fund.accountId;
    expect(fund.balance).toBe('500000');
    expect(fund.gap).toBe('0');
    expect(await balanceOf(vault)).toBe(4_500_000);

    await expect(
      asA(() => petty.createFund(tenantA, sup.id, { ...dto, name: 'Otra' })),
    ).rejects.toThrow('Ya hay una caja chica en esta sucursal');
  });

  it('does not move petty cash with an ordinary transfer or adjustment', async () => {
    await expect(
      asA(() =>
        accounts.transfer(tenantA, sup.id, {
          fromAccountId: vault,
          toAccountId: pettyAccount,
          amount: 1_000,
          date: '2026-12-20',
        }),
      ),
    ).rejects.toThrow('Caja chica');
    await expect(
      asA(() =>
        accounts.adjust(tenantA, sup.id, {
          accountId: pettyAccount,
          direction: 'OUT',
          amount: 1_000,
          date: '2026-12-20',
          reason: 'Prueba',
        }),
      ),
    ).rejects.toThrow('Caja chica');
  });

  it('pays an invoice right away and checks its fiscal data', async () => {
    await expect(
      asA(() =>
        petty.createExpense(
          tenantA,
          ana,
          fundId,
          invoice(50_000, { taxed10: 40_000 }),
        ),
      ),
    ).rejects.toThrow('tienen que sumar el total');
    await expect(
      asA(() =>
        petty.createExpense(
          tenantA,
          ana,
          fundId,
          invoice(50_000, { supplierRuc: '80012345-6' }),
        ),
      ),
    ).rejects.toThrow('dígito verificador');
    await expect(
      asA(() => petty.createExpense(tenantA, luis, fundId, invoice(50_000))),
    ).rejects.toThrow('no encontrada');

    const paid = await asA(() =>
      petty.createExpense(tenantA, ana, fundId, invoice(50_000)),
    );
    expect(paid.status).toBe('RECORDED');
    expect(await balanceOf(pettyAccount)).toBe(450_000);
    expect((await position()).gap).toBe('0');
  });

  it('holds an expense without a receipt until someone else approves it, once', async () => {
    const pending = await asA(() =>
      petty.createExpense(tenantA, ana, fundId, {
        ...ticket(30_000),
        receiptType: 'NONE',
        description: 'Propina al cadete',
      }),
    );
    expect(pending.status).toBe('PENDING_APPROVAL');
    expect(await balanceOf(pettyAccount)).toBe(450_000);

    const tries = await Promise.allSettled([
      asA(() => petty.approveExpense(tenantA, sup, pending.id)),
      asA(() => petty.approveExpense(tenantA, eva, pending.id)),
    ]);
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    expect(await balanceOf(pettyAccount)).toBe(420_000);

    const over = await asA(() =>
      petty.createExpense(tenantA, ana, fundId, ticket(250_000)),
    );
    expect(over.status).toBe('PENDING_APPROVAL');
    await asA(() => petty.rejectExpense(tenantA, sup, over.id, 'Muy caro'));
    expect(await balanceOf(pettyAccount)).toBe(420_000);
    expect((await position()).gap).toBe('0');
  });

  it('gives an advance and closes it with receipts, change and a shortage only an approver accepts', async () => {
    const advance = await asA(() =>
      petty.createAdvance(tenantA, ana, fundId, {
        recipientId: luis.id,
        amount: 100_000,
        purpose: 'Repuestos para la heladera',
      }),
    );
    expect(await balanceOf(pettyAccount)).toBe(320_000);
    expect((await position()).advancesOutstanding).toBe('100000');

    await asA(() =>
      petty.createExpense(tenantA, ana, fundId, {
        ...ticket(70_000),
        advanceId: advance.id,
        description: 'Repuesto',
      }),
    );
    await expect(
      asA(() =>
        petty.createExpense(tenantA, ana, fundId, {
          ...ticket(40_000),
          advanceId: advance.id,
        }),
      ),
    ).rejects.toThrow('superan lo entregado');
    expect(await balanceOf(pettyAccount)).toBe(320_000);
    expect((await position()).gap).toBe('0');

    await expect(
      asA(() =>
        petty.settleAdvance(tenantA, ana, advance.id, {
          returnedAmount: 20_000,
          note: 'Se perdió un billete',
        }),
      ),
    ).rejects.toThrow('quien aprueba');
    const settled = await asA(() =>
      petty.settleAdvance(tenantA, sup, advance.id, {
        returnedAmount: 20_000,
        note: 'Se perdió un billete',
      }),
    );
    expect(settled.status).toBe('CLOSED_WITH_DIFFERENCE');
    expect(settled.difference).toBe('-10000');
    expect(settled.expenses.map((e) => e.amount).sort()).toEqual([
      '10000',
      '70000',
    ]);
    expect(await balanceOf(pettyAccount)).toBe(340_000);
    expect((await position()).gap).toBe('0');
  });

  it('does not give a new advance to someone with an overdue one', async () => {
    const late = await asA(() =>
      petty.createAdvance(tenantA, ana, fundId, {
        recipientId: luis.id,
        amount: 10_000,
        purpose: 'Fotocopias',
      }),
    );
    await prisma.pettyCashAdvance.update({
      where: { id: late.id },
      data: { dueAt: new Date(Date.now() - 60_000) },
    });
    await expect(
      asA(() =>
        petty.createAdvance(tenantA, ana, fundId, {
          recipientId: luis.id,
          amount: 5_000,
          purpose: 'Más fotocopias',
        }),
      ),
    ).rejects.toThrow('vale vencido');
    await asA(() =>
      petty.settleAdvance(tenantA, ana, late.id, { returnedAmount: 10_000 }),
    );
    expect(await balanceOf(pettyAccount)).toBe(340_000);
  });

  it('replenishes what the review accepts, once, and the custodian returns the rest', async () => {
    const settlement = await asA(() =>
      petty.submitSettlement(tenantA, ana, fundId),
    );
    expect(settlement.total).toBe('160000');
    await expect(
      asA(() => petty.submitSettlement(tenantA, ana, fundId)),
    ).rejects.toThrow('todavía no se revisó');

    const shortage = settlement.expenses.find((e) => e.amount === '10000')!;
    const decisions = settlement.expenses.map((e) => ({
      expenseId: e.id,
      accept: e.id !== shortage.id,
      note: e.id === shortage.id ? 'Lo repone quien lo perdió' : undefined,
    }));
    await expect(
      asA(() =>
        petty.reviewSettlement(tenantA, sup, settlement.id, {
          decisions: decisions.slice(1),
          fromAccountId: vault,
        }),
      ),
    ).rejects.toThrow('Decidí cada comprobante');

    const tries = await Promise.allSettled([
      asA(() =>
        petty.reviewSettlement(tenantA, sup, settlement.id, {
          decisions,
          fromAccountId: vault,
        }),
      ),
      asA(() =>
        petty.reviewSettlement(tenantA, eva, settlement.id, {
          decisions,
          fromAccountId: vault,
        }),
      ),
    ]);
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    expect(await balanceOf(pettyAccount)).toBe(490_000);
    expect(await balanceOf(vault)).toBe(4_350_000);
    expect((await position()).refused).toBe('10000');
    expect((await position()).gap).toBe('0');

    await asA(() => petty.returnExpense(tenantA, ana, shortage.id));
    expect(await balanceOf(pettyAccount)).toBe(500_000);
    const final = await position();
    expect(final.unreimbursed).toBe('0');
    expect(final.gap).toBe('0');
  });

  it('turns a counting shortage into an expense for the next settlement', async () => {
    await expect(
      asA(() =>
        petty.count(tenantA, ana, fundId, {
          count: [{ kind: 'BILL', value: 100_000, quantity: 4 }],
        }),
      ),
    ).rejects.toThrow('explicá la diferencia');
    const counted = await asA(() =>
      petty.count(tenantA, ana, fundId, {
        count: [
          { kind: 'BILL', value: 100_000, quantity: 4 },
          { kind: 'BILL', value: 50_000, quantity: 1 },
        ],
        note: 'Faltan 50.000',
      }),
    );
    expect(counted?.difference).toBe('-50000');
    expect(await balanceOf(pettyAccount)).toBe(450_000);
    const after = await position();
    expect(after.recorded).toBe('50000');
    expect(after.gap).toBe('0');
  });

  it('offers the other accounts of the same currency to replenish from', async () => {
    const rows = await asA(() => petty.replenishSources(tenantA, sup, fundId));
    expect(rows.map((r) => r.id)).toEqual([vault]);
  });

  it('does not show one company the petty cash of another', async () => {
    await expect(
      asB(() => petty.fund(tenantB, outsider, fundId)),
    ).rejects.toThrow('no encontrada');
    expect(await asB(() => petty.funds(tenantB, outsider))).toHaveLength(0);
    await expect(
      asB(() => petty.createExpense(tenantB, outsider, fundId, ticket(1_000))),
    ).rejects.toThrow('no encontrada');
  });
});
