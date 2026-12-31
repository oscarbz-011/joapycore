/**
 * Integración contra PostgreSQL real de las cajas de Tesorería: el efectivo
 * solo entra en la caja abierta de quien cobra, dos usuarios no abren la misma
 * caja, el cierre cuenta todo lo cobrado antes (también en paralelo), lo que se
 * deposita al cerrar entra a la cuenta recién cuando otro lo confirma, cada
 * cajero abre solo la caja que tiene asignada y una empresa no ve las cajas de
 * otra.
 *
 * Correr con: pnpm test:int
 */
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { LedgerEntry } from '../src/common/contracts/treasury-ledger.contract';
import { CashDepositsRepository } from '../src/modules/treasury/repositories/cash-deposits.repository';
import { CashSessionsRepository } from '../src/modules/treasury/repositories/cash-sessions.repository';
import { CashierAssignmentsRepository } from '../src/modules/treasury/repositories/cashier-assignments.repository';
import { ExchangeRatesRepository } from '../src/modules/treasury/repositories/exchange-rates.repository';
import { FinancialAccountsRepository } from '../src/modules/treasury/repositories/financial-accounts.repository';
import { TreasuryMovementsRepository } from '../src/modules/treasury/repositories/treasury-movements.repository';
import { TreasurySettingsRepository } from '../src/modules/treasury/repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from '../src/modules/treasury/repositories/treasury-sources.repository';
import { CashDepositsService } from '../src/modules/treasury/services/cash-deposits.service';
import { CashSessionsService } from '../src/modules/treasury/services/cash-sessions.service';
import { CashierAssignmentsService } from '../src/modules/treasury/services/cashier-assignments.service';
import { FinancialAccountsService } from '../src/modules/treasury/services/financial-accounts.service';
import { TreasuryLedgerService } from '../src/modules/treasury/services/treasury-ledger.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/prisma/tenant-context';

