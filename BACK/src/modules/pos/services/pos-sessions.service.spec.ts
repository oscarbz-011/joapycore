import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PosSessionsService } from './pos-sessions.service';

function makeSession(overrides = {}) {
  return {
    id: 'session-1',
    tenantId: 'tenant-1',
    terminalId: 'terminal-1',
    cashierId: 'user-1',
    status: 'OPEN',
    openingCash: 500_000,
    closingCash: null,
    expectedCash: null,
    difference: null,
    openedAt: new Date(),
    closedAt: null,
    ...overrides,
  };
}

describe('PosSessionsService', () => {
  let service: PosSessionsService;
  let sources: { sumCashPayments: jest.Mock };
  let posSessionsRepository: {
    findActiveByTerminal: jest.Mock;
    findActiveByCashier: jest.Mock;
    findById: jest.Mock;
    findAll: jest.Mock;
    create: jest.Mock;
    close: jest.Mock;
    linkCashSession: jest.Mock;
  };
  let cashSessions: {
    openForPos: jest.Mock;
    previewForPos: jest.Mock;
    closeForPos: jest.Mock;
  };
  const tx = { tx: true };
  let posTerminalsService: { findOne: jest.Mock };
  let eventEmitter: { emit: jest.Mock };
  let billing: { findSeries: jest.Mock };

  beforeEach(() => {
    sources = { sumCashPayments: jest.fn() };
    posSessionsRepository = {
      findActiveByTerminal: jest.fn(),
      findActiveByCashier: jest.fn(),
      findById: jest.fn(),
      findAll: jest.fn(),
      create: jest.fn(),
      close: jest.fn(),
      linkCashSession: jest.fn((_t, id, cashSessionId) =>
        Promise.resolve(makeSession({ id, cashSessionId })),
      ),
    };
    cashSessions = {
      openForPos: jest.fn().mockResolvedValue({ id: 'till-1' }),
      previewForPos: jest.fn(),
      closeForPos: jest.fn(),
    };
    posTerminalsService = {
      findOne: jest.fn().mockResolvedValue({ id: 'terminal-1' }),
    };
    eventEmitter = { emit: jest.fn() };
    billing = { findSeries: jest.fn() };

    service = new PosSessionsService(
      posSessionsRepository as any,
      posTerminalsService as any,
      eventEmitter as any,
      billing as any,
      sources as any,
      { $transaction: (fn: (client: unknown) => unknown) => fn(tx) } as any,
      cashSessions,
    );
  });

  describe('findAll', () => {
    it('limits a cashier to the sessions they opened', async () => {
      await service.findAll(
        'tenant-1',
        { kind: 'own', userId: 'cashier-1' },
        { status: 'OPEN' },
      );
      expect(posSessionsRepository.findAll).toHaveBeenCalledWith('tenant-1', {
        status: 'OPEN',
        cashierId: 'cashier-1',
      });
    });

    it('lists every session for whoever manages them', async () => {
      await service.findAll('tenant-1', { kind: 'all' });
      expect(posSessionsRepository.findAll).toHaveBeenCalledWith('tenant-1', {
        cashierId: undefined,
      });
    });
  });

  describe('getActive', () => {
    it('includes the invoice series of the cash register', async () => {
      posSessionsRepository.findActiveByCashier.mockResolvedValue(
        makeSession({ terminal: { invoiceSeriesId: 'series-1' } }),
      );
      billing.findSeries.mockResolvedValue({
        id: 'series-1',
        modality: 'PREPRINTED',
      });

      const session = await service.getActive('tenant-1', 'user-1');

      expect(billing.findSeries).toHaveBeenCalledWith('tenant-1', 'series-1');
      expect(session?.invoiceSeries).toEqual({
        id: 'series-1',
        modality: 'PREPRINTED',
      });
    });

    it('returns no series when the cash register has none', async () => {
      posSessionsRepository.findActiveByCashier.mockResolvedValue(
        makeSession({ terminal: { invoiceSeriesId: null } }),
      );

      const session = await service.getActive('tenant-1', 'user-1');

      expect(billing.findSeries).not.toHaveBeenCalled();
      expect(session?.invoiceSeries).toBeNull();
    });

    it('returns null without an open session', async () => {
      posSessionsRepository.findActiveByCashier.mockResolvedValue(null);
      await expect(service.getActive('tenant-1', 'user-1')).resolves.toBeNull();
    });
  });

  describe('open', () => {
    it('throws when the terminal already has an OPEN session', async () => {
      posSessionsRepository.findActiveByTerminal.mockResolvedValue(
        makeSession(),
      );

      await expect(
        service.open(
          'tenant-1',
          { terminalId: 'terminal-1', openingCash: 500_000 },
          'user-1',
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(posSessionsRepository.create).not.toHaveBeenCalled();
    });

    it('creates a session and emits pos.session.opened', async () => {
      posSessionsRepository.findActiveByTerminal.mockResolvedValue(null);
      posSessionsRepository.create.mockResolvedValue(makeSession());

      const result = await service.open(
        'tenant-1',
        { terminalId: 'terminal-1', openingCash: 500_000 },
        'user-1',
      );

      expect(result.id).toBe('session-1');
      expect(posSessionsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        { terminalId: 'terminal-1', cashierId: 'user-1', openingCash: 500_000 },
        tx,
      );
      expect(cashSessions.openForPos).not.toHaveBeenCalled();
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'pos.session.opened',
        expect.objectContaining({
          tenantId: 'tenant-1',
          sessionId: 'session-1',
        }),
      );
    });
  });

  describe('caja de Tesorería de la terminal', () => {
    it('opens the till of the terminal account in the same transaction', async () => {
      posTerminalsService.findOne.mockResolvedValue({
        id: 'terminal-1',
        financialAccountId: 'acc-1',
      });
      posSessionsRepository.findActiveByTerminal.mockResolvedValue(null);
      posSessionsRepository.create.mockResolvedValue(makeSession());

      const result = await service.open(
        'tenant-1',
        { terminalId: 'terminal-1', openingCash: 500_000 },
        'user-1',
      );

      expect(cashSessions.openForPos).toHaveBeenCalledWith(tx, 'tenant-1', {
        accountId: 'acc-1',
        userId: 'user-1',
        declared: 500_000,
      });
      expect(posSessionsRepository.linkCashSession).toHaveBeenCalledWith(
        'tenant-1',
        'session-1',
        'till-1',
        tx,
      );
      expect(result).toMatchObject({ cashSessionId: 'till-1' });
    });

    it('takes the opening amount from the count and passes count and fund to the till', async () => {
      posTerminalsService.findOne.mockResolvedValue({
        id: 'terminal-1',
        financialAccountId: 'acc-1',
      });
      posSessionsRepository.findActiveByTerminal.mockResolvedValue(null);
      posSessionsRepository.create.mockResolvedValue(makeSession());
      const count = [
        { kind: 'BILL' as const, value: 100_000, quantity: 3 },
        { kind: 'COIN' as const, value: 500, quantity: 2 },
      ];
      const fund = { amount: 301_000, fromAccountId: 'vault' };

      await service.open(
        'tenant-1',
        { terminalId: 'terminal-1', openingCash: 1, count, fund },
        'user-1',
      );

      expect(posSessionsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ openingCash: 301_000 }),
        tx,
      );
      expect(cashSessions.openForPos).toHaveBeenCalledWith(tx, 'tenant-1', {
        accountId: 'acc-1',
        userId: 'user-1',
        count,
        declared: 301_000,
        fund,
      });
    });

    it('rejects a count with bills that do not exist', async () => {
      posSessionsRepository.findActiveByTerminal.mockResolvedValue(null);
      await expect(
        service.open(
          'tenant-1',
          {
            terminalId: 'terminal-1',
            openingCash: 0,
            count: [{ kind: 'BILL', value: 3_000, quantity: 1 }],
          },
          'user-1',
        ),
      ).rejects.toThrow(UnprocessableEntityException);
      expect(posSessionsRepository.create).not.toHaveBeenCalled();
    });

    it('keeps the POS session alone when Tesorería is not active', async () => {
      posTerminalsService.findOne.mockResolvedValue({
        id: 'terminal-1',
        financialAccountId: 'acc-1',
      });
      posSessionsRepository.findActiveByTerminal.mockResolvedValue(null);
      posSessionsRepository.create.mockResolvedValue(makeSession());
      cashSessions.openForPos.mockResolvedValue(null);

      const result = await service.open(
        'tenant-1',
        { terminalId: 'terminal-1', openingCash: 500_000 },
        'user-1',
      );

      expect(posSessionsRepository.linkCashSession).not.toHaveBeenCalled();
      expect(result.id).toBe('session-1');
    });

    it('takes expected and difference from the till when closing', async () => {
      posSessionsRepository.findById.mockResolvedValue(
        makeSession({ cashSessionId: 'till-1' }),
      );
      cashSessions.closeForPos.mockResolvedValue({
        expected: '820000',
        difference: '-5000',
      });
      posSessionsRepository.close.mockImplementation((_t, id, data) =>
        Promise.resolve({ id, ...data }),
      );

      const result = await service.close(
        'tenant-1',
        'session-1',
        { closingCash: 815_000, notes: 'Faltó cambio' },
        'user-2',
      );

      expect(cashSessions.closeForPos).toHaveBeenCalledWith(tx, 'tenant-1', {
        sessionId: 'till-1',
        userId: 'user-2',
        declared: 815_000,
        note: 'Faltó cambio',
      });
      expect(sources.sumCashPayments).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        expectedCash: 820_000,
        difference: -5_000,
        status: 'DISCREPANCY',
      });
    });

    it('closes the till with its count and sends the rest to the deposit account', async () => {
      posSessionsRepository.findById.mockResolvedValue(
        makeSession({ cashSessionId: 'till-1' }),
      );
      cashSessions.closeForPos.mockResolvedValue({
        expected: '200000',
        difference: '0',
      });
      posSessionsRepository.close.mockImplementation((_t, id, data) =>
        Promise.resolve({ id, ...data }),
      );
      const count = [{ kind: 'BILL' as const, value: 100_000, quantity: 2 }];

      const result = await service.close(
        'tenant-1',
        'session-1',
        { closingCash: 0, count, keep: 50_000, depositAccountId: 'vault' },
        'user-2',
      );

      expect(cashSessions.closeForPos).toHaveBeenCalledWith(tx, 'tenant-1', {
        sessionId: 'till-1',
        userId: 'user-2',
        count,
        declared: 200_000,
        keep: 50_000,
        depositAccountId: 'vault',
      });
      expect(result).toMatchObject({ closingCash: 200_000, status: 'CLOSED' });
    });

    it('falls back to the POS count when the till was already closed', async () => {
      posSessionsRepository.findById.mockResolvedValue(
        makeSession({ cashSessionId: 'till-1', openingCash: 500_000 }),
      );
      cashSessions.closeForPos.mockResolvedValue(null);
      sources.sumCashPayments.mockResolvedValue({ _sum: { amount: 100_000 } });
      posSessionsRepository.close.mockImplementation((_t, id, data) =>
        Promise.resolve({ id, ...data }),
      );

      const result = await service.close(
        'tenant-1',
        'session-1',
        { closingCash: 600_000 },
        'user-1',
      );

      expect(result).toMatchObject({ expectedCash: 600_000, status: 'CLOSED' });
    });
  });

  describe('closingPreview', () => {
    it('adds the cash sales to the opening when there is no treasury till', async () => {
      posSessionsRepository.findById.mockResolvedValue(
        makeSession({ openingCash: 100_000 }),
      );
      sources.sumCashPayments.mockResolvedValue({
        _sum: { amount: 155_000 },
      });

      await expect(
        service.closingPreview('tenant-1', 'session-1'),
      ).resolves.toEqual({
        openingCash: 100_000,
        cashIn: 155_000,
        cashOut: 0,
        expectedCash: 255_000,
        outflows: [],
      });
      expect(sources.sumCashPayments).toHaveBeenCalledWith(
        'tenant-1',
        'session-1',
      );
    });

    it('shows the withdrawals of the treasury till', async () => {
      posSessionsRepository.findById.mockResolvedValue(
        makeSession({ openingCash: 100_000, cashSessionId: 'till-1' }),
      );
      cashSessions.previewForPos.mockResolvedValue({
        opening: 100_000,
        cashIn: 155_000,
        cashOut: 30_000,
        expected: 225_000,
        outflows: [
          {
            kind: 'WITHDRAWAL',
            reason: 'Retiro parcial',
            amount: 30_000,
            status: 'APPROVED',
          },
        ],
      });

      const preview = await service.closingPreview('tenant-1', 'session-1');

      expect(cashSessions.previewForPos).toHaveBeenCalledWith(
        'tenant-1',
        'till-1',
      );
      expect(preview).toMatchObject({
        cashOut: 30_000,
        expectedCash: 225_000,
        outflows: [{ reason: 'Retiro parcial', amount: 30_000 }],
      });
      expect(sources.sumCashPayments).not.toHaveBeenCalled();
    });

    it('does not preview a closed session', async () => {
      posSessionsRepository.findById.mockResolvedValue(
        makeSession({ status: 'CLOSED' }),
      );

      await expect(
        service.closingPreview('tenant-1', 'session-1'),
      ).rejects.toThrow('Esta sesión ya está cerrada');
    });

    it('does not find a session of another company', async () => {
      posSessionsRepository.findById.mockResolvedValue(null);

      await expect(
        service.closingPreview('tenant-2', 'session-1'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(posSessionsRepository.findById).toHaveBeenCalledWith(
        'tenant-2',
        'session-1',
      );
    });
  });

  describe('close', () => {
    it('throws NotFoundException when the session does not exist', async () => {
      posSessionsRepository.findById.mockResolvedValue(null);

      await expect(
        service.close('tenant-1', 'ghost', { closingCash: 0 }, 'user-1'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('throws when the session is already closed', async () => {
      posSessionsRepository.findById.mockResolvedValue(
        makeSession({ status: 'CLOSED' }),
      );

      await expect(
        service.close(
          'tenant-1',
          'session-1',
          { closingCash: 500_000 },
          'user-1',
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('closes as CLOSED when counted cash matches expected cash exactly', async () => {
      posSessionsRepository.findById.mockResolvedValue(
        makeSession({ openingCash: 500_000 }),
      );
      sources.sumCashPayments.mockResolvedValue({
        _sum: { amount: 150_000 },
      });
      posSessionsRepository.close.mockImplementation((_t, id, data) =>
        Promise.resolve({ id, ...data }),
      );

      const result = await service.close(
        'tenant-1',
        'session-1',
        { closingCash: 650_000 },
        'user-1',
      );

      expect(posSessionsRepository.close).toHaveBeenCalledWith(
        'tenant-1',
        'session-1',
        expect.objectContaining({
          expectedCash: 650_000,
          difference: 0,
          status: 'CLOSED',
        }),
        tx,
      );
      expect(result.status).toBe('CLOSED');
    });

    it('closes as DISCREPANCY when counted cash differs from expected cash', async () => {
      posSessionsRepository.findById.mockResolvedValue(
        makeSession({ openingCash: 500_000 }),
      );
      sources.sumCashPayments.mockResolvedValue({
        _sum: { amount: 150_000 },
      });
      posSessionsRepository.close.mockImplementation((_t, id, data) =>
        Promise.resolve({ id, ...data }),
      );

      const result = await service.close(
        'tenant-1',
        'session-1',
        { closingCash: 650_200 },
        'user-1',
      );

      expect(posSessionsRepository.close).toHaveBeenCalledWith(
        'tenant-1',
        'session-1',
        expect.objectContaining({
          expectedCash: 650_000,
          difference: 200,
          status: 'DISCREPANCY',
        }),
        tx,
      );
      expect(result.status).toBe('DISCREPANCY');
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'pos.session.closed',
        expect.objectContaining({ difference: 200, status: 'DISCREPANCY' }),
      );
    });
  });
});
