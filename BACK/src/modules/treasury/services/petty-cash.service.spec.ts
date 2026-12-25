import {
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PettyCashService, type PettyCashActor } from './petty-cash.service';

const custodian: PettyCashActor = {
  id: 'ana',
  permissions: ['treasury:petty-cash:operate'],
};
const approver: PettyCashActor = {
  id: 'sara',
  permissions: ['treasury:petty-cash:operate', 'treasury:petty-cash:approve'],
};
const reader: PettyCashActor = { id: 'leo', permissions: ['treasury:read'] };
const stranger: PettyCashActor = {
  id: 'luis',
  permissions: ['treasury:petty-cash:operate'],
};

const fund = {
  id: 'fund-1',
  accountId: 'acc-petty',
  custodianId: custodian.id,
  fixedAmount: new Prisma.Decimal(500_000),
  expenseCap: new Prisma.Decimal(200_000),
  account: { id: 'acc-petty', currency: 'PYG', isActive: true },
};

const invoice = (extra: Record<string, unknown> = {}) => ({
  categoryId: 'cat-1',
  date: '2026-12-20',
  amount: 55_000,
  description: 'Productos de limpieza',
  supplierName: 'Limpieza SA',
  supplierRuc: '80012345-0',
  receiptType: 'INVOICE' as const,
  receiptNumber: '001-001-0000123',
  timbrado: '12345678',
  taxed10: 55_000,
  ...extra,
});