describe('Cajas de Tesorería (PostgreSQL)', () => {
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
  const deposits = new CashDepositsService(
    prisma,
    new CashDepositsRepository(prisma),
    sources,
    ledger,
    accounts,
    events as never,
  );
  const assignmentsRepo = new CashierAssignmentsRepository(prisma);
  const cashiers = new CashierAssignmentsService(
    prisma,
    assignmentsRepo,
    sessionsRepo,
    sources,
    events as never,
  );
  const cash = new CashSessionsService(
    prisma,
    sessionsRepo,
    settings,
    sources,
    ledger,
    accounts,
    deposits,
    modules,
    events as never,
    cashiers,
  );

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const ana = { id: randomUUID(), permissions: ['treasury:cash:operate'] };
  const luis = { id: randomUUID(), permissions: ['treasury:cash:operate'] };
  const supervisor = {
    id: randomUUID(),
    permissions: ['treasury:cash:operate', 'treasury:cash:approve'],
  };
  const owner = {
    id: randomUUID(),
    permissions: ['treasury:cash:operate', 'treasury:cash:approve'],
  };
  const asA = <T>(fn: () => Promise<T>) => TenantContext.run(tenantA, fn);
  const asB = <T>(fn: () => Promise<T>) => TenantContext.run(tenantB, fn);
  let caja01: string;
  let caja02: string;
  let vault: string;

  const STEPS: ['BILL' | 'COIN', number][] = [
    ['BILL', 100_000],
    ['BILL', 50_000],
    ['BILL', 20_000],
    ['BILL', 10_000],
    ['BILL', 5_000],
    ['BILL', 2_000],
    ['COIN', 1_000],
    ['COIN', 500],
    ['COIN', 100],
    ['COIN', 50],
  ];
  const pyg = (amount: number) => {
    let rest = amount;
    return STEPS.flatMap(([kind, value]) => {
      const quantity = Math.floor(rest / value);
      rest -= quantity * value;
      return quantity ? [{ kind, value, quantity }] : [];
    });
  };
  const fromVault = (amount: number) => ({
    count: pyg(amount),
    fund: { amount, fromAccountId: vault },
  });

  const collect = (userId: string, amount: number): Promise<unknown> =>
    asA(() =>
      prisma.$transaction((tx) =>
        ledger.record(tx, tenantA, {
          direction: 'IN',
          amount,
          paymentMethod: 'CASH',
          date: new Date('2026-12-19T13:00:00Z'),
          sourceType: 'PAYMENT_RECORD',
          sourceId: randomUUID(),
          userId,
        } satisfies LedgerEntry),
      ),
    );

  const balanceOf = async (id: string) =>
    Number((await asA(() => accounts.findOne(tenantA, id))).balance);

  /** Los cajeros de prueba no son usuarios reales: la asignación va directo. */
  const assign = (userId: string, accountId: string) =>
    asA(() =>
      assignmentsRepo.upsert(prisma, tenantA, {
        userId,
        accountId,
        assignedById: supervisor.id,
      }),
    );

  const createCash = (name: string) =>
    asA(() =>
      accounts.create(tenantA, supervisor.id, {
        name,
        type: 'CASH',
        currency: 'PYG',
        openingDate: '2026-12-01',
      }),
    );

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.createMany({
      data: [
        { id: tenantA, name: `TEST cajas A ${tenantA}` },
        { id: tenantB, name: `TEST cajas B ${tenantB}` },
      ],
    });
    caja01 = (await createCash('Caja 01')).id;
    caja02 = (await createCash('Caja 02')).id;
    vault = (
      await asA(() =>
        accounts.create(tenantA, supervisor.id, {
          name: 'Bóveda',
          type: 'BANK',
          currency: 'PYG',
          openingBalance: 5_000_000,
          openingDate: '2026-12-01',
        }),
      )
    ).id;
    await asA(() =>
      cash.updateSettings(tenantA, supervisor.id, {
        requireCashSession: true,
        cashOutflowMode: 'APPROVAL',
      }),
    );
    // Varios cajeros por caja: Ana y Luis comparten la Caja 01 hasta que Luis pasa a la 02.
    await assign(ana.id, caja01);
    await assign(luis.id, caja01);
  });

  afterAll(async () => {
    const where = { tenantId: { in: [tenantA, tenantB] } };
    await prisma.cashOutflow.deleteMany({ where });
    await prisma.cashDeposit.deleteMany({ where });
    await prisma.treasuryMovement.deleteMany({ where });
    await prisma.cashSession.deleteMany({ where });
    await prisma.cashierAssignment.deleteMany({ where });
    await prisma.userRole.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.rolePermission.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.financialAccountDefault.deleteMany({ where });
    await prisma.financialAccount.deleteMany({ where });
    await prisma.treasurySettings.deleteMany({ where });
    await prisma.userRole.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantA, tenantB] } },
    });
    await prisma.onModuleDestroy();
  });

  it('does not take cash without an open till', async () => {
    await expect(collect(ana.id, 10_000)).rejects.toThrow('Abrí tu caja');
    expect(await balanceOf(caja01)).toBe(0);
  });

  it('lets only one of two users open the same till at once', async () => {
    const results = await Promise.allSettled([
      asA(() =>
        cash.open(tenantA, ana.id, {
          accountId: caja01,
          ...fromVault(500_000),
        }),
      ),
      asA(() =>
        cash.open(tenantA, luis.id, {
          accountId: caja01,
          ...fromVault(500_000),
        }),
      ),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    // Que la caja quede de Ana y Luis abra la otra, para el resto de la suite.
    if (results[0].status !== 'fulfilled') {
      const mine = await asA(() => cash.mine(tenantA, luis.id));
      await asA(() =>
        cash.close(tenantA, luis, mine?.id ?? '', {
          count: pyg(500_000),
          keep: 0,
          depositAccountId: vault,
        }),
      );
      // Desde que el depósito del cierre queda por confirmar, la bóveda recién lo recibe al confirmarlo.
      const [returned] = await asA(() => deposits.list(tenantA, 'PENDING'));
      await asA(() =>
        deposits.confirm(tenantA, supervisor, returned?.id ?? '', {}),
      );
      await asA(() =>
        cash.open(tenantA, ana.id, {
          accountId: caja01,
          ...fromVault(500_000),
        }),
      );
    }
    await assign(luis.id, caja02);
    await asA(() =>
      cash.open(tenantA, luis.id, { accountId: caja02, ...fromVault(300_000) }),
    );
    // Lo que abrió y no quedó, volvió a la bóveda: solo salió el fondo de las dos cajas.
    expect(await balanceOf(vault)).toBe(4_200_000);
    expect(await balanceOf(caja01)).toBe(500_000);
  });

  it('puts the cash of each cashier into their own till', async () => {
    await collect(ana.id, 250_000);
    await collect(luis.id, 40_000);

    expect(await balanceOf(caja01)).toBe(750_000);
    expect(await balanceOf(caja02)).toBe(340_000);
    const till = await asA(() => cash.mine(tenantA, ana.id));
    const moved = await prisma.treasuryMovement.count({
      where: { tenantId: tenantA, cashSessionId: till?.id },
    });
    expect(moved).toBe(1);
  });

  it('pays an outflow only after a supervisor approves it', async () => {
    const till = await asA(() => cash.mine(tenantA, ana.id));
    const outflow = await asA(() =>
      cash.registerOutflow(tenantA, ana, till?.id ?? '', {
        kind: 'WITHDRAWAL',
        amount: 100_000,
        reason: 'Depósito en el banco',
      }),
    );
    expect(outflow.status).toBe('PENDING');
    expect(await balanceOf(caja01)).toBe(750_000);

    await expect(
      asA(() =>
        cash.close(tenantA, ana, till?.id ?? '', { count: pyg(750_000) }),
      ),
    ).rejects.toThrow('Hay egresos pendientes');

    await asA(() => cash.decideOutflow(tenantA, supervisor, outflow.id, true));
    expect(await balanceOf(caja01)).toBe(650_000);
  });

  it('counts every collection made before the closing, even in parallel', async () => {
    const till = await asA(() => cash.mine(tenantA, ana.id));
    const before = await balanceOf(caja01);

    const [closing, ...collections] = await Promise.allSettled([
      asA(() =>
        cash.close(tenantA, ana, till?.id ?? '', {
          count: pyg(600_000),
          note: 'Arqueo de prueba',
          keep: 100_000,
          depositAccountId: vault,
        }),
      ),
      ...Array.from({ length: 4 }, () => collect(ana.id, 5_000)),
    ]);

    expect(closing.status).toBe('fulfilled');
    const taken = collections.filter((c) => c.status === 'fulfilled').length;
    const closed = await prisma.cashSession.findUniqueOrThrow({
      where: { id: till?.id },
    });
    expect(Number(closed.closingExpected)).toBe(before + taken * 5_000);
    expect(Number(closed.difference)).toBe(600_000 - (before + taken * 5_000));
    expect(closed.status).toBe('DISCREPANCY');
    expect(Number(closed.depositAmount)).toBe(500_000);
    expect(closed.closingCount).toEqual([
      { kind: 'BILL', value: '100000', quantity: 6 },
    ]);
    expect(await balanceOf(caja01)).toBe(100_000);
    // Sale de la caja pero no entra a la bóveda hasta que alguien lo confirme.
    expect(await balanceOf(vault)).toBe(4_200_000);
    const detail = await asA(() => cash.detail(tenantA, ana, till?.id ?? ''));
    expect(detail.totalOut).toBe('100000');
    expect(detail.depositAccount?.name).toBe('Bóveda');
    await expect(collect(ana.id, 1_000)).rejects.toThrow('Abrí tu caja');
  });

  it('puts the deposit in the vault only when someone else confirms what arrived, once', async () => {
    const [pending] = await asA(() => deposits.list(tenantA, 'PENDING'));
    expect(pending.amount).toBe('500000');
    await expect(
      asA(() => deposits.confirm(tenantA, ana, pending.id, {})),
    ).rejects.toThrow('Otra persona');
    await expect(
      asB(() => deposits.confirm(tenantB, supervisor, pending.id, {})),
    ).rejects.toThrow('no encontrado');

    const tries = await Promise.allSettled(
      Array.from({ length: 3 }, () =>
        asA(() =>
          deposits.confirm(tenantA, supervisor, pending.id, {
            receivedAmount: 490_000,
            note: 'Faltó un billete de 10.000',
          }),
        ),
      ),
    );
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    expect(await balanceOf(vault)).toBe(4_690_000);
    const [confirmed] = await asA(() => deposits.list(tenantA, 'CONFIRMED'));
    expect(confirmed.difference).toBe('-10000');
    const detail = await asA(() =>
      cash.detail(tenantA, ana, confirmed.sessionId),
    );
    expect(detail.deposit?.status).toBe('CONFIRMED');
  });

  it('returns a rejected deposit to the till it left', async () => {
    const caja05 = (await createCash('Caja 05')).id;
    await assign(supervisor.id, caja05);
    const opened = await asA(() =>
      cash.open(tenantA, supervisor.id, {
        accountId: caja05,
        ...fromVault(300_000),
      }),
    );
    await asA(() =>
      cash.close(tenantA, supervisor, opened.id, {
        count: pyg(300_000),
        keep: 0,
        depositAccountId: vault,
      }),
    );
    expect(await balanceOf(caja05)).toBe(0);
    const [pending] = await asA(() => deposits.list(tenantA, 'PENDING'));
    await asA(() =>
      deposits.reject(tenantA, ana, pending.id, 'No llegó a la bóveda'),
    );
    expect(await balanceOf(caja05)).toBe(300_000);
    await expect(
      asA(() => deposits.confirm(tenantA, ana, pending.id, {})),
    ).rejects.toThrow('ya se resolvió');
  });

  it('opens only the till assigned to the cashier', async () => {
    const stranger = randomUUID();

    await expect(
      asA(() => cash.open(tenantA, luis.id, { accountId: caja01, count: [] })),
    ).rejects.toThrow('Tu caja es Caja 02: solo podés abrir esa');
    await expect(
      asA(() => cash.open(tenantA, stranger, { accountId: caja01, count: [] })),
    ).rejects.toThrow('No tenés una caja asignada');
    expect(
      await asB(() => assignmentsRepo.findForUser(tenantB, luis.id)),
    ).toBeNull();
  });

  it('lets a supervisor move a cashier only with the till closed, and the Owner open any', async () => {
    const operate = await prisma.permission.findUniqueOrThrow({
      where: { key: 'treasury:cash:operate' },
    });
    const cajero = await prisma.role.create({
      data: { tenantId: tenantA, name: `Cajero ${tenantA}` },
    });
    await prisma.rolePermission.create({
      data: { tenantId: tenantA, roleId: cajero.id, permissionId: operate.id },
    });
    const owner = await prisma.role.create({
      data: { tenantId: tenantA, name: `Owner ${tenantA}`, isSystem: true },
    });
    const user = (role: string, name: string) =>
      prisma.user.create({
        data: {
          tenantId: tenantA,
          email: `${randomUUID()}@cajas.test`,
          passwordHash: 'x',
          firstName: name,
          lastName: 'Prueba',
          userRoles: { create: { tenantId: tenantA, roleId: role } },
        },
      });
    const marta = await user(cajero.id, 'Marta');
    const duena = await user(owner.id, 'Dueña');
    const caja08 = (await createCash('Caja 08')).id;
    const caja09 = (await createCash('Caja 09')).id;

    await asA(() => cashiers.assign(tenantA, supervisor.id, marta.id, caja08));
    const opened = await asA(() =>
      cash.open(tenantA, marta.id, { accountId: caja08, count: [] }),
    );
    await expect(
      asA(() => cashiers.assign(tenantA, supervisor.id, marta.id, caja09)),
    ).rejects.toThrow('tiene que cerrarla antes de cambiar de caja');
    await asA(() =>
      cash.close(tenantA, { id: marta.id, permissions: [] }, opened.id, {
        count: [],
        keep: 0,
      }),
    );
    await asA(() => cashiers.assign(tenantA, supervisor.id, marta.id, caja09));
    const rows = await asA(() => cashiers.list(tenantA));
    expect(rows.find((r) => r.id === marta.id)?.assignment?.account.name).toBe(
      'Caja 09',
    );

    const ownerSession = await asA(() =>
      cash.open(tenantA, duena.id, { accountId: caja08, count: [] }),
    );
    expect(ownerSession.account.name).toBe('Caja 08');
  });

  it('lets the Owner confirm the deposit they sent, but not a role from another company', async () => {
    const ownerRole = await prisma.role.create({
      data: { tenantId: tenantA, name: 'Owner', isSystem: true },
    });
    await prisma.user.create({
      data: {
        id: owner.id,
        tenantId: tenantA,
        email: `owner-${owner.id}@test.local`,
        passwordHash: 'x',
        firstName: 'Juan',
        lastName: 'Owner',
        userRoles: { create: { tenantId: tenantA, roleId: ownerRole.id } },
      },
    });
    expect(await asA(() => sources.isOwner(tenantA, owner.id))).toBe(true);
    expect(await asB(() => sources.isOwner(tenantB, owner.id))).toBe(false);
    expect(await asA(() => sources.isOwner(tenantA, ana.id))).toBe(false);

    const caja06 = (await createCash('Caja 06')).id;
    const opened = await asA(() =>
      cash.open(tenantA, owner.id, {
        accountId: caja06,
        ...fromVault(200_000),
      }),
    );
    await asA(() =>
      cash.close(tenantA, owner, opened.id, {
        count: pyg(200_000),
        keep: 0,
        depositAccountId: vault,
      }),
    );
    const sent = (await asA(() => deposits.list(tenantA, 'PENDING'))).find(
      (d) => d.sessionId === opened.id,
    );
    const before = await balanceOf(vault);
    await asA(() => deposits.confirm(tenantA, owner, sent?.id ?? '', {}));
    expect(await balanceOf(vault)).toBe(before + 200_000);
  });

  it('keeps the till of one company out of reach of another', async () => {
    const luisTill = await asA(() => cash.mine(tenantA, luis.id));

    await expect(
      asB(() => cash.detail(tenantB, supervisor, luisTill?.id ?? '')),
    ).rejects.toThrow('Sesión de caja no encontrada');
    await expect(
      asB(() =>
        cash.open(tenantB, supervisor.id, { accountId: caja02, count: [] }),
      ),
    ).rejects.toThrow('La caja no existe o está inactiva');
    expect(await asB(() => cash.registers(tenantB))).toEqual([]);
  });

  it('keeps in the cashier session what they collect by card, without touching the cash', async () => {
    const bank = await asA(() =>
      accounts.create(tenantA, supervisor.id, {
        name: 'Banco',
        type: 'BANK',
        currency: 'PYG',
        openingBalance: 0,
        openingDate: '2026-12-01',
      }),
    );
    await asA(() =>
      prisma.$transaction((tx) =>
        ledger.record(tx, tenantA, {
          direction: 'IN',
          amount: 120_000,
          paymentMethod: 'CARD',
          accountId: bank.id,
          date: new Date('2026-12-19T14:00:00Z'),
          sourceType: 'PAYMENT_RECORD',
          sourceId: randomUUID(),
          userId: luis.id,
        }),
      ),
    );

    const till = await asA(() => cash.mine(tenantA, luis.id));
    const detail = await asA(() => cash.detail(tenantA, luis, till?.id ?? ''));
    expect(await balanceOf(bank.id)).toBe(120_000);
    expect(await balanceOf(caja02)).toBe(340_000);
    expect(detail.totalIn).toBe('40000');
    expect(
      detail.collections
        .map((c) => [c.paymentMethod, c.count, Number(c.total)])
        .sort(),
    ).toEqual([
      ['CARD', 1, 120_000],
      ['CASH', 1, 40_000],
    ]);
    expect(
      detail.movements.find((m) => m.paymentMethod === 'CARD')?.account.name,
    ).toBe('Banco');
  });

  it('opens with a fund from outside Tesorería and remembers its origin', async () => {
    const caja03 = (await createCash('Caja 03')).id;
    await assign(supervisor.id, caja03);
    const session = await asA(() =>
      cash.open(tenantA, supervisor.id, {
        accountId: caja03,
        count: pyg(200_000),
        fund: { amount: 200_000, origin: 'Aporte del dueño' },
      }),
    );
    expect(session.openingDeclared).toBe('200000');
    expect(session.fundOrigin).toBe('Aporte del dueño');
    expect(await balanceOf(caja03)).toBe(200_000);
    expect(session.totalIn).toBe('0');
    await expect(
      asA(() =>
        accounts.create(tenantA, supervisor.id, {
          name: 'Caja 04',
          type: 'CASH',
          currency: 'PYG',
          openingBalance: 1,
          openingDate: '2026-12-01',
        }),
      ),
    ).rejects.toThrow('sin saldo');
  });

  it('keeps every balance equal to the sum of its movements', async () => {
    const mismatches = await TenantContext.runAsPlatform(() =>
      movements.findBalanceMismatches(1000),
    );
    expect(mismatches.filter((m) => m.tenantId === tenantA)).toEqual([]);
  });
});
