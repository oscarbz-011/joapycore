import {
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CashSessionsService } from './cash-sessions.service';

const dec = (value: number | string) => new Prisma.Decimal(value);

const PYG_STEPS: [kind: 'BILL' | 'COIN', value: number][] = [
  ['BILL', 100000],
  ['BILL', 50000],
  ['BILL', 20000],
  ['BILL', 10000],
  ['BILL', 5000],
  ['BILL', 2000],
  ['COIN', 1000],
  ['COIN', 500],
  ['COIN', 100],
  ['COIN', 50],
];

/** El arqueo en billetes y monedas de un monto en guaraníes. */
const pyg = (amount: number) => {
  let rest = amount;
  return PYG_STEPS.flatMap(([kind, value]) => {
    const quantity = Math.floor(rest / value);
    rest -= quantity * value;
    return quantity ? [{ kind, value, quantity }] : [];
  });
};

const cashAccount = (over: Record<string, unknown> = {}) => ({
  id: 'acc-1',
  name: 'Caja 01',
  type: 'CASH',
  currency: 'PYG',
  branchId: 'br-1',
  isActive: true,
  balance: dec(500000),
  ...over,
});

const openSession = (over: Record<string, unknown> = {}) => ({
  id: 'cs-1',
  accountId: 'acc-1',
  status: 'OPEN',
  openedFromPos: false,
  openedById: 'u-1',
  openedAt: new Date('2026-12-19T12:00:00Z'),
  openingExpected: dec(500000),
  openingDeclared: dec(500000),
  openingNote: null,
  closedById: null,
  closedAt: null,
  closingExpected: null,
  closingDeclared: null,
  difference: null,
  closingNote: null,
  account: {
    id: 'acc-1',
    name: 'Caja 01',
    currency: 'PYG',
    branchId: 'br-1',
    balance: dec(500000),
  },
  ...over,
});

const outflowRow = (over: Record<string, unknown> = {}) => ({
  id: 'out-1',
  sessionId: 'cs-1',
  accountId: 'acc-1',
  kind: 'WITHDRAWAL',
  amount: dec(100000),
  reason: 'Retiro para depósito',
  status: 'PENDING',
  requestedById: 'u-1',
  requestedAt: new Date('2026-12-19T13:00:00Z'),
  decidedById: null,
  decidedAt: null,
  decisionNote: null,
  movementId: null,
  account: { id: 'acc-1', name: 'Caja 01', currency: 'PYG' },
  session: { status: 'OPEN' },
  ...over,
});

const cashier = { id: 'u-1', permissions: ['treasury:cash:operate'] };
const supervisor = {
  id: 'u-2',
  permissions: ['treasury:cash:operate', 'treasury:cash:approve'],
};

