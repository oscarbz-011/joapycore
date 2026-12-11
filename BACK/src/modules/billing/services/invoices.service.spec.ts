import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { InvoicesService } from './invoices.service';

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeInvoice(overrides = {}) {
  return {
    id: 'inv-1',
    tenantId: 'tenant-1',
    saleOrderId: 'order-1',
    status: 'PENDING' as const,
    total: { toString: () => '2500000' },
    rounding: { toString: () => '0' },
    issuedAt: null,
    dueDate: null,
    notes: null,
    paymentMethod: null,
    pdfFileId: null,
    sequential: null,
    createdAt: new Date(),
    updatedAt: new Date('2026-09-23T12:00:00.000Z'),
    saleOrder: {
      saleType: 'CASH',
      branchId: 'branch-1',
    },
    ...overrides,
  };
}

const NUMBERING = {
  seriesId: 'series-1',
  modality: 'SELF_PRINTED' as const,
  timbrado: '12345678',
  timbradoValidFrom: new Date('2026-01-01T00:00:00.000Z'),
  timbradoValidUntil: new Date('2026-12-31T00:00:00.000Z'),
  serieCode: '',
  establecimiento: '001',
  puntoExpedicion: '002',
  sequential: 5,
  invoiceNumber: '0000005',
  invoicePrefix: '001-002-',
};

