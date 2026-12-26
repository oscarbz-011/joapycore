import { Prisma } from '@prisma/client';
import { CashDepositsService } from './cash-deposits.service';

const dec = (v: number | string) => new Prisma.Decimal(v);

const depositRow = (over: Record<string, unknown> = {}) => ({
  id: 'dep-1',
  tenantId: 't-1',
  sessionId: 'cs-1',
  fromAccountId: 'till',
  toAccountId: 'vault',
  amount: dec(400000),
  status: 'PENDING',
  sentById: 'u-1',
  sentAt: new Date('2026-12-20T20:00:00Z'),
  receivedAmount: null,
  difference: null,
  decidedById: null,
  decidedAt: null,
  decisionNote: null,
  fromAccount: { id: 'till', name: 'Caja 1', currency: 'PYG' },
  toAccount: { id: 'vault', name: 'Bóveda', currency: 'PYG', isActive: true },
  session: { id: 'cs-1', closedAt: new Date() },
  ...over,
});

describe('CashDepositsService', () => {
  const supervisor = { id: 'u-2' };

  const setup = (
    opts: {
      deposit?: ReturnType<typeof depositRow> | null;
      claimed?: boolean;
      owner?: boolean;
    } = {},
  ) => {
    const tx = {};
    const prisma = {
      $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)),
    };
    const deposits = {
      create: jest.fn().mockResolvedValue({ id: 'dep-1' }),
      linkOut: jest.fn().mockResolvedValue({}),
      findById: jest
        .fn()
        .mockResolvedValue(
          opts.deposit === undefined ? depositRow() : opts.deposit,
        ),
      findAll: jest.fn().mockResolvedValue([depositRow()]),
      claim: jest.fn().mockResolvedValue(opts.claimed ?? true),
      linkResolution: jest.fn(
        (_tx, _t, _id: string, data: Record<string, unknown>) =>
          Promise.resolve(depositRow({ status: 'CONFIRMED', ...data })),
      ),
    };
    const sources = {
      people: jest.fn().mockResolvedValue([
        { id: 'u-1', firstName: 'Juan', lastName: 'Pérez' },
        { id: 'u-2', firstName: 'Ana', lastName: 'Gómez' },
      ]),
      baseCurrency: jest.fn().mockResolvedValue('PYG'),
      isOwner: jest.fn().mockResolvedValue(opts.owner ?? false),
    };
    const ledger = { post: jest.fn().mockResolvedValue({ id: 'mov-9' }) };
    const accounts = { rateFor: jest.fn().mockResolvedValue(dec(1)) };
    const events = { emit: jest.fn() };
    const service = new CashDepositsService(
      prisma as never,
      deposits as never,
      sources as never,
      ledger as never,
      accounts as never,
      events as never,
    );
    return { service, deposits, ledger, events, tx, sources };
  };

  it('takes the cash out of the till when sending, outside any session', async () => {
    const { service, deposits, ledger, tx } = setup();
    await service.send(tx as never, 't-1', {
      sessionId: 'cs-1',
      till: { id: 'till', name: 'Caja 1', currency: 'PYG' },
      toAccountId: 'vault',
      toAccountName: 'Bóveda',
      amount: dec(400000),
      userId: 'u-1',
    });
    expect(deposits.create).toHaveBeenCalledWith(
      tx,
      't-1',
      expect.objectContaining({
        sessionId: 'cs-1',
        fromAccountId: 'till',
        toAccountId: 'vault',
        amount: dec(400000),
        sentById: 'u-1',
      }),
    );
    expect(ledger.post).toHaveBeenCalledTimes(1);
    expect(ledger.post).toHaveBeenCalledWith(
      tx,
      't-1',
      expect.objectContaining({
        accountId: 'till',
        direction: 'OUT',
        amount: dec(400000),
        sourceType: 'CASH_DEPOSIT',
        sourceId: 'dep-1',
        cashSessionId: null,
      }),
    );
    expect(deposits.linkOut).toHaveBeenCalledWith(tx, 't-1', 'dep-1', 'mov-9');
  });

  it('puts the money in the destination only when someone else confirms it', async () => {
    const { service, deposits, ledger } = setup();
    const result = await service.confirm('t-1', supervisor, 'dep-1', {});
    expect(deposits.claim).toHaveBeenCalledWith(
      expect.anything(),
      't-1',
      'dep-1',
      expect.objectContaining({
        status: 'CONFIRMED',
        decidedById: 'u-2',
        receivedAmount: dec(400000),
        difference: dec(0),
      }),
    );
    expect(ledger.post).toHaveBeenCalledWith(
      expect.anything(),
      't-1',
      expect.objectContaining({
        accountId: 'vault',
        direction: 'IN',
        amount: dec(400000),
        sourceType: 'CASH_DEPOSIT',
        cashSessionId: null,
      }),
    );
    expect(result.status).toBe('CONFIRMED');
  });

  it('records what actually arrived and asks why when it is less', async () => {
    const { service, deposits, ledger } = setup();
    await expect(
      service.confirm('t-1', supervisor, 'dep-1', { receivedAmount: 390000 }),
    ).rejects.toThrow('explicá la diferencia');
    await expect(
      service.confirm('t-1', supervisor, 'dep-1', { receivedAmount: 500000 }),
    ).rejects.toThrow('más de lo que se envió');
    expect(ledger.post).not.toHaveBeenCalled();

    await service.confirm('t-1', supervisor, 'dep-1', {
      receivedAmount: 390000,
      note: 'Faltó un billete de 10.000',
    });
    expect(deposits.claim).toHaveBeenCalledWith(
      expect.anything(),
      't-1',
      'dep-1',
      expect.objectContaining({
        receivedAmount: dec(390000),
        difference: dec(-10000),
        decisionNote: 'Faltó un billete de 10.000',
      }),
    );
    expect(ledger.post).toHaveBeenCalledWith(
      expect.anything(),
      't-1',
      expect.objectContaining({ amount: dec(390000) }),
    );
  });

  it('does not let the cashier confirm their own deposit', async () => {
    const { service, deposits } = setup();
    await expect(
      service.confirm('t-1', { id: 'u-1' }, 'dep-1', {}),
    ).rejects.toThrow('Otra persona');
    expect(deposits.claim).not.toHaveBeenCalled();
  });

  it('lets the Owner confirm a deposit they sent', async () => {
    const { service, deposits, ledger, sources, tx } = setup({ owner: true });
    await service.confirm('t-1', { id: 'u-1' }, 'dep-1', {});
    expect(sources.isOwner).toHaveBeenCalledWith('t-1', 'u-1', tx);
    expect(deposits.claim).toHaveBeenCalled();
    expect(ledger.post).toHaveBeenCalledWith(
      tx,
      't-1',
      expect.objectContaining({ accountId: 'vault', direction: 'IN' }),
    );
  });

  it('lets the Owner reject a deposit they sent', async () => {
    const { service, deposits } = setup({ owner: true });
    await service.reject('t-1', { id: 'u-1' }, 'dep-1', 'No llegó');
    expect(deposits.claim).toHaveBeenCalled();
  });

  it('resolves a deposit only once', async () => {
    await expect(
      setup({ deposit: depositRow({ status: 'CONFIRMED' }) }).service.confirm(
        't-1',
        supervisor,
        'dep-1',
        {},
      ),
    ).rejects.toThrow('ya se resolvió');

    const raced = setup({ claimed: false });
    await expect(
      raced.service.confirm('t-1', supervisor, 'dep-1', {}),
    ).rejects.toThrow('ya se resolvió');
    expect(raced.ledger.post).not.toHaveBeenCalled();
  });

  it('cannot confirm into an inactive account', async () => {
    const { service } = setup({
      deposit: depositRow({
        toAccount: {
          id: 'vault',
          name: 'Bóveda',
          currency: 'PYG',
          isActive: false,
        },
      }),
    });
    await expect(
      service.confirm('t-1', supervisor, 'dep-1', {}),
    ).rejects.toThrow('inactiva');
  });

  it('returns the cash to the till when rejected, with a reason', async () => {
    const { service, deposits, ledger } = setup();
    await expect(
      service.reject('t-1', supervisor, 'dep-1', '  '),
    ).rejects.toThrow('por qué');
    await service.reject('t-1', supervisor, 'dep-1', 'Cuenta equivocada');
    expect(deposits.claim).toHaveBeenCalledWith(
      expect.anything(),
      't-1',
      'dep-1',
      expect.objectContaining({
        status: 'REJECTED',
        decisionNote: 'Cuenta equivocada',
      }),
    );
    expect(ledger.post).toHaveBeenCalledWith(
      expect.anything(),
      't-1',
      expect.objectContaining({
        accountId: 'till',
        direction: 'IN',
        amount: dec(400000),
        cashSessionId: null,
      }),
    );
    expect(deposits.linkResolution).toHaveBeenCalledWith(
      expect.anything(),
      't-1',
      'dep-1',
      { returnMovementId: 'mov-9' },
    );
  });

  it('is not found in another company', async () => {
    const { service } = setup({ deposit: null });
    await expect(
      service.confirm('t-2', supervisor, 'dep-1', {}),
    ).rejects.toThrow('no encontrado');
  });
});