describe('CashSessionsService', () => {
  const setup = (
    opts: {
      account?: unknown;
      openByAccount?: unknown;
      openByUser?: unknown;
      session?: unknown;
      pending?: number;
      outflow?: unknown;
      mode?: 'PERMISSION' | 'APPROVAL';
      moduleActive?: boolean;
    } = {},
  ) => {
    const tx = { tx: true };
    const prisma = {
      $transaction: jest.fn((fn: (client: unknown) => unknown) => fn(tx)),
    };
    const sessions = {
      lockAccount: jest
        .fn()
        .mockResolvedValue(
          opts.account === undefined ? cashAccount() : opts.account,
        ),
      findOpenByAccount: jest
        .fn()
        .mockResolvedValue(opts.openByAccount ?? null),
      findOpenByUser: jest.fn().mockResolvedValue(opts.openByUser ?? null),
      findById: jest
        .fn()
        .mockResolvedValue(
          opts.session === undefined ? openSession() : opts.session,
        ),
      create: jest.fn((_tx, _t, data: Record<string, unknown>) =>
        Promise.resolve(openSession({ id: 'cs-new', ...data })),
      ),
      close: jest.fn().mockResolvedValue({}),
      countPending: jest.fn().mockResolvedValue(opts.pending ?? 0),
      totals: jest.fn().mockResolvedValue({ in: dec(0), out: dec(0) }),
      movements: jest.fn().mockResolvedValue([]),
      collectionsByMethod: jest.fn().mockResolvedValue([]),
      findAll: jest.fn().mockResolvedValue([]),
      outflowsOf: jest.fn().mockResolvedValue([]),
      createOutflow: jest.fn((_tx, _t, data: Record<string, unknown>) =>
        Promise.resolve(outflowRow({ ...data })),
      ),
      linkOutflowMovement: jest.fn((_tx, _t, id: string, movementId: string) =>
        Promise.resolve(
          outflowRow({
            id,
            movementId,
            status: 'APPROVED',
            decidedById: 'u-1',
          }),
        ),
      ),
      findOutflow: jest
        .fn()
        .mockResolvedValue(
          opts.outflow === undefined ? outflowRow() : opts.outflow,
        ),
      counterparts: jest
        .fn()
        .mockResolvedValue([{ id: 'vault', name: 'Caja fuerte' }]),
      accountNames: jest.fn().mockResolvedValue([]),
      decideOutflow: jest.fn(
        (_tx, _t, id: string, data: Record<string, unknown>) =>
          Promise.resolve(outflowRow({ id, ...data })),
      ),
    };
    const settings = {
      find: jest.fn().mockResolvedValue({
        requireCashSession: true,
        cashOutflowMode: opts.mode ?? 'PERMISSION',
      }),
    };
    const sources = {
      people: jest.fn().mockResolvedValue([
        { id: 'u-1', firstName: 'Ana', lastName: 'Gómez' },
        { id: 'u-2', firstName: 'Luis', lastName: 'Ríos' },
      ]),
      baseCurrency: jest.fn().mockResolvedValue('PYG'),
    };
    const ledger = {
      post: jest.fn().mockResolvedValue({ id: 'mov-1' }),
    };
    const accounts = {
      transferIn: jest.fn().mockResolvedValue({}),
      rateFor: jest.fn().mockResolvedValue(dec(1)),
    };
    const deposits = { send: jest.fn().mockResolvedValue({ id: 'dep-1' }) };
    const modules = {
      isActive: jest.fn().mockResolvedValue(opts.moduleActive ?? true),
    };
    const events = { emit: jest.fn() };
    const cashiers = {
      assertCanOpen: jest.fn().mockResolvedValue(undefined),
      byAccount: jest.fn().mockResolvedValue(new Map()),
    };
    const service = new CashSessionsService(
      prisma as never,
      sessions as never,
      settings as never,
      sources as never,
      ledger as never,
      accounts as never,
      deposits as never,
      modules as never,
      events as never,
      cashiers as never,
    );
    return {
      service,
      sessions,
      ledger,
      accounts,
      deposits,
      events,
      cashiers,
      tx,
    };
  };

  describe('abrir la caja', () => {
    it('opens with the counted cash equal to the balance and posts nothing', async () => {
      const { service, sessions, ledger, events } = setup();

      await service.open('t-1', 'u-1', {
        accountId: 'acc-1',
        count: pyg(500000),
      });

      expect(sessions.create).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        expect.objectContaining({
          accountId: 'acc-1',
          openedById: 'u-1',
          openedFromPos: false,
        }),
      );
      expect(ledger.post).not.toHaveBeenCalled();
      expect(events.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({ action: 'treasury.cash-session.opened' }),
      );
    });

    it('does not open a till that is not assigned to the cashier', async () => {
      const { service, sessions, cashiers } = setup();
      cashiers.assertCanOpen.mockRejectedValue(
        new ForbiddenException('Tu caja es Caja 2: solo podés abrir esa'),
      );

      await expect(
        service.open('t-1', 'u-1', { accountId: 'acc-1', count: pyg(500000) }),
      ).rejects.toThrow('Tu caja es Caja 2');
      expect(cashiers.assertCanOpen).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        'u-1',
        'acc-1',
      );
      expect(sessions.create).not.toHaveBeenCalled();
    });

    it('asks to explain a difference when the counted cash does not match', async () => {
      const { service, sessions } = setup();

      await expect(
        service.open('t-1', 'u-1', { accountId: 'acc-1', count: pyg(480000) }),
      ).rejects.toThrow(UnprocessableEntityException);
      expect(sessions.create).not.toHaveBeenCalled();
    });

    it('posts the shortage when the difference is explained', async () => {
      const { service, ledger } = setup();

      await service.open('t-1', 'u-1', {
        accountId: 'acc-1',
        count: pyg(480000),
        note: 'Faltaban billetes',
      });

      expect(ledger.post).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        expect.objectContaining({
          accountId: 'acc-1',
          direction: 'OUT',
          sourceType: 'CASH_COUNT',
          cashSessionId: 'cs-new',
          description: 'Faltante al abrir la caja: Faltaban billetes',
        }),
      );
      expect(ledger.post.mock.calls[0][2].amount.toString()).toBe('20000');
    });

    it('rejects a till that someone else has open', async () => {
      const { service } = setup({
        openByAccount: openSession({ openedById: 'u-2' }),
      });

      await expect(
        service.open('t-1', 'u-1', { accountId: 'acc-1', count: pyg(500000) }),
      ).rejects.toThrow('La caja Caja 01 ya está abierta por Luis Ríos');
    });

    it('rejects a second till for the same user', async () => {
      const { service } = setup({
        openByUser: openSession({
          id: 'cs-9',
          account: { ...openSession().account, name: 'Caja 02' },
        }),
      });

      await expect(
        service.open('t-1', 'u-1', { accountId: 'acc-1', count: pyg(500000) }),
      ).rejects.toThrow(ConflictException);
    });

    it('only opens active cash accounts', async () => {
      await expect(
        setup({ account: cashAccount({ type: 'BANK' }) }).service.open(
          't-1',
          'u-1',
          { accountId: 'acc-1', count: pyg(0) },
        ),
      ).rejects.toThrow('Solo las cuentas de efectivo se abren como caja');
      await expect(
        setup({ account: null }).service.open('t-1', 'u-1', {
          accountId: 'acc-x',
          count: pyg(0),
        }),
      ).rejects.toThrow('La caja no existe o está inactiva');
    });

    it('maps a concurrent opening to a conflict', async () => {
      const { service, sessions } = setup();
      sessions.create.mockRejectedValueOnce({ code: 'P2002' });

      await expect(
        service.open('t-1', 'u-1', { accountId: 'acc-1', count: pyg(500000) }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('abrir desde el POS', () => {
    it('does nothing when Tesorería is not active', async () => {
      const { service, sessions, tx } = setup({ moduleActive: false });

      await expect(
        service.openForPos(tx as never, 't-1', {
          accountId: 'acc-1',
          userId: 'u-1',
          count: pyg(500000),
        }),
      ).resolves.toBeNull();
      expect(sessions.create).not.toHaveBeenCalled();
    });

    it('reuses the till the cashier already has open on that account', async () => {
      const { service, sessions, tx } = setup({ openByUser: openSession() });

      await expect(
        service.openForPos(tx as never, 't-1', {
          accountId: 'acc-1',
          userId: 'u-1',
          count: pyg(500000),
        }),
      ).resolves.toEqual({ id: 'cs-1' });
      expect(sessions.create).not.toHaveBeenCalled();
    });

    it('opens a POS till and records the difference without asking for a note', async () => {
      const { service, sessions, ledger, tx } = setup();

      await expect(
        service.openForPos(tx as never, 't-1', {
          accountId: 'acc-1',
          userId: 'u-1',
          count: pyg(510000),
        }),
      ).resolves.toEqual({ id: 'cs-new' });
      expect(sessions.create.mock.calls[0][2]).toMatchObject({
        openedFromPos: true,
      });
      expect(ledger.post.mock.calls[0][2]).toMatchObject({
        direction: 'IN',
        description: 'Sobrante al abrir la caja',
      });
    });
  });

  describe('cerrar la caja', () => {
    it('closes balanced when the counted cash matches the expected', async () => {
      const { service, sessions, ledger } = setup();

      await service.close('t-1', cashier, 'cs-1', { count: pyg(500000) });

      expect(ledger.post).not.toHaveBeenCalled();
      expect(sessions.close).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        'cs-1',
        expect.objectContaining({ status: 'CLOSED', closedById: 'u-1' }),
      );
    });

    it('closes with a discrepancy and posts the surplus', async () => {
      const { service, sessions, ledger } = setup();

      await service.close('t-1', cashier, 'cs-1', {
        count: pyg(505000),
        note: 'Vuelto de más',
      });

      expect(ledger.post.mock.calls[0][2]).toMatchObject({
        direction: 'IN',
        sourceType: 'CASH_COUNT',
        description: 'Sobrante al cerrar la caja: Vuelto de más',
      });
      const data = sessions.close.mock.calls[0][3];
      expect(data.status).toBe('DISCREPANCY');
      expect(data.difference.toString()).toBe('5000');
    });

    it('asks to explain a difference at closing', async () => {
      await expect(
        setup().service.close('t-1', cashier, 'cs-1', { count: pyg(50) }),
      ).rejects.toThrow('Lo contado no coincide con lo esperado');
    });

    it('lets only the opener or an approver close it', async () => {
      const other = { id: 'u-3', permissions: ['treasury:cash:operate'] };
      await expect(
        setup().service.close('t-1', other, 'cs-1', { count: pyg(500000) }),
      ).rejects.toThrow(ForbiddenException);

      const { service, sessions } = setup();
      await service.close('t-1', supervisor, 'cs-1', { count: pyg(500000) });
      expect(sessions.close.mock.calls[0][3]).toMatchObject({
        closedById: 'u-2',
      });
    });

    it('blocks the closing while outflows wait for approval', async () => {
      await expect(
        setup({ pending: 1 }).service.close('t-1', cashier, 'cs-1', {
          count: pyg(500000),
        }),
      ).rejects.toThrow('Hay egresos pendientes de aprobación');
    });

    it('sends a till opened from the POS back to the POS', async () => {
      await expect(
        setup({ session: openSession({ openedFromPos: true }) }).service.close(
          't-1',
          cashier,
          'cs-1',
          { count: pyg(500000) },
        ),
      ).rejects.toThrow('cerrala desde ahí');
    });

    it('closes a POS till from the POS and returns expected and difference', async () => {
      const { service, tx } = setup({
        session: openSession({ openedFromPos: true }),
      });

      const closing = await service.closeForPos(tx as never, 't-1', {
        sessionId: 'cs-1',
        userId: 'u-1',
        count: pyg(490000),
      });

      expect(closing?.expected.toString()).toBe('500000');
      expect(closing?.difference.toString()).toBe('-10000');
    });

    it('previews the POS till with its cash in, cash out and withdrawals', async () => {
      const { service, sessions } = setup({
        session: openSession({
          openedFromPos: true,
          openingDeclared: dec(100000),
          account: {
            id: 'acc-1',
            name: 'Caja 01',
            currency: 'PYG',
            branchId: 'br-1',
            balance: dec(225000),
          },
        }),
      });
      sessions.totals.mockResolvedValue({ in: dec(155000), out: dec(30000) });
      sessions.outflowsOf.mockResolvedValue([
        {
          kind: 'WITHDRAWAL',
          reason: 'Retiro parcial',
          amount: dec(30000),
          status: 'APPROVED',
        },
      ]);

      const preview = await service.previewForPos('t-1', 'cs-1');

      expect(sessions.findById).toHaveBeenCalledWith('t-1', 'cs-1');
      expect(sessions.totals).toHaveBeenCalledWith('t-1', 'cs-1', 'acc-1');
      expect(preview?.opening.toString()).toBe('100000');
      expect(preview?.cashIn.toString()).toBe('155000');
      expect(preview?.cashOut.toString()).toBe('30000');
      expect(preview?.expected.toString()).toBe('225000');
      expect(preview?.outflows).toHaveLength(1);
    });

    it('previews nothing when the till is already closed', async () => {
      const { service } = setup({ session: openSession({ status: 'CLOSED' }) });

      await expect(service.previewForPos('t-1', 'cs-1')).resolves.toBeNull();
    });

    it('returns nothing to the POS when its till was already closed', async () => {
      const { service, sessions, tx } = setup({
        session: openSession({ status: 'CLOSED' }),
      });

      await expect(
        service.closeForPos(tx as never, 't-1', {
          sessionId: 'cs-1',
          userId: 'u-1',
          count: pyg(0),
        }),
      ).resolves.toBeNull();
      expect(sessions.close).not.toHaveBeenCalled();
    });

    it('lets whoever closes the POS close its till', async () => {
      const { service, sessions, tx } = setup({
        session: openSession({ openedFromPos: true }),
      });

      await service.closeForPos(tx as never, 't-1', {
        sessionId: 'cs-1',
        userId: 'u-3',
        count: pyg(500000),
      });

      expect(sessions.close.mock.calls[0][3]).toMatchObject({
        closedById: 'u-3',
      });
    });

    it('rejects closing a till that is already closed', async () => {
      await expect(
        setup({ session: openSession({ status: 'CLOSED' }) }).service.close(
          't-1',
          cashier,
          'cs-1',
          { count: pyg(0) },
        ),
      ).rejects.toThrow('Esta caja ya está cerrada');
    });
  });

  describe('egresos de caja', () => {
    const dto = {
      kind: 'WITHDRAWAL' as const,
      amount: 100000,
      reason: ' Retiro para depósito ',
    };

    it('pays it right away when the company works by permission', async () => {
      const { service, sessions, ledger } = setup();

      const result = await service.registerOutflow('t-1', cashier, 'cs-1', dto);

      expect(sessions.createOutflow.mock.calls[0][2]).toMatchObject({
        status: 'APPROVED',
        reason: 'Retiro para depósito',
        decidedById: 'u-1',
      });
      expect(ledger.post.mock.calls[0][2]).toMatchObject({
        direction: 'OUT',
        sourceType: 'CASH_OUTFLOW',
        cashSessionId: 'cs-1',
        description: 'Retiro: Retiro para depósito',
      });
      expect(sessions.linkOutflowMovement).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        'out-1',
        'mov-1',
      );
      expect(result.status).toBe('APPROVED');
    });

    it('leaves it pending when it needs a supervisor', async () => {
      const { service, sessions, ledger } = setup({ mode: 'APPROVAL' });

      const result = await service.registerOutflow('t-1', cashier, 'cs-1', dto);

      expect(sessions.createOutflow.mock.calls[0][2]).toMatchObject({
        status: 'PENDING',
        decidedById: null,
      });
      expect(ledger.post).not.toHaveBeenCalled();
      expect(result.status).toBe('PENDING');
    });

    it('pays right away when an approver registers it, even in approval mode', async () => {
      const { service, ledger } = setup({
        mode: 'APPROVAL',
        session: openSession({ openedById: 'u-2' }),
      });

      await service.registerOutflow('t-1', supervisor, 'cs-1', dto);

      expect(ledger.post).toHaveBeenCalled();
    });

    it('does not take out more cash than the till holds', async () => {
      await expect(
        setup().service.registerOutflow('t-1', cashier, 'cs-1', {
          ...dto,
          amount: 600000,
        }),
      ).rejects.toThrow('No hay suficiente efectivo en la caja');
    });

    it('only the opener or an approver registers outflows of a till', async () => {
      await expect(
        setup().service.registerOutflow(
          't-1',
          { id: 'u-3', permissions: ['treasury:cash:operate'] },
          'cs-1',
          dto,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects outflows on a closed till', async () => {
      await expect(
        setup({
          session: openSession({ status: 'CLOSED' }),
        }).service.registerOutflow('t-1', cashier, 'cs-1', dto),
      ).rejects.toThrow('La caja no está abierta');
    });
  });

  describe('aprobar egresos', () => {
    it('pays the outflow when a supervisor approves it', async () => {
      const { service, sessions, ledger } = setup();

      await service.decideOutflow('t-1', supervisor, 'out-1', true, ' ok ');

      expect(ledger.post.mock.calls[0][2]).toMatchObject({
        sourceType: 'CASH_OUTFLOW',
        sourceId: 'out-1',
        createdById: 'u-2',
      });
      expect(sessions.decideOutflow.mock.calls[0][3]).toMatchObject({
        status: 'APPROVED',
        decidedById: 'u-2',
        decisionNote: 'ok',
        movementId: 'mov-1',
      });
    });

    it('rejects without moving money', async () => {
      const { service, sessions, ledger } = setup();

      await service.decideOutflow('t-1', supervisor, 'out-1', false);

      expect(ledger.post).not.toHaveBeenCalled();
      expect(sessions.decideOutflow.mock.calls[0][3]).toMatchObject({
        status: 'REJECTED',
      });
    });

    it('does not let anyone approve their own outflow', async () => {
      await expect(
        setup({
          outflow: outflowRow({ requestedById: 'u-2' }),
        }).service.decideOutflow('t-1', supervisor, 'out-1', true),
      ).rejects.toThrow('No podés aprobar tu propio egreso');
    });

    it('does not decide an outflow twice', async () => {
      await expect(
        setup({
          outflow: outflowRow({ status: 'APPROVED' }),
        }).service.decideOutflow('t-1', supervisor, 'out-1', false),
      ).rejects.toThrow('Este egreso ya se resolvió');
    });

    it('does not pay an outflow of a till that already closed', async () => {
      await expect(
        setup({
          outflow: outflowRow({ session: { status: 'CLOSED' } }),
        }).service.decideOutflow('t-1', supervisor, 'out-1', true),
      ).rejects.toThrow('La caja de este egreso ya se cerró');
    });
  });

  describe('arqueo, fondo y depósito', () => {
    it('asks to count by bills and coins in guaraníes', async () => {
      const { service, sessions } = setup();
      await expect(
        service.open('t-1', 'u-1', { accountId: 'acc-1', declared: 500000 }),
      ).rejects.toThrow('billetes y monedas');
      await expect(
        service.open('t-1', 'u-1', {
          accountId: 'acc-1',
          count: [{ kind: 'BILL', value: 3000, quantity: 1 }],
        }),
      ).rejects.toThrow('no existe');
      expect(sessions.create).not.toHaveBeenCalled();
    });

    it('keeps the count of the opening', async () => {
      const { service, sessions } = setup();
      await service.open('t-1', 'u-1', {
        accountId: 'acc-1',
        count: [
          { kind: 'BILL', value: 100000, quantity: 5 },
          { kind: 'COIN', value: 50, quantity: 0 },
        ],
      });
      expect(sessions.create).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        expect.objectContaining({
          openingDeclared: dec(500000),
          openingCount: [{ kind: 'BILL', value: '100000', quantity: 5 }],
          fundAmount: null,
        }),
      );
    });

    it('takes the fund from another account and expects it in the till', async () => {
      const { service, sessions, accounts, ledger } = setup({
        account: cashAccount({ balance: dec(0) }),
      });
      await service.open('t-1', 'u-1', {
        accountId: 'acc-1',
        count: pyg(300000),
        fund: { amount: 300000, fromAccountId: 'vault' },
      });
      expect(accounts.transferIn).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        'u-1',
        expect.objectContaining({
          fromAccountId: 'vault',
          toAccountId: 'acc-1',
          amount: 300000,
        }),
      );
      expect(ledger.post).not.toHaveBeenCalled();
      expect(sessions.create).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        expect.objectContaining({
          openingExpected: dec(300000),
          fundAmount: dec(300000),
          fundAccountId: 'vault',
          fundOrigin: null,
        }),
      );
    });

    it('records a fund from outside Tesorería with its origin', async () => {
      const { service, sessions, ledger } = setup({
        account: cashAccount({ balance: dec(0) }),
      });
      await service.open('t-1', 'u-1', {
        accountId: 'acc-1',
        count: pyg(200000),
        fund: { amount: 200000, origin: ' Aporte del dueño ' },
      });
      expect(ledger.post).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        expect.objectContaining({
          direction: 'IN',
          sourceType: 'CASH_FUND',
          description: 'Fondo de caja: Aporte del dueño',
          cashSessionId: null,
        }),
      );
      expect(sessions.create).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        expect.objectContaining({ fundOrigin: 'Aporte del dueño' }),
      );
    });

    it('needs exactly one origin for the fund, from an allowed account', async () => {
      const zero = { account: cashAccount({ balance: dec(0) }) };
      const open = (fund: Record<string, unknown>) =>
        setup(zero).service.open('t-1', 'u-1', {
          accountId: 'acc-1',
          count: pyg(100000),
          fund: { amount: 100000, ...fund },
        });
      await expect(open({})).rejects.toThrow('de dónde viene');
      await expect(
        open({ fromAccountId: 'vault', origin: 'Aporte' }),
      ).rejects.toThrow('de dónde viene');
      await expect(open({ fromAccountId: 'bank-usd' })).rejects.toThrow(
        'en PYG',
      );
    });

    it('sends what does not stay in the till as a deposit to confirm, after closing', async () => {
      const { service, sessions, accounts, deposits } = setup();
      await service.close('t-1', cashier, 'cs-1', {
        count: pyg(500000),
        keep: 100000,
        depositAccountId: 'vault',
      });
      expect(sessions.close).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        'cs-1',
        expect.objectContaining({
          keptAmount: dec(100000),
          depositAccountId: 'vault',
          depositAmount: dec(400000),
          closingCount: [{ kind: 'BILL', value: '100000', quantity: 5 }],
        }),
      );
      expect(deposits.send).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        expect.objectContaining({
          sessionId: 'cs-1',
          till: expect.objectContaining({ id: 'acc-1' }),
          toAccountId: 'vault',
          toAccountName: 'Caja fuerte',
          amount: dec(400000),
          userId: 'u-1',
        }),
      );
      expect(accounts.transferIn).not.toHaveBeenCalled();
      expect(sessions.close.mock.invocationCallOrder[0]).toBeLessThan(
        deposits.send.mock.invocationCallOrder[0],
      );
    });

    it('needs a destination for the cash that leaves and cannot keep more than counted', async () => {
      const close = (dto: Record<string, unknown>) =>
        setup().service.close('t-1', cashier, 'cs-1', {
          count: pyg(500000),
          ...dto,
        });
      await expect(close({ keep: 100000 })).rejects.toThrow('Elegí la cuenta');
      await expect(close({ keep: 600000 })).rejects.toThrow('no puede ser más');
    });

    it('leaves everything in the till when nothing is said', async () => {
      const { service, sessions, deposits } = setup();
      await service.close('t-1', cashier, 'cs-1', { count: pyg(500000) });
      expect(sessions.close).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        'cs-1',
        expect.objectContaining({
          keptAmount: dec(500000),
          depositAccountId: null,
          depositAmount: null,
        }),
      );
      expect(deposits.send).not.toHaveBeenCalled();
    });

    it('takes only the total in currencies without denominations', async () => {
      const brl = cashAccount({ currency: 'BRL' });
      const { service, sessions } = setup({ account: brl });
      await expect(
        service.open('t-1', 'u-1', { accountId: 'acc-1' }),
      ).rejects.toThrow('efectivo contado');
      await service.open('t-1', 'u-1', {
        accountId: 'acc-1',
        declared: 500000,
      });
      expect(sessions.create).toHaveBeenCalledWith(
        expect.anything(),
        't-1',
        expect.objectContaining({
          openingDeclared: dec(500000),
          openingCount: Prisma.DbNull,
        }),
      );
    });
  });

  describe('consultas', () => {
    it('shows a cashier only their own sessions', async () => {
      const { service, sessions } = setup();

      await service.list('t-1', cashier, {});
      await service.list('t-1', supervisor, {});

      expect(sessions.findAll).toHaveBeenNthCalledWith(1, 't-1', {
        openedById: 'u-1',
      });
      expect(sessions.findAll).toHaveBeenNthCalledWith(2, 't-1', {
        openedById: undefined,
      });
    });

    it('hides the session of another cashier', async () => {
      await expect(
        setup({ session: openSession({ openedById: 'u-2' }) }).service.detail(
          't-1',
          cashier,
          'cs-1',
        ),
      ).rejects.toThrow('Sesión de caja no encontrada');
    });

    it('defaults to requiring the till and outflows by permission', async () => {
      const { service } = setup();
      Object.assign(service, {
        settings: { find: jest.fn().mockResolvedValue(null) },
      });

      await expect(service.getSettings('t-1')).resolves.toEqual({
        requireCashSession: true,
        cashOutflowMode: 'PERMISSION',
      });
    });
  });
});