describe('PettyCashService.createExpense', () => {
  const setup = (opts: { photoRequired?: boolean; balance?: number } = {}) => {
    const tx = {};
    const prisma = {
      $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)),
    };
    const created: Record<string, unknown>[] = [];
    const repo = {
      findFund: jest.fn().mockResolvedValue(fund),
      findCategory: jest
        .fn()
        .mockResolvedValue({ id: 'cat-1', name: 'Limpieza', isActive: true }),
      createExpense: jest.fn((_tx: unknown, _t: string, data: object) => {
        const row = {
          id: `exp-${created.length + 1}`,
          ...data,
          category: { id: 'cat-1', name: 'Limpieza' },
          advance: null,
          settlement: null,
          decisionNote: null,
          reviewNote: null,
          createdAt: new Date(),
        };
        created.push(row);
        return Promise.resolve(row);
      }),
      linkExpenseMovement: jest.fn(
        (_tx: unknown, _t: string, id: string, data: object) =>
          Promise.resolve({ ...created.find((r) => r.id === id), ...data }),
      ),
    };
    const sessions = {
      lockAccount: jest.fn().mockResolvedValue({
        id: 'acc-petty',
        isActive: true,
        currency: 'PYG',
        balance: new Prisma.Decimal(opts.balance ?? 500_000),
      }),
    };
    const settings = {
      find: jest.fn().mockResolvedValue({
        pettyCashEnabled: true,
        pettyCashMaxPerBranch: 1,
        pettyCashPhotoRequired: opts.photoRequired ?? false,
        pettyCashAdvanceHours: 48,
      }),
    };
    const sources = { people: jest.fn().mockResolvedValue([]) };
    const ledger = { post: jest.fn().mockResolvedValue({ id: 'mov-1' }) };
    const files = { getById: jest.fn().mockResolvedValue({}) };
    const events = { emit: jest.fn() };
    const service = new PettyCashService(
      prisma as never,
      repo as never,
      sessions as never,
      settings as never,
      sources as never,
      ledger as never,
      {} as never,
      files as never,
      events as never,
    );
    return { service, repo, ledger };
  };

  it('pays a valid invoice at once and posts it out of the petty cash', async () => {
    const { service, ledger } = setup();
    const expense = await service.createExpense(
      't1',
      custodian,
      fund.id,
      invoice(),
    );
    expect(expense.status).toBe('RECORDED');
    expect(ledger.post).toHaveBeenCalledWith(
      {},
      't1',
      expect.objectContaining({
        accountId: 'acc-petty',
        direction: 'OUT',
        sourceType: 'PETTY_CASH_EXPENSE',
        sourceId: expense.id,
      }),
    );
  });

  it.each([
    [{ timbrado: undefined }, 'proveedor, RUC, número y timbrado'],
    [{ receiptNumber: '1-1-123' }, '001-001-0001234'],
    [{ timbrado: '1234' }, 'El timbrado tiene 8 dígitos'],
    [{ taxed10: 50_000 }, 'tienen que sumar el total'],
    [{ taxed10: 50_000, taxed5: 5_000 }, null],
    [{ supplierRuc: '80012345-6' }, 'dígito verificador'],
  ])('checks the invoice data %o', async (extra, message) => {
    const { service } = setup();
    const call = service.createExpense(
      't1',
      custodian,
      fund.id,
      invoice(extra),
    );
    if (message === null) {
      await expect(call).resolves.toMatchObject({ status: 'RECORDED' });
    } else {
      await expect(call).rejects.toThrow(message);
    }
  });

  it('asks for the receipt photo only when the company requires it', async () => {
    await expect(
      setup({ photoRequired: true }).service.createExpense(
        't1',
        custodian,
        fund.id,
        invoice(),
      ),
    ).rejects.toThrow('foto del comprobante');
    await expect(
      setup({ photoRequired: true }).service.createExpense(
        't1',
        custodian,
        fund.id,
        { ...invoice(), receiptType: 'NONE', supplierRuc: undefined },
      ),
    ).resolves.toMatchObject({ status: 'PENDING_APPROVAL' });
  });

  it('keeps no fiscal data on an expense without a receipt and waits for approval', async () => {
    const { service, ledger } = setup();
    const expense = await service.createExpense('t1', custodian, fund.id, {
      ...invoice(),
      receiptType: 'NONE',
    });
    expect(expense).toMatchObject({
      status: 'PENDING_APPROVAL',
      receiptNumber: null,
      timbrado: null,
      taxed10: '0',
    });
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('holds an expense over the cap unless an approver records it', async () => {
    const over = invoice({ amount: 250_000, taxed10: 250_000 });
    const held = await setup().service.createExpense(
      't1',
      custodian,
      fund.id,
      over,
    );
    expect(held.status).toBe('PENDING_APPROVAL');

    const { service, repo } = setup();
    const recorded = await service.createExpense('t1', approver, fund.id, over);
    expect(recorded.status).toBe('RECORDED');
    expect(repo.createExpense).toHaveBeenCalledWith(
      {},
      't1',
      expect.objectContaining({ decidedById: approver.id }),
    );
  });

  it('rejects a future date and an expense bigger than the cash on hand', async () => {
    await expect(
      setup().service.createExpense(
        't1',
        custodian,
        fund.id,
        invoice({ date: '2099-01-01' }),
      ),
    ).rejects.toThrow('no puede ser futura');
    await expect(
      setup({ balance: 10_000 }).service.createExpense(
        't1',
        custodian,
        fund.id,
        invoice(),
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('hides the fund from other operators and lets a reader see it but not spend', async () => {
    await expect(
      setup().service.createExpense('t1', stranger, fund.id, invoice()),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      setup().service.createExpense('t1', reader, fund.id, invoice()),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('PettyCashService receipts', () => {
  const build = (fileRecord: Record<string, unknown> = {}) => {
    const files = {
      upload: jest
        .fn()
        .mockResolvedValue({ id: 'file-1', originalName: 'ticket.jpg' }),
      getById: jest.fn().mockResolvedValue({ id: 'file-9', ...fileRecord }),
    };
    const repo = {
      findFund: jest.fn().mockResolvedValue(fund),
      findCategory: jest.fn(),
    };
    const settings = { find: jest.fn().mockResolvedValue(null) };
    const service = new PettyCashService(
      {} as never,
      repo as never,
      {} as never,
      settings as never,
      {} as never,
      {} as never,
      {} as never,
      files as never,
      { emit: jest.fn() } as never,
    );
    return { service, files };
  };
  const file = (mimetype: string, size = 1_000) => ({
    buffer: Buffer.from('x'),
    originalname: 'ticket.jpg',
    mimetype,
    size,
  });

  it('stores photos and PDFs of receipts under petty cash', async () => {
    const { service, files } = build();
    await expect(
      service.uploadReceipt('t1', custodian, file('image/jpeg')),
    ).resolves.toEqual({ id: 'file-1', originalName: 'ticket.jpg' });
    expect(files.upload).toHaveBeenCalledWith(
      't1',
      custodian.id,
      expect.anything(),
      { module: 'treasury', entityType: 'petty-cash-receipt' },
    );
  });

  it('refuses other file types, oversized files and a missing file', async () => {
    const { service, files } = build();
    await expect(
      service.uploadReceipt('t1', custodian, file('text/html')),
    ).rejects.toThrow('JPG, PNG, WEBP o HEIC');
    await expect(
      service.uploadReceipt(
        't1',
        custodian,
        file('image/png', 11 * 1024 * 1024),
      ),
    ).rejects.toThrow('10 MB');
    await expect(
      service.uploadReceipt('t1', custodian, undefined),
    ).rejects.toThrow('Elegí la foto');
    expect(files.upload).not.toHaveBeenCalled();
  });

  it('only links a file uploaded as a petty cash receipt', async () => {
    const { service } = build({ entityType: 'employee' });
    await expect(
      service.createExpense('t1', custodian, fund.id, {
        ...invoice(),
        receiptFileId: 'file-9',
      }),
    ).rejects.toThrow('se sube desde la caja chica');
  });
});
