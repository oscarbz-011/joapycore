import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PurchaseReceiptsService } from './purchase-receipts.service';
import { PurchaseOrdersRepository } from '../repositories/purchase-orders.repository';

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeOrderItem(overrides = {}) {
  return {
    id: 'item-1',
    purchaseOrderId: 'po-1',
    productId: 'prod-1',
    quantity: 10,
    receivedQty: 0,
    unitCost: 2_000_000,
    product: {
      id: 'prod-1',
      name: 'Heladera Samsung',
      isSerialized: false,
      unitCode: 77,
    },
    ...overrides,
  };
}

function makeOrder(overrides = {}) {
  return {
    id: 'po-1',
    tenantId: 'tenant-1',
    status: 'CONFIRMED' as const,
    items: [makeOrderItem()],
    ...overrides,
  };
}

describe('PurchaseReceiptsService', () => {
  let service: PurchaseReceiptsService;
  let purchaseOrdersRepository: {
    findById: jest.Mock;
    updateItemReceivedQty: jest.Mock;
    findItems: jest.Mock;
    updateStatus: jest.Mock;
    recordStatusChange: jest.Mock;
  };
  let purchaseReceiptsRepository: {
    nextReceiptNumber: jest.Mock;
    create: jest.Mock;
    findByOrder: jest.Mock;
    findById: jest.Mock;
  };
  let sources: { findWarehouse: jest.Mock };
  let eventEmitter: { emit: jest.Mock };
  let outbox: { enqueue: jest.Mock; dispatch: jest.Mock };
  let prisma: { $transaction: jest.Mock };
  let tx: { purchaseOrderItem: { findMany: jest.Mock } };

  beforeEach(() => {
    purchaseOrdersRepository = {
      findById: jest.fn(),
      updateItemReceivedQty: jest.fn(),
      updateStatus: jest.fn(),
      recordStatusChange: jest.fn(),
      // Implementación real: consulta el tx que recibe (mockeado abajo).
      findItems: jest.fn((orderId: string, client: any) =>
        new PurchaseOrdersRepository({} as any).findItems(orderId, client),
      ),
    };
    purchaseReceiptsRepository = {
      nextReceiptNumber: jest.fn().mockResolvedValue(1),
      create: jest.fn().mockResolvedValue({ id: 'receipt-1' }),
      findByOrder: jest.fn(),
      findById: jest.fn().mockResolvedValue({ id: 'receipt-1' }),
    };
    sources = {
      findWarehouse: jest
        .fn()
        .mockResolvedValue({ id: 'wh-1', isActive: true }),
    };
    eventEmitter = { emit: jest.fn() };
    outbox = {
      enqueue: jest.fn().mockResolvedValue('event-1'),
      dispatch: jest.fn().mockResolvedValue(true),
    };
    tx = { purchaseOrderItem: { findMany: jest.fn().mockResolvedValue([]) } };
    prisma = { $transaction: jest.fn().mockImplementation((cb) => cb(tx)) };

    service = new PurchaseReceiptsService(
      prisma as any,
      purchaseOrdersRepository as any,
      purchaseReceiptsRepository as any,
      sources as any,
      eventEmitter as any,
      outbox as any,
    );
  });

  describe('findOneInScope', () => {
    const SCOPE = { kind: 'branch' as const, branchIds: ['br-1'] };

    it('opens a receipt of an order of a branch the user sees', async () => {
      purchaseReceiptsRepository.findById.mockResolvedValue({
        id: 'receipt-1',
        purchaseOrder: { branchId: 'br-1' },
      });
      await expect(
        service.findOneInScope('tenant-1', 'receipt-1', SCOPE),
      ).resolves.toMatchObject({ id: 'receipt-1' });
    });

    it('hides a receipt of an order of another branch', async () => {
      purchaseReceiptsRepository.findById.mockResolvedValue({
        id: 'receipt-1',
        purchaseOrder: { branchId: 'br-9' },
      });
      await expect(
        service.findOneInScope('tenant-1', 'receipt-1', SCOPE),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('throws UnprocessableEntityException when order is not CONFIRMED/PARTIALLY_RECEIVED', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(
      makeOrder({ status: 'PENDING' }),
    );

    await expect(
      service.create('tenant-1', 'po-1', {
        warehouseId: 'wh-1',
        items: [{ purchaseOrderItemId: 'item-1', quantity: 5 }],
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('throws NotFoundException when order does not exist', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(null);

    await expect(
      service.create('tenant-1', 'ghost', {
        warehouseId: 'wh-1',
        items: [{ purchaseOrderItemId: 'item-1', quantity: 5 }],
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects a quantity greater than the pending balance', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(
      makeOrder({ items: [makeOrderItem({ quantity: 10, receivedQty: 8 })] }),
    );

    await expect(
      service.create('tenant-1', 'po-1', {
        warehouseId: 'wh-1',
        items: [{ purchaseOrderItemId: 'item-1', quantity: 5 }],
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('rejects the same order line received twice in one payload', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(makeOrder());

    await expect(
      service.create('tenant-1', 'po-1', {
        warehouseId: 'wh-1',
        items: [
          { purchaseOrderItemId: 'item-1', quantity: 3 },
          { purchaseOrderItemId: 'item-1', quantity: 2 },
        ],
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('rejects a serialized item whose serial count does not match quantity', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(
      makeOrder({
        items: [
          makeOrderItem({
            product: {
              id: 'prod-1',
              name: 'TV',
              isSerialized: true,
              unitCode: 77,
            },
          }),
        ],
      }),
    );

    await expect(
      service.create('tenant-1', 'po-1', {
        warehouseId: 'wh-1',
        items: [
          {
            purchaseOrderItemId: 'item-1',
            quantity: 3,
            serialNumbers: ['SN1', 'SN2'],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  // La mercadería de un producto en borrador entraría al stock sin precio de
  // venta ni categoría: se completa la ficha antes de recibir.
  it('does not receive goods of a product whose record is incomplete', async () => {
    const item = makeOrderItem({ quantity: 10, receivedQty: 0 });
    purchaseOrdersRepository.findById.mockResolvedValue(
      makeOrder({
        items: [{ ...item, product: { ...item.product, status: 'DRAFT' } }],
      }),
    );

    await expect(
      service.create('tenant-1', 'po-1', {
        warehouseId: 'wh-1',
        items: [{ purchaseOrderItemId: 'item-1', quantity: 4 }],
      }),
    ).rejects.toThrow(/Completá la ficha/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  // Sin un depósito activo la mercadería no puede entrar al stock: se rechaza
  // antes de guardar la recepción y su cuenta por pagar.
  it.each([
    ['does not exist', null],
    ['is inactive', { id: 'wh-1', isActive: false }],
  ])('rejects the receipt when the warehouse %s', async (_case, warehouse) => {
    purchaseOrdersRepository.findById.mockResolvedValue(makeOrder());
    sources.findWarehouse.mockResolvedValue(warehouse);

    await expect(
      service.create('tenant-1', 'po-1', {
        warehouseId: 'wh-1',
        items: [{ purchaseOrderItemId: 'item-1', quantity: 4 }],
      }),
    ).rejects.toThrow(/depósito/);
    expect(sources.findWarehouse).toHaveBeenCalledWith('tenant-1', 'wh-1');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });

  it('creates a partial receipt and leaves the order PARTIALLY_RECEIVED', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(
      makeOrder({ items: [makeOrderItem({ quantity: 10, receivedQty: 0 })] }),
    );
    tx.purchaseOrderItem.findMany.mockResolvedValue([
      makeOrderItem({ quantity: 10, receivedQty: 4 }),
    ]);

    await service.create('tenant-1', 'po-1', {
      warehouseId: 'wh-1',
      items: [{ purchaseOrderItemId: 'item-1', quantity: 4 }],
    });

    expect(purchaseOrdersRepository.updateItemReceivedQty).toHaveBeenCalledWith(
      'item-1',
      4,
      tx,
    );
    expect(purchaseOrdersRepository.updateStatus).toHaveBeenCalledWith(
      'tenant-1',
      'po-1',
      'PARTIALLY_RECEIVED',
      tx,
    );
  });

  it('adds the status change to the order history', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(
      makeOrder({
        status: 'CONFIRMED',
        warehouseId: 'wh-1',
        items: [makeOrderItem({ quantity: 10, receivedQty: 0 })],
      }),
    );
    tx.purchaseOrderItem.findMany.mockResolvedValue([
      makeOrderItem({ quantity: 10, receivedQty: 4 }),
    ]);

    await service.create(
      'tenant-1',
      'po-1',
      {
        warehouseId: 'wh-1',
        items: [{ purchaseOrderItemId: 'item-1', quantity: 4 }],
      },
      'user-1',
    );

    expect(purchaseOrdersRepository.recordStatusChange).toHaveBeenCalledWith(
      {
        tenantId: 'tenant-1',
        purchaseOrderId: 'po-1',
        fromStatus: 'CONFIRMED',
        toStatus: 'PARTIALLY_RECEIVED',
        changedById: 'user-1',
      },
      tx,
    );
  });

  it('does not repeat the history entry for a second partial receipt', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(
      makeOrder({
        status: 'PARTIALLY_RECEIVED',
        warehouseId: 'wh-1',
        items: [makeOrderItem({ quantity: 10, receivedQty: 4 })],
      }),
    );
    tx.purchaseOrderItem.findMany.mockResolvedValue([
      makeOrderItem({ quantity: 10, receivedQty: 6 }),
    ]);

    await service.create('tenant-1', 'po-1', {
      warehouseId: 'wh-1',
      items: [{ purchaseOrderItemId: 'item-1', quantity: 2 }],
    });

    expect(purchaseOrdersRepository.recordStatusChange).not.toHaveBeenCalled();
  });

  it('transitions the order to RECEIVED once every item is fully received', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(
      makeOrder({ items: [makeOrderItem({ quantity: 10, receivedQty: 0 })] }),
    );
    tx.purchaseOrderItem.findMany.mockResolvedValue([
      makeOrderItem({ quantity: 10, receivedQty: 10 }),
    ]);

    await service.create('tenant-1', 'po-1', {
      warehouseId: 'wh-1',
      items: [{ purchaseOrderItemId: 'item-1', quantity: 10 }],
    });

    expect(purchaseOrdersRepository.updateStatus).toHaveBeenCalledWith(
      'tenant-1',
      'po-1',
      'RECEIVED',
      tx,
    );
  });

  it('emits purchase.receipt.created and audit.log', async () => {
    purchaseOrdersRepository.findById.mockResolvedValue(makeOrder());
    tx.purchaseOrderItem.findMany.mockResolvedValue([
      makeOrderItem({ receivedQty: 10 }),
    ]);

    await service.create(
      'tenant-1',
      'po-1',
      {
        warehouseId: 'wh-1',
        items: [{ purchaseOrderItemId: 'item-1', quantity: 10 }],
      },
      'user-1',
    );

    expect(outbox.enqueue).toHaveBeenCalledWith(
      tx,
      'tenant-1',
      'purchase.receipt.created',
      {
        tenantId: 'tenant-1',
        purchaseOrderId: 'po-1',
        purchaseReceiptId: 'receipt-1',
        warehouseId: 'wh-1',
      },
    );
    expect(outbox.dispatch).toHaveBeenCalledWith('event-1');
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      'purchase.receipt.created',
      expect.anything(),
    );
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      'audit.log',
      expect.objectContaining({
        module: 'procurement',
        action: 'purchase.receipt.created',
      }),
    );
  });
});