function duplicateNumberError() {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('InvoicesService', () => {
  let service: InvoicesService;
  let invoicesRepository: {
    findAll: jest.Mock;
    findById: jest.Mock;
    updateStatus: jest.Mock;
    claimIssue: jest.Mock;
    releaseIssueClaim: jest.Mock;
    cancelIfAllowed: jest.Mock;
    hasPdf: jest.Mock;
    finalizeIssue: jest.Mock;
    createInterestInvoice: jest.Mock;
    findInterestForNumbering: jest.Mock;
    assignNumber: jest.Mock;
  };
  let events: { record: jest.Mock; findByInvoice: jest.Mock };
  let eventEmitter: { emit: jest.Mock; emitAsync: jest.Mock };
  let outbox: { enqueue: jest.Mock; dispatch: jest.Mock };
  let prisma: { $transaction: jest.Mock };
  let seriesService: {
    numberForIssue: jest.Mock;
    numberForAutomatic: jest.Mock;
    findIssueOptions: jest.Mock;
  };
  const tx = { marker: 'tx' };

  beforeEach(() => {
    invoicesRepository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      updateStatus: jest.fn().mockResolvedValue(undefined),
      claimIssue: jest.fn().mockResolvedValue({ count: 1 }),
      releaseIssueClaim: jest.fn().mockResolvedValue({ count: 1 }),
      cancelIfAllowed: jest.fn().mockResolvedValue({ count: 1 }),
      hasPdf: jest.fn().mockResolvedValue(true),
      finalizeIssue: jest.fn().mockResolvedValue({ count: 1 }),
      createInterestInvoice: jest.fn(),
      findInterestForNumbering: jest.fn(),
      assignNumber: jest.fn().mockResolvedValue({ count: 1 }),
    };
    events = {
      record: jest.fn().mockResolvedValue({ id: 'event-1' }),
      findByInvoice: jest.fn().mockResolvedValue([]),
    };
    eventEmitter = {
      emit: jest.fn(),
      emitAsync: jest.fn().mockResolvedValue([]),
    };

    seriesService = {
      numberForIssue: jest.fn().mockResolvedValue(NUMBERING),
      numberForAutomatic: jest.fn().mockResolvedValue(NUMBERING),
      findIssueOptions: jest.fn().mockResolvedValue([]),
    };
    prisma = {
      $transaction: jest.fn().mockImplementation((cb) => cb(tx)),
    };

    outbox = {
      enqueue: jest.fn().mockResolvedValue('event-1'),
      dispatch: jest.fn().mockResolvedValue(true),
    };
    service = new InvoicesService(
      prisma as any,
      invoicesRepository as any,
      events as any,
      eventEmitter as any,
      outbox as any,
      seriesService as any,
    );
  });

  // ── findAll ────────────────────────────────────────────────────────────────

  describe('findAll', () => {
    it('delegates to repository', async () => {
      invoicesRepository.findAll.mockResolvedValue([makeInvoice()]);
      await service.findAll('tenant-1');
      expect(invoicesRepository.findAll).toHaveBeenCalledWith('tenant-1');
    });
  });

  // ── findOne ────────────────────────────────────────────────────────────────

  describe('findOne', () => {
    it('returns invoice when found', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());
      const result = await service.findOne('tenant-1', 'inv-1');
      expect(result.id).toBe('inv-1');
    });

    it('throws NotFoundException when invoice does not exist', async () => {
      invoicesRepository.findById.mockResolvedValue(null);
      await expect(service.findOne('tenant-1', 'ghost')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  // ── issue ──────────────────────────────────────────────────────────────────

  describe('issue', () => {
    it('lets only one overlapping request claim a pending invoice', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());
      invoicesRepository.claimIssue
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });
      const pdfStarted = deferred<void>();
      const releasePdf = deferred<void>();
      eventEmitter.emitAsync.mockImplementation((event: string) => {
        if (event === 'invoice.pdf.requested') {
          pdfStarted.resolve();
          return releasePdf.promise;
        }
        return Promise.resolve([]);
      });

      const first = service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'CASH',
      });
      await pdfStarted.promise;
      const second = service
        .issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
        })
        .then(
          (value) => ({ status: 'fulfilled' as const, value }),
          (reason) => ({ status: 'rejected' as const, reason }),
        );
      await new Promise<void>((resolve) => setImmediate(resolve));
      releasePdf.resolve();

      const outcomes = [...(await Promise.allSettled([first])), await second];
      expect(
        outcomes.filter((outcome) => outcome.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        outcomes.filter((outcome) => outcome.status === 'rejected'),
      ).toHaveLength(1);
      expect(
        eventEmitter.emitAsync.mock.calls.filter(
          ([event]) => event === 'invoice.pdf.requested',
        ),
      ).toHaveLength(1);
      expect(outbox.enqueue).toHaveBeenCalledTimes(1);
      expect(invoicesRepository.claimIssue).toHaveBeenCalledTimes(2);
    });

    it('can reclaim a stale pending issuance that never linked a PDF', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({
          issuedAt: new Date('2026-09-22T10:00:00.000Z'),
          updatedAt: new Date('2026-09-22T10:00:00.000Z'),
          pdfFileId: null,
          sequential: 7,
        }),
      );

      await service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'CASH',
      });

      expect(invoicesRepository.claimIssue.mock.calls[0].slice(0, 2)).toEqual([
        'tenant-1',
        'inv-1',
      ]);
      expect(eventEmitter.emitAsync).toHaveBeenCalledWith(
        'invoice.pdf.requested',
        expect.objectContaining({ invoiceId: 'inv-1' }),
      );
    });

    it('preserves a PDF link when the renderer stores it but its acknowledgement fails', async () => {
      const persisted = makeInvoice({ pdfFileId: null });
      invoicesRepository.findById.mockImplementation(() =>
        Promise.resolve({ ...persisted }),
      );
      invoicesRepository.updateStatus.mockImplementation(
        (_tenantId, _id, status, extra) => {
          Object.assign(persisted, { status, ...extra });
          return Promise.resolve({ count: 1 });
        },
      );
      invoicesRepository.claimIssue.mockImplementation(
        (_tenantId, _id, _observedAt, attemptAt, data) => {
          Object.assign(persisted, { ...data, issuedAt: attemptAt });
          return Promise.resolve({ count: 1 });
        },
      );
      eventEmitter.emitAsync.mockImplementation((event: string) => {
        if (event === 'invoice.pdf.requested') {
          Object.assign(persisted, { pdfFileId: 'pdf-stored' });
          return Promise.reject(new Error('response lost after PDF link'));
        }
        return Promise.resolve([]);
      });

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(persisted.pdfFileId).toBe('pdf-stored');
      expect(persisted.issuedAt).toBeInstanceOf(Date);
      expect(persisted.paymentMethod).toBe('CASH');
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('preserves a linked PDF if the post-render database read fails', async () => {
      const persisted = makeInvoice({ pdfFileId: null });
      invoicesRepository.findById.mockResolvedValue(persisted);
      invoicesRepository.claimIssue.mockImplementation(
        (_tenantId, _id, _observedAt, attemptAt, data) => {
          Object.assign(persisted, { ...data, issuedAt: attemptAt });
          return Promise.resolve({ count: 1 });
        },
      );
      eventEmitter.emitAsync.mockImplementation((event: string) => {
        if (event === 'invoice.pdf.requested') {
          Object.assign(persisted, { pdfFileId: 'pdf-stored' });
        }
        return Promise.resolve([]);
      });
      invoicesRepository.hasPdf.mockRejectedValue(new Error('read timeout'));

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(persisted.pdfFileId).toBe('pdf-stored');
      expect(persisted.issuedAt).toBeInstanceOf(Date);
      expect(invoicesRepository.releaseIssueClaim).toHaveBeenCalledWith(
        'tenant-1',
        'inv-1',
        persisted.issuedAt,
      );
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
    it('throws UnprocessableEntityException when the invoice has no saleOrder (defensive — should never happen)', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({ saleOrder: null }),
      );

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(invoicesRepository.updateStatus).not.toHaveBeenCalled();
    });

    it('throws UnprocessableEntityException when invoice is not PENDING', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({ status: 'ISSUED' }),
      );

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(invoicesRepository.updateStatus).not.toHaveBeenCalled();
    });

    it('throws UnprocessableEntityException for CREDIT without dueDate', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());

      await expect(
        service.issue('tenant-1', 'inv-1', { paymentCondition: 'CREDIT' }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(invoicesRepository.updateStatus).not.toHaveBeenCalled();
    });

    it('numbers the invoice with the series of the sale branch', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());

      await service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'CASH',
        seriesId: 'series-1',
      });

      expect(seriesService.numberForIssue).toHaveBeenCalledWith(
        'tenant-1',
        {
          branchId: 'branch-1',
          seriesId: 'series-1',
          documentNumber: undefined,
          at: expect.any(Date),
        },
        tx,
      );
      expect(invoicesRepository.claimIssue).toHaveBeenCalledWith(
        'tenant-1',
        'inv-1',
        expect.any(Date),
        expect.any(Date),
        expect.objectContaining(NUMBERING),
        tx,
      );
    });

    it('rounds a cash invoice paid in cash and charges a transfer exact', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({ total: { toString: () => '15483' } }),
      );

      await service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'CASH',
      });
      expect(invoicesRepository.claimIssue).toHaveBeenLastCalledWith(
        'tenant-1',
        'inv-1',
        expect.any(Date),
        expect.any(Date),
        expect.objectContaining({ rounding: new Prisma.Decimal(33) }),
        tx,
      );

      await service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'BANK_TRANSFER',
      });
      expect(invoicesRepository.claimIssue).toHaveBeenLastCalledWith(
        'tenant-1',
        'inv-1',
        expect.any(Date),
        expect.any(Date),
        expect.objectContaining({ rounding: new Prisma.Decimal(0) }),
        tx,
      );
    });

    it('passes the talonario number typed by the user to the series', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());

      await service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'CASH',
        documentNumber: 41,
      });

      expect(seriesService.numberForIssue).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ documentNumber: 41 }),
        tx,
      );
    });

    it('does not number again when a previous attempt already reserved the number', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({ sequential: 7 }),
      );

      await service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'CASH',
      });

      expect(seriesService.numberForIssue).not.toHaveBeenCalled();
      expect(invoicesRepository.claimIssue.mock.calls[0][4]).not.toHaveProperty(
        'sequential',
      );
    });

    it('rejects a talonario number different from the one already reserved', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({ sequential: 7 }),
      );

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
          documentNumber: 8,
        }),
      ).rejects.toThrow('ya tiene reservado el número 7');
      expect(invoicesRepository.claimIssue).not.toHaveBeenCalled();
    });

    it('reports a talonario number taken by a simultaneous issuance', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());
      invoicesRepository.claimIssue.mockRejectedValue(duplicateNumberError());

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
          documentNumber: 41,
        }),
      ).rejects.toThrow('El número 41 del talonario ya fue usado');
      expect(eventEmitter.emitAsync).not.toHaveBeenCalled();
    });

    it('does not issue when the series cannot number the invoice', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());
      seriesService.numberForIssue.mockRejectedValue(
        new UnprocessableEntityException('El timbrado venció el 31/12/2025'),
      );

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
        }),
      ).rejects.toThrow('El timbrado venció el 31/12/2025');
      expect(invoicesRepository.claimIssue).not.toHaveBeenCalled();
      expect(eventEmitter.emitAsync).not.toHaveBeenCalled();
    });

    it('awaits invoice.pdf.requested and delivers invoice.issued through the outbox before returning', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());

      await service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'CASH',
      });

      expect(eventEmitter.emitAsync).toHaveBeenCalledWith(
        'invoice.pdf.requested',
        expect.objectContaining({ tenantId: 'tenant-1', invoiceId: 'inv-1' }),
      );
      expect(outbox.enqueue).toHaveBeenCalledWith(
        expect.anything(),
        'tenant-1',
        'invoice.issued',
        expect.objectContaining({ tenantId: 'tenant-1', invoiceId: 'inv-1' }),
      );
      expect(outbox.dispatch).toHaveBeenCalledWith('event-1');
      expect(eventEmitter.emit).not.toHaveBeenCalledWith(
        'invoice.issued',
        expect.anything(),
      );
    });

    it('reverts the invoice to PENDING and throws when invoice.pdf.requested fails (e.g. connection lost mid-issue)', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());
      eventEmitter.emitAsync.mockImplementation((event: string) =>
        event === 'invoice.pdf.requested'
          ? Promise.reject(new Error('ECONNRESET'))
          : Promise.resolve([]),
      );

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      // El intento que falló libera su propia reclamación solo si sigue sin PDF.
      expect(invoicesRepository.claimIssue).toHaveBeenCalledTimes(1);
      expect(invoicesRepository.releaseIssueClaim).toHaveBeenCalledWith(
        'tenant-1',
        'inv-1',
        expect.any(Date),
      );
      // 'invoice.issued' must never fire — payments/sales react to it with
      // irreversible side effects (AR, stock) that we can't safely undo.
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('does not finalize when the PDF listener resolves without persisting pdfFileId', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());
      invoicesRepository.hasPdf.mockResolvedValue(false);

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(invoicesRepository.finalizeIssue).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('reuses a persisted PDF when retrying an interrupted pending issuance', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({
          pdfFileId: 'pdf-already-stored',
          issuedAt: new Date('2026-09-23T12:00:00.000Z'),
          paymentMethod: 'CASH',
          sequential: 7,
          invoiceNumber: '0000007',
          invoicePrefix: '001-002-',
        }),
      );

      await service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'CASH',
      });

      expect(eventEmitter.emitAsync).not.toHaveBeenCalledWith(
        'invoice.pdf.requested',
        expect.anything(),
      );
      expect(invoicesRepository.updateStatus).not.toHaveBeenCalledWith(
        'tenant-1',
        'inv-1',
        'PENDING',
        expect.objectContaining({ pdfFileId: null }),
        expect.anything(),
      );
      expect(invoicesRepository.finalizeIssue).toHaveBeenCalledWith(
        'tenant-1',
        'inv-1',
        expect.any(Date),
        expect.anything(),
      );
    });

    it('rejects changed issuance terms when a pending invoice already has a PDF', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({
          pdfFileId: 'pdf-already-stored',
          issuedAt: new Date('2026-09-23T12:00:00.000Z'),
          paymentMethod: 'CASH',
          notes: 'Original',
          sequential: 7,
        }),
      );

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          paymentMethod: 'CASH',
          notes: 'Changed',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(invoicesRepository.updateStatus).not.toHaveBeenCalled();
      expect(eventEmitter.emitAsync).not.toHaveBeenCalled();
      expect(invoicesRepository.finalizeIssue).not.toHaveBeenCalled();
    });

    it('reverts to PENDING and throws when the credit due-date reschedule fails, without ever requesting the PDF', async () => {
      invoicesRepository.findById.mockResolvedValue(makeInvoice());
      eventEmitter.emitAsync.mockImplementation((event: string) =>
        event === 'invoice.duedate.selected'
          ? Promise.reject(new Error('ECONNRESET'))
          : Promise.resolve([]),
      );

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CREDIT',
          dueDate: '2026-10-05',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(eventEmitter.emitAsync).not.toHaveBeenCalledWith(
        'invoice.pdf.requested',
        expect.anything(),
      );
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('retryPdf', () => {
    it('returns an issued invoice with a PDF without requesting another render', async () => {
      const invoice = makeInvoice({ status: 'ISSUED', pdfFileId: 'pdf-1' });
      invoicesRepository.findById.mockResolvedValue(invoice);

      await expect(service.retryPdf('tenant-1', 'inv-1')).resolves.toBe(
        invoice,
      );

      expect(eventEmitter.emitAsync).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('regenerates a missing PDF without publishing invoice.issued again', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({
          status: 'ISSUED',
          pdfFileId: null,
          issuedAt: new Date('2026-09-23T12:00:00.000Z'),
        }),
      );

      await service.retryPdf('tenant-1', 'inv-1', 'user-1');

      expect(eventEmitter.emitAsync).toHaveBeenCalledWith(
        'invoice.pdf.requested',
        expect.objectContaining({ invoiceId: 'inv-1', issuedById: 'user-1' }),
      );
      expect(invoicesRepository.hasPdf).toHaveBeenCalledWith(
        'tenant-1',
        'inv-1',
      );
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('keeps historical invoice state and reports an error if PDF regeneration fails', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({
          status: 'ISSUED',
          pdfFileId: null,
          issuedAt: new Date('2026-09-23T12:00:00.000Z'),
        }),
      );
      eventEmitter.emitAsync.mockRejectedValue(new Error('storage down'));

      await expect(
        service.retryPdf('tenant-1', 'inv-1', 'user-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(invoicesRepository.updateStatus).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  // ── createInterestInvoiceFromReceipt ──────────────────────────────────────

  describe('createInterestInvoiceFromReceipt', () => {
    function makeParams(overrides = {}) {
      return {
        paymentReceiptId: 'receipt-1',
        branchId: 'branch-1',
        issuedAt: new Date('2026-08-26'),
        items: [
          {
            description:
              'Intereses moratorios correspondientes a la cuota N° 1 de la Factura a Crédito N° 001-001-0000011',
            quantity: 1,
            unitPrice: new Prisma.Decimal(350000),
            total: new Prisma.Decimal(350000),
            ivaRate: 10,
            ivaAmount: new Prisma.Decimal(31818),
            unitPriceWithoutIva: new Prisma.Decimal(318182),
          },
        ],
        ...overrides,
      };
    }

    beforeEach(() => {
      invoicesRepository.createInterestInvoice.mockResolvedValue({
        id: 'inv-interest-1',
        total: new Prisma.Decimal(350000),
        sequential: 5,
      });
    });

    it('creates the invoice as invoiceType INTEREST, status PAID, with no saleOrder', async () => {
      await service.createInterestInvoiceFromReceipt('tenant-1', makeParams());

      expect(invoicesRepository.createInterestInvoice).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          paymentReceiptId: 'receipt-1',
          total: new Prisma.Decimal(350000),
          items: makeParams().items,
        }),
        expect.anything(),
      );
    });

    it('numbers it with the self-printed series of the receipt branch', async () => {
      await service.createInterestInvoiceFromReceipt('tenant-1', makeParams());

      expect(seriesService.numberForAutomatic).toHaveBeenCalledWith(
        'tenant-1',
        'branch-1',
        new Date('2026-08-26'),
        tx,
      );
      expect(invoicesRepository.createInterestInvoice).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ numbering: NUMBERING }),
        tx,
      );
    });

    it('leaves it unnumbered and without PDF when the branch bills with a talonario', async () => {
      seriesService.numberForAutomatic.mockResolvedValue(null);
      invoicesRepository.createInterestInvoice.mockResolvedValue({
        id: 'inv-interest-1',
        total: new Prisma.Decimal(350000),
        sequential: null,
      });

      await service.createInterestInvoiceFromReceipt('tenant-1', makeParams());

      expect(invoicesRepository.createInterestInvoice).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ numbering: null }),
        tx,
      );
      expect(eventEmitter.emitAsync).not.toHaveBeenCalledWith(
        'invoice.interest.issued',
        expect.anything(),
      );
    });

    it('sums the total across all items', async () => {
      await service.createInterestInvoiceFromReceipt(
        'tenant-1',
        makeParams({
          items: [
            {
              description: 'Cuota N° 1',
              quantity: 1,
              unitPrice: new Prisma.Decimal(100000),
              total: new Prisma.Decimal(100000),
              ivaRate: 10,
              ivaAmount: new Prisma.Decimal(9091),
              unitPriceWithoutIva: new Prisma.Decimal(90909),
            },
            {
              description: 'Cuota N° 2',
              quantity: 1,
              unitPrice: new Prisma.Decimal(50000),
              total: new Prisma.Decimal(50000),
              ivaRate: 10,
              ivaAmount: new Prisma.Decimal(4545),
              unitPriceWithoutIva: new Prisma.Decimal(45455),
            },
          ],
        }),
      );

      expect(invoicesRepository.createInterestInvoice).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ total: new Prisma.Decimal(150000) }),
        expect.anything(),
      );
    });

    it('emits invoice.interest.issued and audit.log after creating the invoice', async () => {
      await service.createInterestInvoiceFromReceipt('tenant-1', makeParams());

      expect(eventEmitter.emitAsync).toHaveBeenCalledWith(
        'invoice.interest.issued',
        expect.objectContaining({
          tenantId: 'tenant-1',
          invoiceId: 'inv-interest-1',
          paymentReceiptId: 'receipt-1',
          total: 350000,
        }),
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({
          tenantId: 'tenant-1',
          module: 'billing',
          action: 'invoice.interest.issued',
          resourceId: 'inv-interest-1',
        }),
      );
    });
  });

  // ── assignInterestNumber ─────────────────────────────────────────────────

  describe('assignInterestNumber', () => {
    const pending = {
      id: 'inv-interest-1',
      sequential: null,
      issuedAt: new Date('2026-08-26'),
      total: new Prisma.Decimal(350000),
      paymentReceiptId: 'receipt-1',
      paymentReceipt: { branchId: 'branch-1' },
    };

    it('numbers it with the talonario without generating a PDF', async () => {
      invoicesRepository.findInterestForNumbering.mockResolvedValue(pending);
      seriesService.numberForIssue.mockResolvedValue({
        ...NUMBERING,
        modality: 'PREPRINTED',
        sequential: 41,
      });

      await service.assignInterestNumber(
        'tenant-1',
        'inv-interest-1',
        { documentNumber: 41 },
        'user-1',
      );

      expect(seriesService.numberForIssue).toHaveBeenCalledWith(
        'tenant-1',
        {
          branchId: 'branch-1',
          seriesId: undefined,
          documentNumber: 41,
          at: pending.issuedAt,
        },
        tx,
      );
      expect(invoicesRepository.assignNumber).toHaveBeenCalledWith(
        'tenant-1',
        'inv-interest-1',
        expect.objectContaining({ sequential: 41 }),
        tx,
      );
      expect(eventEmitter.emitAsync).not.toHaveBeenCalledWith(
        'invoice.interest.issued',
        expect.anything(),
      );
    });

    it('requests the PDF when a self-printed series numbers it', async () => {
      invoicesRepository.findInterestForNumbering.mockResolvedValue(pending);

      await service.assignInterestNumber('tenant-1', 'inv-interest-1', {});

      expect(eventEmitter.emitAsync).toHaveBeenCalledWith(
        'invoice.interest.issued',
        expect.objectContaining({ invoiceId: 'inv-interest-1' }),
      );
    });

    it('rejects an invoice that already has a number', async () => {
      invoicesRepository.findInterestForNumbering.mockResolvedValue({
        ...pending,
        sequential: 3,
      });

      await expect(
        service.assignInterestNumber('tenant-1', 'inv-interest-1', {
          documentNumber: 41,
        }),
      ).rejects.toThrow('La factura ya tiene número');
      expect(seriesService.numberForIssue).not.toHaveBeenCalled();
    });

    it('does not touch another tenant’s invoice', async () => {
      invoicesRepository.findInterestForNumbering.mockResolvedValue(null);

      await expect(
        service.assignInterestNumber('tenant-2', 'inv-interest-1', {
          documentNumber: 41,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(invoicesRepository.findInterestForNumbering).toHaveBeenCalledWith(
        'tenant-2',
        'inv-interest-1',
      );
    });

    it('fails when someone numbered it at the same time', async () => {
      invoicesRepository.findInterestForNumbering.mockResolvedValue(pending);
      invoicesRepository.assignNumber.mockResolvedValue({ count: 0 });

      await expect(
        service.assignInterestNumber('tenant-1', 'inv-interest-1', {
          documentNumber: 41,
        }),
      ).rejects.toThrow('numeró la factura al mismo tiempo');
      expect(eventEmitter.emitAsync).not.toHaveBeenCalled();
    });
  });

  // ── cancel ─────────────────────────────────────────────────────────────────

  describe('cancel', () => {
    it('does not cancel a recent pending issuance claim even if its PDF has not linked yet', async () => {
      invoicesRepository.cancelIfAllowed.mockResolvedValue({ count: 0 });
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({
          issuedAt: new Date(),
          pdfFileId: null,
        }),
      );

      await expect(
        service.cancel('tenant-1', 'inv-1', 'customer request'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(eventEmitter.emit).not.toHaveBeenCalledWith(
        'invoice.cancelled',
        expect.anything(),
      );
    });

    it('rejects cancellation while a pending invoice issuance owns the claim', async () => {
      invoicesRepository.cancelIfAllowed.mockResolvedValue({ count: 0 });
      invoicesRepository.findById.mockResolvedValue(makeInvoice());
      const pdfStarted = deferred<void>();
      const releasePdf = deferred<void>();
      eventEmitter.emitAsync.mockImplementation((event: string) => {
        if (event === 'invoice.pdf.requested') {
          pdfStarted.resolve();
          return releasePdf.promise;
        }
        return Promise.resolve([]);
      });

      const issuance = service.issue('tenant-1', 'inv-1', {
        paymentCondition: 'CASH',
        paymentMethod: 'CASH',
      });
      await pdfStarted.promise;
      const [cancellation] = await Promise.allSettled([
        service.cancel('tenant-1', 'inv-1', 'customer request'),
      ]);
      releasePdf.resolve();
      await issuance;

      expect(cancellation.status).toBe('rejected');
      expect(eventEmitter.emit).not.toHaveBeenCalledWith(
        'invoice.cancelled',
        expect.anything(),
      );
    });
    it('throws UnprocessableEntityException when invoice is already CANCELLED', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({ status: 'CANCELLED' }),
      );

      await expect(
        service.cancel('tenant-1', 'inv-1', 'motivo test'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(invoicesRepository.updateStatus).not.toHaveBeenCalled();
    });

    it('throws UnprocessableEntityException when invoice is PAID', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({ status: 'PAID' }),
      );

      await expect(
        service.cancel('tenant-1', 'inv-1', 'motivo test'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(invoicesRepository.updateStatus).not.toHaveBeenCalled();
    });

    it('cancels a PENDING invoice without creating a credit note', async () => {
      const cancelled = makeInvoice({ status: 'CANCELLED' });
      invoicesRepository.findById
        .mockResolvedValueOnce(makeInvoice({ status: 'PENDING' }))
        .mockResolvedValueOnce(cancelled);

      const result = await service.cancel('tenant-1', 'inv-1', 'motivo test');

      expect(invoicesRepository.cancelIfAllowed).toHaveBeenCalledWith(
        'tenant-1',
        'inv-1',
        'PENDING',
        expect.any(Date),
        expect.any(Date),
        tx,
      );
      expect(outbox.enqueue).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'invoice.cancelled',
        { tenantId: 'tenant-1', invoiceId: 'inv-1', saleOrderId: 'order-1' },
      );
      expect(outbox.dispatch).toHaveBeenCalled();
      expect(result?.status).toBe('CANCELLED');
    });

    it('does not cancel an issued invoice: it is voided or credited instead', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({ status: 'ISSUED' }),
      );

      await expect(
        service.cancel('tenant-1', 'inv-1', 'cliente solicitó cambio'),
      ).rejects.toThrow('anulala o emití una nota de crédito');

      expect(invoicesRepository.cancelIfAllowed).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalledWith(
        'invoice.cancelled',
        expect.anything(),
      );
    });
  });

  describe('issue with a printing-house talonario', () => {
    const PREPRINTED = {
      ...NUMBERING,
      modality: 'PREPRINTED' as const,
      sequential: 41,
    };

    beforeEach(() => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({ items: [{ id: 'item-1' }, { id: 'item-2' }] }),
      );
      seriesService.numberForIssue.mockResolvedValue(PREPRINTED);
      Object.assign(seriesService, {
        formFitProblem: jest.fn().mockResolvedValue(null),
      });
      Object.assign(invoicesRepository, {
        issuePreprinted: jest.fn().mockResolvedValue({ count: 1 }),
      });
    });

    it('issues it with the sheet number, without a PDF and in one transaction', async () => {
      await service.issue(
        'tenant-1',
        'inv-1',
        { paymentCondition: 'CASH', paymentMethod: 'CASH', documentNumber: 41 },
        'user-1',
      );

      expect((invoicesRepository as any).issuePreprinted).toHaveBeenCalledWith(
        'tenant-1',
        'inv-1',
        new Date('2026-09-23T12:00:00.000Z'),
        expect.any(Date),
        expect.objectContaining({
          sequential: 41,
          modality: 'PREPRINTED',
          paymentMethod: 'CASH',
        }),
        tx,
      );
      expect(outbox.enqueue).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'invoice.issued',
        expect.objectContaining({
          invoiceId: 'inv-1',
          paymentCondition: 'CASH',
        }),
      );
      expect(outbox.dispatch).toHaveBeenCalledWith('event-1');
      expect(invoicesRepository.claimIssue).not.toHaveBeenCalled();
      expect(invoicesRepository.finalizeIssue).not.toHaveBeenCalled();
      expect(eventEmitter.emitAsync).not.toHaveBeenCalledWith(
        'invoice.pdf.requested',
        expect.anything(),
      );
    });

    it('rejects a sale with more items than lines on the sheet', async () => {
      (seriesService as any).formFitProblem.mockResolvedValue(
        'La factura tiene 2 ítems y la hoja del talonario admite 1.',
      );

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          documentNumber: 41,
        }),
      ).rejects.toThrow('la hoja del talonario admite 1');
      expect(
        (invoicesRepository as any).issuePreprinted,
      ).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('reports a concurrent issuance without publishing', async () => {
      (invoicesRepository as any).issuePreprinted.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.issue('tenant-1', 'inv-1', {
          paymentCondition: 'CASH',
          documentNumber: 41,
        }),
      ).rejects.toThrow('ya está siendo emitida');
      expect(outbox.dispatch).not.toHaveBeenCalled();
    });

    it('does not regenerate a PDF for a talonario invoice', async () => {
      invoicesRepository.findById.mockResolvedValue(
        makeInvoice({
          status: 'ISSUED',
          modality: 'PREPRINTED',
          issuedAt: new Date(),
        }),
      );

      await expect(service.retryPdf('tenant-1', 'inv-1')).rejects.toThrow(
        'se imprime sobre la hoja del talonario',
      );
      expect(eventEmitter.emitAsync).not.toHaveBeenCalled();
    });
  });
});
