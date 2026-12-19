import { Prisma } from '@prisma/client';
import {
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { StockLedgerService } from '../../inventory/services/stock-ledger.service';
import { SaleOrdersService } from './sale-orders.service';
import { ProductUnitsRepository } from '../../inventory/repositories/product-units.repository';
import { StockSourcesRepository } from '../../inventory/repositories/stock-sources.repository';
import { ProductsRepository } from '../../inventory/repositories/products.repository';
import { StockMovementsRepository } from '../../inventory/repositories/stock-movements.repository';
import { CreditSourcesRepository } from '../repositories/credit-sources.repository';
import { CustomersRepository } from '../repositories/customers.repository';
import { SaleOrdersRepository } from '../repositories/sale-orders.repository';
import { SalesSourcesRepository } from '../repositories/sales-sources.repository';

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeProduct(overrides = {}) {
  return {
    id: 'prod-1',
    tenantId: 'tenant-1',
    name: 'Heladera Samsung',
    isSerialized: false,
    unitCode: 77,
    unit: 'unidad',
    costPrice: 2_000_000,
    salePrice: 2_500_000,
    status: 'ACTIVE',
    kind: 'RESALE',
    isPurchasable: true,
    salesChannels: ['NORMAL', 'POS'],
    deletedAt: null,
    ...overrides,
  };
}

function makeOrder(overrides = {}) {
  return {
    id: 'order-1',
    tenantId: 'tenant-1',
    customerId: 'cust-1',
    status: 'PENDING',
    orderDate: new Date(),
    notes: null,
    customer: {
      id: 'cust-1',
      firstName: 'María',
      lastName: 'González',
      email: null,
    },
    items: [],
    invoice: null,
    guarantors: [],
    ...overrides,
  };
}

function makeOrderItem(overrides = {}) {
  return {
    id: 'item-1',
    saleOrderId: 'order-1',
    productId: 'prod-1',
    warehouseId: 'wh-1',
    quantity: 2,
    unitPrice: 2_500_000,
    productUnits: [],
    ...overrides,
  };
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('SaleOrdersService', () => {
  let service: SaleOrdersService;
  let saleOrdersRepository: {
    findAll: jest.Mock;
    findById: jest.Mock;
    findPendingApprovals: jest.Mock;
    findLastQuoteNumber: jest.Mock;
  };
  let productsRepository: {
    findManyByIds: jest.Mock;
    findPresentationsByIds: jest.Mock;
  };
  let guarantorsRepository: { findBySaleOrder: jest.Mock; create: jest.Mock };
  let creditEvaluationService: {
    getCustomerCreditHistory: jest.Mock;
    evaluateIncomeCapacity: jest.Mock;
    getBureauCheckStatus: jest.Mock;
  };
  let eventEmitter: { emit: jest.Mock };
  let prisma: {
    $transaction: jest.Mock;
    saleOrder: { update: jest.Mock; updateMany: jest.Mock };
    user: { findFirst: jest.Mock };
    branch: { findFirst: jest.Mock };
    creditPlan: { findFirst: jest.Mock };
    installment: { count: jest.Mock };
    customer: { findFirst: jest.Mock };
    loan: { findMany: jest.Mock };
    deliveryNote: { upsert: jest.Mock };
  };

  let tx: any;
  let outbox: { enqueue: jest.Mock; dispatch: jest.Mock };
  let tenantModules: { isActive: jest.Mock };
  let treasury: { record: jest.Mock };

  beforeEach(() => {
    // El resto de métodos del repositorio corren reales sobre los mocks de
    // Prisma/tx (se asigna tras crear `prisma`).
    saleOrdersRepository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      findPendingApprovals: jest.fn(),
      findLastQuoteNumber: jest.fn().mockResolvedValue(null),
    };
    productsRepository = {
      findManyByIds: jest.fn(),
      findPresentationsByIds: jest.fn().mockResolvedValue([]),
    };
    guarantorsRepository = {
      findBySaleOrder: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({ id: 'guarantor-1' }),
    };
    creditEvaluationService = {
      getCustomerCreditHistory: jest.fn().mockResolvedValue({
        score: null,
        averageDelayDays: null,
        uncollectible: { manual: null, automatic: false },
        activeLoans: [],
        finishedLoans: [],
        overdueCount: 0,
        overdueAmount: 0,
      }),
      evaluateIncomeCapacity: jest.fn().mockResolvedValue({
        applicable: false,
        monthlyIncome: null,
        maxIncomePercentage: null,
        maxAllowed: null,
        currentCommitment: 0,
        proposedMonthlyPayment: 0,
        available: null,
        exceeds: false,
      }),
      getBureauCheckStatus: jest
        .fn()
        .mockResolvedValue({ required: false, latestResult: null }),
    };
    eventEmitter = { emit: jest.fn() };
    outbox = {
      enqueue: jest.fn().mockResolvedValue('event-1'),
      dispatch: jest.fn().mockResolvedValue(true),
    };
    tenantModules = { isActive: jest.fn().mockResolvedValue(false) };

    tx = {
      saleOrder: {
        create: jest.fn().mockResolvedValue({ id: 'order-1' }),
        findUnique: jest.fn().mockResolvedValue(makeOrder()),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue(makeOrder({ status: 'DELIVERED' })),
        update: jest.fn().mockResolvedValue(makeOrder({ status: 'CANCELLED' })),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      saleOrderItem: {
        create: jest.fn().mockResolvedValue(makeOrderItem()),
        update: jest.fn(),
        deleteMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      productUnit: {
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $executeRaw: jest.fn().mockResolvedValue(1),
      stockMovement: {
        create: jest.fn(),
        // Por defecto: stock de sobra y ninguna reserva previa. Los tests de
        // stock sobreescriben esto.
        groupBy: jest
          .fn()
          .mockImplementation(({ by, where }: { by: string[]; where: any }) =>
            Promise.resolve(
              by[0] === 'productId'
                ? by.includes('warehouseId')
                  ? (where.OR ?? []).map(
                      (pair: { productId: string; warehouseId: string }) => ({
                        ...pair,
                        _sum: { quantity: 1000 },
                      }),
                    )
                  : (where.productId?.in ?? []).map((productId: string) => ({
                      productId,
                      _sum: { quantity: 1000 },
                    }))
                : [],
            ),
          ),
      },
      posSession: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'session-1',
          status: 'OPEN',
          terminal: { financialAccountId: 'acc-till' },
        }),
      },
      customer: {
        findFirst: jest.fn().mockResolvedValue({ id: 'cust-walkin' }),
        create: jest.fn().mockResolvedValue({ id: 'cust-walkin' }),
      },
      salePayment: { createMany: jest.fn() },
      downPayment: {
        create: jest
          .fn()
          .mockImplementation(({ data }) => Promise.resolve(data)),
      },
    };
    treasury = { record: jest.fn().mockResolvedValue(null) };
    prisma = {
      $transaction: jest.fn().mockImplementation((cb) => cb(tx)),
      saleOrder: {
        update: jest.fn().mockResolvedValue(makeOrder({ status: 'CANCELLED' })),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: { findFirst: jest.fn().mockResolvedValue(null) },
      branch: { findFirst: jest.fn().mockResolvedValue(null) },
      creditPlan: {
        findFirst: jest.fn().mockResolvedValue({ interestRate: 20 }),
      },
      installment: { count: jest.fn().mockResolvedValue(0) },
      customer: {
        findFirst: jest.fn().mockResolvedValue({ creditLimit: null }),
      },
      loan: { findMany: jest.fn().mockResolvedValue([]) },
      deliveryNote: {
        upsert: jest.fn().mockResolvedValue({ id: 'dn-1', status: 'PENDING' }),
      },
    };

    saleOrdersRepository = Object.assign(
      new SaleOrdersRepository(prisma as any),
      saleOrdersRepository,
    );
    service = new SaleOrdersService(
      prisma as any,
      saleOrdersRepository as any,
      productsRepository,
      guarantorsRepository as any,
      creditEvaluationService as any,
      eventEmitter as any,
      // Implementación real sobre el tx simulado: las aserciones sobre
      // tx.stockMovement/tx.productUnit siguen valiendo.
      new StockLedgerService(
        new StockMovementsRepository(prisma as any),
        new ProductUnitsRepository(prisma as any),
        Object.assign(new StockSourcesRepository(prisma as any), {
          findWarehouse: jest
            .fn()
            .mockResolvedValue({ id: 'wh-1', isActive: true }),
        }),
        new ProductsRepository(prisma as any),
      ),
      outbox as any,
      new CreditSourcesRepository(prisma as any),
      new SalesSourcesRepository(prisma as any),
      new CustomersRepository(prisma as any),
      tenantModules as any,
      treasury as never,
    );
    // approveCredit y collectPayment transicionan dentro de la transacción:
    // mismo mock para no duplicar los setups existentes.
    tx.saleOrder.updateMany = prisma.saleOrder.updateMany;
  });

  // ── findAll ────────────────────────────────────────────────────────────────

  describe('readableTypes', () => {
    it('lets any sales read permission see orders and quotes', () => {
      for (const p of ['sales:read', 'sales:read:branch', 'sales:read:own']) {
        expect(service.readableTypes([p])).toBe('ALL');
      }
    });

    it('limits sales:quotes:read to quotes', () => {
      expect(service.readableTypes(['sales:quotes:read'])).toBe('QUOTES');
    });

    it('rejects users without either permission', () => {
      expect(() => service.readableTypes(['billing:read'])).toThrow(
        ForbiddenException,
      );
    });
  });

  describe('findOneForReader', () => {
    const all = { kind: 'all' } as const;

    it('hides non-quote orders from quote-only readers', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ orderType: 'STANDARD' }),
      );
      await expect(
        service.findOneForReader('tenant-1', 'order-1', 'QUOTES', all),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns quotes to quote-only readers', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ orderType: 'QUOTE' }),
      );
      await expect(
        service.findOneForReader('tenant-1', 'order-1', 'QUOTES', all),
      ).resolves.toMatchObject({ orderType: 'QUOTE' });
    });

    it('filters the list to quotes for quote-only readers', async () => {
      saleOrdersRepository.findAll.mockResolvedValue([]);
      await service.findAll('tenant-1', all, 'QUOTES');
      expect(saleOrdersRepository.findAll).toHaveBeenCalledWith(
        'tenant-1',
        all,
        'QUOTE',
      );
    });
  });

  describe('findOneInScope', () => {
    it('hides another seller’s order from who only sees their own', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ sellerId: 'seller-2', createdById: 'user-1' }),
      );
      await expect(
        service.findOneInScope('tenant-1', 'order-1', {
          kind: 'own',
          userId: 'user-1',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('takes who loaded an order without seller as its owner', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ sellerId: null, createdById: 'user-1' }),
      );
      await expect(
        service.findOneInScope('tenant-1', 'order-1', {
          kind: 'own',
          userId: 'user-1',
        }),
      ).resolves.toBeDefined();
    });

    it('shows only orders of the user’s branches', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ branchId: 'branch-2' }),
      );
      const branch = (ids: string[]) =>
        service.findOneInScope('tenant-1', 'order-1', {
          kind: 'branch',
          branchIds: ids,
        });
      await expect(branch(['branch-1'])).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(branch(['branch-1', 'branch-2'])).resolves.toBeDefined();
    });
  });

  describe('findAll', () => {
    it('passes the scope to the repository', async () => {
      const own = { kind: 'own', userId: 'user-42' } as const;
      saleOrdersRepository.findAll.mockResolvedValue([makeOrder()]);
      await service.findAll('tenant-1', own);
      expect(saleOrdersRepository.findAll).toHaveBeenCalledWith(
        'tenant-1',
        own,
        undefined,
      );
    });
  });

  // ── findOne ────────────────────────────────────────────────────────────────

  describe('findOne', () => {
    it('returns the order when found', async () => {
      saleOrdersRepository.findById.mockResolvedValue(makeOrder());
      const result = await service.findOne('tenant-1', 'order-1');
      expect(result.id).toBe('order-1');
    });

    it('throws NotFoundException when order does not exist', async () => {
      saleOrdersRepository.findById.mockResolvedValue(null);
      await expect(service.findOne('tenant-1', 'ghost')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  // ── create ─────────────────────────────────────────────────────────────────

  describe('create', () => {
    const baseDto = {
      customerId: 'cust-1',
      items: [
        {
          productId: 'prod-1',
          warehouseId: 'wh-1',
          quantity: 2,
          unitPrice: 2_500_000,
        },
      ],
    };

    it('accepts NORMAL sales only when NORMAL is enabled', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ salesChannels: ['NORMAL'] }),
      ]);

      await expect(
        service.create('tenant-1', baseDto, undefined, false, ['sales:create']),
      ).resolves.toBeDefined();
    });

    it('creates a PENDING order with non-serialized product', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);

      const result = await service.create(
        'tenant-1',
        baseDto,
        undefined,
        false,
        ['sales:create'],
      );

      expect(result).toBeDefined();
      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it('throws NotFoundException when product does not exist', async () => {
      productsRepository.findManyByIds.mockResolvedValue([]);

      await expect(
        service.create('tenant-1', baseDto, undefined, false, ['sales:create']),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it.each(['DRAFT', 'INACTIVE', 'BLOCKED'])(
      'refuses to sell a product in %s',
      async (status) => {
        productsRepository.findManyByIds.mockResolvedValue([
          makeProduct({ status }),
        ]);

        await expect(
          service.create('tenant-1', baseDto, undefined, false, [
            'sales:create',
          ]),
        ).rejects.toBeInstanceOf(UnprocessableEntityException);

        expect(prisma.$transaction).not.toHaveBeenCalled();
      },
    );

    it('names the product and its state so the seller knows what to fix', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ status: 'DRAFT' }),
      ]);

      await expect(
        service.create('tenant-1', baseDto, undefined, false, ['sales:create']),
      ).rejects.toThrow(/Heladera Samsung \(borrador\)/);
    });

    it('refuses to sell a raw material — la madera entra por compra y sale por producción', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ name: 'Tablero MDF 18mm', salesChannels: [] }),
      ]);

      await expect(
        service.create('tenant-1', baseDto, undefined, false, ['sales:create']),
      ).rejects.toThrow(/Tablero MDF 18mm.*NORMAL/);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('sells a raw material that was explicitly marked as sellable', async () => {
      // El tornillo que es materia prima de un mueble y además se vende
      // suelto — por eso los canales se configuran por producto.
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ kind: 'RAW_MATERIAL', salesChannels: ['NORMAL'] }),
      ]);

      await service.create('tenant-1', baseDto, undefined, false, [
        'sales:create',
      ]);

      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it('throws UnprocessableEntityException when serialized product has wrong serial count', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: true, unitCode: 77 }),
      ]);

      const dto = {
        customerId: 'cust-1',
        items: [
          {
            productId: 'prod-1',
            quantity: 2,
            unitPrice: 2_500_000,
            serialNumbers: ['SN001'], // 1 provided, 2 required
          },
        ],
      };

      await expect(
        service.create('tenant-1', dto, undefined, false, ['sales:create']),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('persists financedUnitPrice on each item for a credit sale', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      prisma.creditPlan.findFirst.mockResolvedValue({ interestRate: 20 });

      await service.create(
        'tenant-1',
        {
          customerId: 'cust-1',
          saleType: 'CREDIT',
          installments: 10,
          items: [
            {
              productId: 'prod-1',
              warehouseId: 'wh-1',
              quantity: 2,
              unitPrice: 2_500_000,
            },
          ],
        },
        undefined,
        false,
        ['sales:create'],
      );

      expect(tx.saleOrderItem.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            financedUnitPrice: new Prisma.Decimal(3000000),
          }),
        }),
      );
    });

    it('rejects a credit order immediately when the product has no stock', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      tx.stockMovement.groupBy.mockResolvedValue([
        { productId: 'prod-1', warehouseId: 'wh-1', _sum: { quantity: 0 } },
      ]);

      await expect(
        service.create(
          'tenant-1',
          {
            customerId: 'cust-1',
            saleType: 'CREDIT',
            installments: 10,
            items: [
              {
                productId: 'prod-1',
                warehouseId: 'wh-1',
                quantity: 1,
                unitPrice: 2_500_000,
              },
            ],
          },
          undefined,
          false,
          ['sales:create'],
        ),
      ).rejects.toThrow(
        'No hay stock suficiente de: Heladera Samsung (disponible 0, pedido 1)',
      );
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
    });

    it('sells a presentation and reserves what it holds in the product unit', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 109, name: 'MDF 18 mm' }),
      ]);
      productsRepository.findPresentationsByIds.mockResolvedValue([
        {
          id: 'pres-1',
          productId: 'prod-1',
          name: 'Plancha entera',
          unitCode: 77,
          factor: new Prisma.Decimal('5.0325'),
          isActive: true,
        },
      ]);

      await service.create(
        'tenant-1',
        {
          ...baseDto,
          items: [{ ...baseDto.items[0], presentationId: 'pres-1' }],
        },
        undefined,
        false,
        ['sales:create'],
      );

      expect(productsRepository.findPresentationsByIds).toHaveBeenCalledWith(
        'tenant-1',
        ['pres-1'],
      );
      expect(tx.saleOrderItem.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          quantity: 2,
          presentationId: 'pres-1',
          presentationName: 'Plancha entera',
          unitCode: 77,
          unitFactor: new Prisma.Decimal('5.0325'),
        }),
      });
      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'RESERVED',
          quantity: new Prisma.Decimal('-10.065'),
        }),
      });
    });

    it('sells cuts by pieces and reserves the area they take', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 109, name: 'MDF 18 mm' }),
      ]);

      await service.create(
        'tenant-1',
        {
          ...baseDto,
          items: [{ ...baseDto.items[0], cut: { length: 1.2, width: 0.6 } }],
        },
        undefined,
        false,
        ['sales:create'],
      );

      expect(tx.saleOrderItem.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          quantity: 2,
          unitFactor: new Prisma.Decimal('0.72'),
          cutLength: new Prisma.Decimal('1.2'),
          cutWidth: new Prisma.Decimal('0.6'),
        }),
      });
      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'RESERVED',
          quantity: new Prisma.Decimal('-1.44'),
        }),
      });
    });

    it('omits financedUnitPrice for a cash sale', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);

      await service.create('tenant-1', baseDto, undefined, false, [
        'sales:create',
      ]);

      expect(tx.saleOrderItem.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ financedUnitPrice: undefined }),
        }),
      );
    });

    it("uses the current user's branch when assigned", async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      prisma.user.findFirst.mockResolvedValue({ branchId: 'branch-user' });

      await service.create('tenant-1', baseDto, 'user-1', false, [
        'sales:create',
      ]);

      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: { id: 'user-1', tenantId: 'tenant-1' },
        select: { branchId: true },
      });
      expect(prisma.branch.findFirst).not.toHaveBeenCalled();
      expect(tx.saleOrder.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: 'branch-user' }),
        }),
      );
    });

    it("falls back to the tenant's main branch when the user has none assigned", async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      prisma.user.findFirst.mockResolvedValue({ branchId: null });
      prisma.branch.findFirst.mockResolvedValue({ id: 'branch-main' });

      await service.create('tenant-1', baseDto, 'user-1', false, [
        'sales:create',
      ]);

      expect(prisma.branch.findFirst).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', isMain: true },
        select: { id: true },
      });
      expect(tx.saleOrder.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: 'branch-main' }),
        }),
      );
    });

    it('sets branchId to null when there is no user and no main branch configured', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);

      await service.create('tenant-1', baseDto, undefined, false, [
        'sales:create',
      ]);

      expect(prisma.user.findFirst).not.toHaveBeenCalled();
      expect(tx.saleOrder.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: null }),
        }),
      );
    });

    it('throws ForbiddenException when creating a STANDARD order without sales:create', async () => {
      await expect(
        service.create('tenant-1', baseDto, undefined, false, [
          'sales:quotes:manage',
        ]),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when creating a QUOTE without sales:quotes:manage', async () => {
      await expect(
        service.create(
          'tenant-1',
          { ...baseDto, orderType: 'QUOTE' },
          undefined,
          false,
          ['sales:create'],
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('generates a PRES-AA-NNNNNN quoteNumber and emits sale.order.quoted for a QUOTE', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      saleOrdersRepository.findLastQuoteNumber.mockResolvedValue(null);

      const result = await service.create(
        'tenant-1',
        { ...baseDto, orderType: 'QUOTE' },
        'user-1',
        false,
        ['sales:quotes:manage'],
      );

      const year = String(new Date().getFullYear()).slice(-2);
      expect(tx.saleOrder.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ quoteNumber: `PRES-${year}-000001` }),
        }),
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'sale.order.quoted',
        expect.objectContaining({
          tenantId: 'tenant-1',
          issuedById: 'user-1',
        }),
      );
      expect(result).toBeDefined();
    });
  });

  describe('collectPayment', () => {
    const payment = (amount: number, paymentMethod: 'CASH' | 'CARD') => ({
      payments: [{ amount, paymentMethod, paymentDate: '2026-11-27' }],
    });

    it('asks for the rest before moving the order', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ total: 15_483 }),
      );

      await expect(
        service.collectPayment('tenant-1', 'order-1', payment(15_400, 'CASH')),
      ).rejects.toThrow('Faltan Gs. 50 por cobrar');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('does not find an order of another company', async () => {
      saleOrdersRepository.findById.mockResolvedValue(null);

      await expect(
        service.collectPayment('tenant-2', 'order-1', payment(15_450, 'CASH')),
      ).rejects.toThrow('Pedido no encontrado');
      expect(saleOrdersRepository.findById).toHaveBeenCalledWith(
        'tenant-2',
        'order-1',
      );
    });

    it('records each payment in Treasury and keeps the account on it', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ total: 15_483, branchId: 'branch-1' }),
      );
      treasury.record.mockResolvedValue({
        accountId: 'acc-bank',
        movementId: 'mov-1',
      });

      await service.collectPayment(
        'tenant-1',
        'order-1',
        {
          payments: [
            {
              amount: 15_483,
              paymentMethod: 'BANK_TRANSFER',
              paymentDate: '2026-12-11',
              financialAccountId: 'acc-bank',
            },
          ],
        },
        'user-1',
      );

      const [, , entry] = treasury.record.mock.calls[0];
      expect(entry).toEqual(
        expect.objectContaining({
          direction: 'IN',
          paymentMethod: 'BANK_TRANSFER',
          accountId: 'acc-bank',
          branchId: 'branch-1',
          sourceType: 'SALE_PAYMENT',
        }),
      );
      expect(entry.amount.toString()).toBe('15483');
      const rows = tx.salePayment.createMany.mock.calls[0][0].data;
      expect(rows[0]).toEqual(
        expect.objectContaining({
          id: entry.sourceId,
          financialAccountId: 'acc-bank',
        }),
      );
    });

    it('does not collect when Treasury has no account for the method', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ total: 15_483 }),
      );
      treasury.record.mockRejectedValue(
        new UnprocessableEntityException('No hay una cuenta de Tesorería'),
      );

      await expect(
        service.collectPayment('tenant-1', 'order-1', payment(15_483, 'CARD')),
      ).rejects.toThrow('No hay una cuenta de Tesorería');
      expect(tx.salePayment.createMany).not.toHaveBeenCalled();
    });
  });

  describe('registerDownPayment', () => {
    beforeEach(() => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CREDIT_APPROVED', branchId: 'branch-1' }),
      );
      jest
        .spyOn(saleOrdersRepository as any, 'findDownPayment')
        .mockResolvedValue(null);
    });

    it('records the down payment in Treasury in the same transaction', async () => {
      treasury.record.mockResolvedValue({
        accountId: 'acc-till',
        movementId: 'mov-1',
      });

      const result = await service.registerDownPayment(
        'tenant-1',
        'order-1',
        { amount: 500_000, paymentMethod: 'CASH', paymentDate: '2026-12-11' },
        'user-1',
      );

      const [txArg, , entry] = treasury.record.mock.calls[0];
      expect(txArg).toBe(tx);
      expect(entry).toEqual(
        expect.objectContaining({
          direction: 'IN',
          amount: 500_000,
          branchId: 'branch-1',
          sourceType: 'DOWN_PAYMENT',
          sourceId: result.id,
        }),
      );
      expect(result.financialAccountId).toBe('acc-till');
    });

    it('does not register it when Treasury refuses', async () => {
      treasury.record.mockRejectedValue(
        new UnprocessableEntityException('No hay una cuenta de Tesorería'),
      );

      await expect(
        service.registerDownPayment('tenant-1', 'order-1', {
          amount: 500_000,
          paymentMethod: 'CARD',
          paymentDate: '2026-12-11',
        }),
      ).rejects.toThrow('No hay una cuenta de Tesorería');
      expect(tx.downPayment.create).not.toHaveBeenCalled();
    });
  });

  // ── createPosSale ────────────────────────────────────────────────────────────

  describe('createPosSale', () => {
    const baseDto = {
      items: [
        {
          productId: 'prod-1',
          warehouseId: 'wh-1',
          quantity: 2,
          unitPrice: 2_500_000,
        },
      ],
      payments: [{ amount: 5_000_000, paymentMethod: 'CASH' as const }],
    };

    it('accepts POS sales only when POS is enabled', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ salesChannels: ['POS'] }),
      ]);

      await expect(
        service.createPosSale('tenant-1', baseDto, 'session-1', 'user-1'),
      ).resolves.toBeDefined();
    });

    it('takes cash rounded down to 50 and refuses to charge less', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ salesChannels: ['POS'] }),
      ]);
      const sale = (amount: number) => ({
        items: [{ ...baseDto.items[0], quantity: 1, unitPrice: 15_483 }],
        payments: [{ amount, paymentMethod: 'CASH' as const }],
      });

      await expect(
        service.createPosSale('tenant-1', sale(15_450), 'session-1', 'user-1'),
      ).resolves.toBeDefined();
      await expect(
        service.createPosSale('tenant-1', sale(15_400), 'session-1', 'user-1'),
      ).rejects.toThrow('Faltan Gs. 50 por cobrar');
    });

    it('does not take more than the total by card', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ salesChannels: ['POS'] }),
      ]);

      await expect(
        service.createPosSale(
          'tenant-1',
          {
            ...baseDto,
            payments: [{ amount: 6_000_000, paymentMethod: 'CARD' as const }],
          },
          'session-1',
          'user-1',
        ),
      ).rejects.toThrow('no se puede cobrar más que el total');
    });

    it('rejects POS when only NORMAL is enabled', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ salesChannels: ['NORMAL'] }),
      ]);

      await expect(
        service.createPosSale('tenant-1', baseDto, 'session-1', 'user-1'),
      ).rejects.toThrow(/Heladera Samsung.*POS/);
    });

    it('rejects every channel for an active product with no channels', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ salesChannels: [] }),
      ]);

      await expect(
        service.create(
          'tenant-1',
          { ...baseDto, customerId: 'customer-1' },
          undefined,
          false,
          ['sales:create'],
        ),
      ).rejects.toThrow(/Heladera Samsung.*NORMAL/);
      await expect(
        service.createPosSale('tenant-1', baseDto, 'session-1', 'user-1'),
      ).rejects.toThrow(/Heladera Samsung.*POS/);
    });

    it('creates a DELIVERED order in one transaction and emits sale.payment.collected', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);

      const result = await service.createPosSale(
        'tenant-1',
        baseDto,
        'session-1',
        'user-1',
      );

      expect(result.status).toBe('DELIVERED');
      expect(tx.saleOrder.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            channel: 'POS',
            saleType: 'CASH',
            posSessionId: 'session-1',
          }),
        }),
      );
      expect(tx.stockMovement.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ type: 'OUT' }),
        }),
      );
      expect(tx.salePayment.createMany).toHaveBeenCalled();
      expect(outbox.enqueue).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'sale.payment.collected',
        expect.objectContaining({ tenantId: 'tenant-1' }),
      );
      expect(outbox.dispatch).toHaveBeenCalledWith('event-1');
      expect(result).not.toHaveProperty('eventId');
    });

    it('puts the cash into the terminal account without the change', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({
          isSerialized: false,
          unitCode: 77,
          salesChannels: ['POS'],
        }),
      ]);
      treasury.record.mockImplementation((_tx, _tenant, entry) =>
        Promise.resolve({
          accountId: entry.accountId ?? 'acc-card',
          movementId: 'mov',
        }),
      );

      await service.createPosSale(
        'tenant-1',
        {
          items: [{ ...baseDto.items[0], quantity: 1, unitPrice: 15_483 }],
          payments: [
            { amount: 5_000, paymentMethod: 'CARD' as const },
            { amount: 20_000, paymentMethod: 'CASH' as const },
          ],
        },
        'session-1',
        'user-1',
      );

      const entries = treasury.record.mock.calls.map(([, , e]) => e);
      expect(
        entries.map((e) => [e.paymentMethod, e.amount.toString(), e.accountId]),
      ).toEqual([
        ['CARD', '5000', undefined],
        ['CASH', '10450', 'acc-till'],
      ]);
      const rows = tx.salePayment.createMany.mock.calls[0][0].data;
      expect(rows.map((r: any) => [r.amount, r.financialAccountId])).toEqual([
        [5_000, 'acc-card'],
        [20_000, 'acc-till'],
      ]);
    });

    it('saves inside the transaction it is given and leaves publishing to the caller', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);

      const result = await service.createPosSaleInTransaction(
        tx,
        'tenant-1',
        baseDto,
        'session-1',
        'user-1',
      );

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.saleOrder.create).toHaveBeenCalled();
      expect(outbox.enqueue).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'sale.payment.collected',
        expect.anything(),
      );
      expect(outbox.dispatch).not.toHaveBeenCalled();
      expect(result.eventIds).toEqual(['event-1']);
    });

    it('rejects the sale when there is not enough stock', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      tx.stockMovement.groupBy.mockResolvedValue([
        { productId: 'prod-1', warehouseId: 'wh-1', _sum: { quantity: 1 } },
      ]);

      await expect(
        service.createPosSale('tenant-1', baseDto, 'session-1', 'user-1'),
      ).rejects.toThrow('Heladera Samsung (disponible 1, pedido 2)');
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
    });

    it('rejects when the POS session is not OPEN (closed mid-request)', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      tx.posSession.findFirst.mockResolvedValue(null);

      await expect(
        service.createPosSale('tenant-1', baseDto, 'session-1', 'user-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(tx.saleOrder.create).not.toHaveBeenCalled();
    });

    it('resolves a walk-in "Consumidor Final" customer when customerId is omitted', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      tx.customer.findFirst.mockResolvedValue(null); // no walk-in customer yet for this tenant

      await service.createPosSale('tenant-1', baseDto, 'session-1', 'user-1');

      expect(tx.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            firstName: 'Consumidor',
            lastName: 'Final',
          }),
        }),
      );
      expect(tx.saleOrder.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ customerId: 'cust-walkin' }),
        }),
      );
    });

    it('throws UnprocessableEntityException when a serialized product has the wrong serial count', async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: true, unitCode: 77 }),
      ]);

      const dto = {
        items: [
          {
            productId: 'prod-1',
            quantity: 2,
            unitPrice: 2_500_000,
            serialNumbers: ['SN001'],
          },
        ],
        payments: [{ amount: 5_000_000, paymentMethod: 'CASH' as const }],
      };

      await expect(
        service.createPosSale('tenant-1', dto, 'session-1', 'user-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it("resolves branchId from the cashier's user before opening the transaction", async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      prisma.user.findFirst.mockResolvedValue({ branchId: 'branch-cashier' });

      await service.createPosSale('tenant-1', baseDto, 'session-1', 'user-1');

      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: { id: 'user-1', tenantId: 'tenant-1' },
        select: { branchId: true },
      });
      expect(tx.saleOrder.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: 'branch-cashier' }),
        }),
      );
    });

    it("falls back to the tenant's main branch when the cashier has no branch assigned", async () => {
      productsRepository.findManyByIds.mockResolvedValue([
        makeProduct({ isSerialized: false, unitCode: 77 }),
      ]);
      prisma.user.findFirst.mockResolvedValue({ branchId: null });
      prisma.branch.findFirst.mockResolvedValue({ id: 'branch-main' });

      await service.createPosSale('tenant-1', baseDto, 'session-1', 'user-1');

      expect(tx.saleOrder.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: 'branch-main' }),
        }),
      );
    });
  });

  // ── confirm ────────────────────────────────────────────────────────────────

  describe('confirm', () => {
    it('throws UnprocessableEntityException when order is not in a confirmable status', async () => {
      tx.saleOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.confirm('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
    });

    it('confirms a PENDING order and emits event', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CONFIRMED', items: [makeOrderItem()] }),
      );

      await service.confirm('tenant-1', 'order-1');

      expect(tx.saleOrder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenantId: 'tenant-1' }),
          data: { status: 'CONFIRMED' },
        }),
      );
      expect(outbox.enqueue).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'sale.order.completed',
        { tenantId: 'tenant-1', saleOrderId: 'order-1' },
      );
      expect(outbox.dispatch).toHaveBeenCalledWith('event-1');
    });

    it('reserves stock for a credit order that has no reservation yet', async () => {
      tx.saleOrderItem.findMany.mockResolvedValue([
        {
          ...makeOrderItem(),
          warehouseId: 'wh-1',
          product: { name: 'Heladera', isSerialized: false, unitCode: 77 },
        },
      ]);
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CONFIRMED' }),
      );

      await service.confirm('tenant-1', 'order-1');

      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'RESERVED',
          quantity: -2,
          referenceId: 'item-1',
        }),
      });
    });

    it('reserves a line sold in presentations in the product unit', async () => {
      tx.saleOrderItem.findMany.mockResolvedValue([
        {
          ...makeOrderItem(),
          unitFactor: new Prisma.Decimal(100),
          warehouseId: 'wh-1',
          product: { name: 'Cable', isSerialized: false, unitCode: 87 },
        },
      ]);
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CONFIRMED' }),
      );

      await service.confirm('tenant-1', 'order-1');

      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'RESERVED',
          quantity: -200,
          referenceId: 'item-1',
        }),
      });
    });

    it('does not reserve again items that already have a reservation (cash orders)', async () => {
      tx.saleOrderItem.findMany.mockResolvedValue([
        {
          ...makeOrderItem(),
          warehouseId: 'wh-1',
          product: { name: 'Heladera', isSerialized: false, unitCode: 77 },
        },
      ]);
      tx.stockMovement.groupBy.mockImplementation(({ by }: { by: string[] }) =>
        Promise.resolve(
          by[0] === 'referenceId'
            ? [{ referenceId: 'item-1', _sum: { quantity: -2 } }]
            : [],
        ),
      );
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CONFIRMED' }),
      );

      await service.confirm('tenant-1', 'order-1');

      expect(tx.stockMovement.create).not.toHaveBeenCalled();
    });

    it('rejects the confirmation when there is not enough stock to reserve', async () => {
      tx.saleOrderItem.findMany.mockResolvedValue([
        {
          ...makeOrderItem({ quantity: 5 }),
          warehouseId: 'wh-1',
          product: { name: 'Heladera', isSerialized: false, unitCode: 77 },
        },
      ]);
      tx.stockMovement.groupBy.mockImplementation(({ by }: { by: string[] }) =>
        Promise.resolve(
          by[0] === 'productId'
            ? [
                {
                  productId: 'prod-1',
                  warehouseId: 'wh-1',
                  _sum: { quantity: 3 },
                },
              ]
            : [],
        ),
      );

      await expect(service.confirm('tenant-1', 'order-1')).rejects.toThrow(
        'No hay stock suficiente de: Heladera (disponible 3, pedido 5)',
      );
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  // ── cancel ─────────────────────────────────────────────────────────────────

  describe('cancel', () => {
    it('throws UnprocessableEntityException when order is CONFIRMED', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CONFIRMED' }),
      );

      await expect(
        service.cancel('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('cancels a PENDING order and releases its active reservation', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING', items: [makeOrderItem()] }),
      );
      tx.stockMovement.groupBy.mockResolvedValue([
        { referenceId: 'item-1', _sum: { quantity: -2 } },
      ]);

      const result = await service.cancel('tenant-1', 'order-1');

      expect(tx.saleOrder.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'CANCELLED' } }),
      );
      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'RESERVED',
          quantity: 2,
          referenceId: 'item-1',
        }),
      });
      expect(result).toBeDefined();
    });

    it('does not create a release when nothing is reserved', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING', items: [makeOrderItem()] }),
      );
      tx.stockMovement.groupBy.mockResolvedValue([]);

      await service.cancel('tenant-1', 'order-1');

      expect(tx.stockMovement.create).not.toHaveBeenCalled();
    });

    it('tells Logistics through the outbox, so the delivery does not go out', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING', items: [makeOrderItem()] }),
      );

      await service.cancel('tenant-1', 'order-1');

      expect(outbox.enqueue).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'sale.order.cancelled',
        { tenantId: 'tenant-1', saleOrderId: 'order-1' },
      );
      expect(outbox.dispatch).toHaveBeenCalledWith('event-1');
    });
  });

  // ── cancelUndoneSale ───────────────────────────────────────────────────────

  describe('cancelUndoneSale', () => {
    const voided = { invoiceId: 'inv-1', creditNote: false };
    const movements = () =>
      tx.stockMovement.create.mock.calls.map(
        (c: [{ data: { type: string; quantity: number } }]) => [
          c[0].data.type,
          c[0].data.quantity,
        ],
      );

    it.each(['CONFIRMED', 'INVOICED', 'PAYMENT_RECEIVED'])(
      'cancels an undelivered %s order and only releases its reservation',
      async (status) => {
        saleOrdersRepository.findById.mockResolvedValue(
          makeOrder({ status, items: [makeOrderItem()] }),
        );
        tx.stockMovement.groupBy.mockResolvedValue([
          { referenceId: 'item-1', _sum: { quantity: -2 } },
        ]);

        await service.cancelUndoneSale('tenant-1', 'order-1', voided);

        expect(prisma.saleOrder.updateMany).toHaveBeenCalledWith({
          where: { id: 'order-1', tenantId: 'tenant-1', status },
          data: { status: 'CANCELLED' },
        });
        // Antes la anulación sumaba una entrada sin que hubiera salido nada.
        expect(movements()).toEqual([['RESERVED', 2]]);
        expect(outbox.enqueue).toHaveBeenCalledWith(
          tx,
          'tenant-1',
          'sale.order.cancelled',
          { tenantId: 'tenant-1', saleOrderId: 'order-1' },
        );
        expect(outbox.dispatch).toHaveBeenCalledWith('event-1');
      },
    );

    it('frees the serial numbers assigned to an undelivered order', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'INVOICED',
          items: [
            makeOrderItem({ id: 'item-s', product: { isSerialized: true } }),
            makeOrderItem({ id: 'item-p' }),
          ],
        }),
      );

      await service.cancelUndoneSale('tenant-1', 'order-1', voided);

      expect(tx.productUnit.updateMany).toHaveBeenCalledWith({
        where: { saleOrderItemId: { in: ['item-s'] } },
        data: { saleOrderItemId: null },
      });
    });

    it('brings a delivered order back to stock', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'DELIVERED', items: [makeOrderItem()] }),
      );
      tx.saleOrderItem.findMany.mockResolvedValue([
        {
          id: 'item-1',
          productId: 'prod-1',
          quantity: 2,
          unitCode: null,
          unitFactor: null,
          warehouseId: 'wh-1',
          product: { name: 'Heladera', unitCode: 77, isSerialized: false },
        },
      ]);

      await service.cancelUndoneSale('tenant-1', 'order-1', voided);

      expect(tx.stockMovement.create).toHaveBeenCalledTimes(1);
      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'IN',
          quantity: 2,
          productId: 'prod-1',
          warehouseId: 'wh-1',
          referenceId: 'inv-1',
        }),
      });
      expect(outbox.enqueue).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'sale.order.cancelled',
        expect.anything(),
      );
    });

    it('leaves a delivered order alone when a credit note undid it: the note decided what came back', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'DELIVERED', items: [makeOrderItem()] }),
      );

      await service.cancelUndoneSale('tenant-1', 'order-1', {
        invoiceId: 'inv-1',
        creditNote: true,
      });

      expect(prisma.saleOrder.updateMany).not.toHaveBeenCalled();
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
    });

    it('cancels an undelivered order undone by a total credit note', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'INVOICED', items: [makeOrderItem()] }),
      );

      await service.cancelUndoneSale('tenant-1', 'order-1', {
        invoiceId: 'inv-1',
        creditNote: true,
      });

      expect(prisma.saleOrder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'CANCELLED' } }),
      );
    });

    it('is harmless when the event repeats', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CANCELLED', items: [makeOrderItem()] }),
      );

      await service.cancelUndoneSale('tenant-1', 'order-1', voided);

      expect(prisma.saleOrder.updateMany).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('fails, to be retried, when the order changed meanwhile', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'INVOICED', items: [makeOrderItem()] }),
      );
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.cancelUndoneSale('tenant-1', 'order-1', voided),
      ).rejects.toThrow('cambió mientras se cancelaba');
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  // ── deliver ────────────────────────────────────────────────────────────────

  describe('deliver', () => {
    it('releases the reservation and creates the OUT movement', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'DELIVERED',
          saleType: 'CREDIT',
          items: [makeOrderItem()],
        }),
      );
      tx.stockMovement.groupBy.mockResolvedValue([
        { referenceId: 'item-1', _sum: { quantity: -2 } },
      ]);

      await service.deliver('tenant-1', 'order-1');

      const types = tx.stockMovement.create.mock.calls.map(
        (c: [{ data: { type: string; quantity: number } }]) => [
          c[0].data.type,
          c[0].data.quantity,
        ],
      );
      expect(types).toEqual([
        ['RESERVED', 2],
        ['OUT', -2],
      ]);
    });

    it('delivers an invoiced order and sends the lot consumption through the outbox', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'INVOICED', items: [makeOrderItem()] }),
      );

      await service.deliver('tenant-1', 'order-1', 'user-1');

      expect(prisma.saleOrder.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'order-1',
          tenantId: 'tenant-1',
          status: { in: ['CONFIRMED', 'INVOICED', 'PAYMENT_RECEIVED'] },
        },
        data: { status: 'DELIVERED' },
      });
      expect(outbox.enqueue).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'sale.order.stock_out',
        { tenantId: 'tenant-1', saleOrderId: 'order-1' },
      );
      expect(outbox.dispatch).toHaveBeenCalledWith('event-1');
      expect(eventEmitter.emit).not.toHaveBeenCalledWith(
        'sale.order.stock_out',
        expect.anything(),
      );
    });

    it('rejects an order that cannot be delivered without touching stock', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING', items: [makeOrderItem()] }),
      );
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.deliver('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    // Con Logística activa la entrega pasa por sus autorizaciones y su nota.
    it('is closed to Sales while the tenant uses Logistics', async () => {
      tenantModules.isActive.mockResolvedValue(true);

      await expect(service.deliver('tenant-1', 'order-1')).rejects.toThrow(
        /desde Logística/,
      );
      expect(tenantModules.isActive).toHaveBeenCalledWith(
        'tenant-1',
        'logistics',
      );
      expect(prisma.saleOrder.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('handleDeliveryConfirmed', () => {
    it('applies the stock-out once even if Logistics announces the delivery again', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'DELIVERED', items: [makeOrderItem()] }),
      );
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 0 });

      await service.handleDeliveryConfirmed('tenant-1', 'order-1', 'user-1');

      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('reports a delivered note for an order that cannot be delivered', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CANCELLED', items: [makeOrderItem()] }),
      );
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 0 });
      const error = jest
        .spyOn(service['logger'], 'error')
        .mockImplementation(() => undefined);

      await service.handleDeliveryConfirmed('tenant-1', 'order-1');

      expect(error).toHaveBeenCalledWith(expect.stringContaining('CANCELLED'));
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
    });

    it('stays quiet when the order was already delivered', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'DELIVERED', items: [makeOrderItem()] }),
      );
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 0 });
      const error = jest.spyOn(service['logger'], 'error');

      await service.handleDeliveryConfirmed('tenant-1', 'order-1');

      expect(error).not.toHaveBeenCalled();
    });

    it('does not depend on whether the tenant uses Logistics', async () => {
      tenantModules.isActive.mockResolvedValue(true);
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'INVOICED', items: [makeOrderItem()] }),
      );

      await service.handleDeliveryConfirmed('tenant-1', 'order-1');

      expect(outbox.enqueue).toHaveBeenCalledWith(
        tx,
        'tenant-1',
        'sale.order.stock_out',
        { tenantId: 'tenant-1', saleOrderId: 'order-1' },
      );
    });
  });

  // ── approveCredit ─────────────────────────────────────────────────────────

  describe('approveCredit', () => {
    it('throws UnprocessableEntityException when order is not pending approval', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CONFIRMED' }),
      );

      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('blocks approval for a customer rated 6 (uncollectible) without changing the order', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING_CREDIT_APPROVAL' }),
      );
      creditEvaluationService.getCustomerCreditHistory.mockResolvedValue({
        score: 6,
      });

      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).rejects.toThrow('incobrable/judicial');
      expect(
        creditEvaluationService.getCustomerCreditHistory,
      ).toHaveBeenCalledWith('tenant-1', 'cust-1');
      expect(prisma.saleOrder.updateMany).not.toHaveBeenCalled();
    });

    it('does not block approval for a customer rated 5', async () => {
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 1 });
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING_CREDIT_APPROVAL' }),
      );
      creditEvaluationService.getCustomerCreditHistory.mockResolvedValue({
        score: 5,
      });

      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).resolves.toBeDefined();
    });

    it('approves a PENDING_CREDIT_APPROVAL order', async () => {
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 1 });
      saleOrdersRepository.findById
        .mockResolvedValueOnce(makeOrder({ status: 'PENDING_CREDIT_APPROVAL' }))
        .mockResolvedValue(makeOrder({ status: 'CREDIT_APPROVED' }));

      const result = await service.approveCredit(
        'tenant-1',
        'order-1',
        'user-1',
      );

      expect(prisma.saleOrder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: 'PENDING_CREDIT_APPROVAL' }),
          data: expect.objectContaining({ status: 'CREDIT_APPROVED' }),
        }),
      );
      expect(result?.status).toBe('CREDIT_APPROVED');
    });

    it('blocks credit approval when stock was consumed during evaluation', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING_CREDIT_APPROVAL' }),
      );
      tx.saleOrderItem.findMany.mockResolvedValue([
        {
          ...makeOrderItem({ quantity: 2 }),
          warehouseId: 'wh-1',
          product: {
            name: 'Heladera Samsung',
            isSerialized: false,
            unitCode: 77,
          },
        },
      ]);
      tx.stockMovement.groupBy.mockImplementation(({ by }: { by: string[] }) =>
        Promise.resolve(
          by[0] === 'productId'
            ? [
                {
                  productId: 'prod-1',
                  warehouseId: 'wh-1',
                  _sum: { quantity: 0 },
                },
              ]
            : [],
        ),
      );

      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).rejects.toThrow(
        'No hay stock suficiente de: Heladera Samsung (disponible 0, pedido 2)',
      );
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('blocks approval when the customer has overdue installments', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 100_000, quantity: 1 }],
        }),
      );
      prisma.installment.count.mockResolvedValue(2);

      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(prisma.saleOrder.updateMany).not.toHaveBeenCalled();
    });

    it('blocks approval when outstanding debt plus the new order exceeds the credit limit', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 600_000, quantity: 1 }],
        }),
      );
      prisma.customer.findFirst.mockResolvedValue({ creditLimit: 1_000_000 });
      prisma.loan.findMany.mockResolvedValue([
        { totalAmount: 500_000, installments: [{ paidAmount: 0 }] }, // saldo pendiente 500_000
      ]);

      // deuda activa 500_000 + pedido 600_000 = 1_100_000 > límite 1_000_000
      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    // La deuda activa se cuenta sobre el total financiado: el pedido también,
    // con el recargo y el interés que va a tener su préstamo.
    it('counts the surcharge and the interest of the new order against the credit limit', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 900_000, quantity: 1 }],
          surchargeType: 'FIXED',
          surchargeAmount: 50_000,
          interestRate: 10,
        }),
      );
      prisma.customer.findFirst.mockResolvedValue({ creditLimit: 1_000_000 });
      prisma.loan.findMany.mockResolvedValue([]);

      // contado 950.000 entra en el límite; financiado 1.045.000 no
      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).rejects.toThrow(/pedido: 1045000/);
    });

    it('allows approval when an active loan is almost fully paid — counts outstanding balance, not the original amount (regression)', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 600_000, quantity: 1 }],
        }),
      );
      prisma.customer.findFirst.mockResolvedValue({ creditLimit: 1_000_000 });
      // préstamo original de 900_000, pero ya pagó 850_000 -> saldo pendiente 50_000
      prisma.loan.findMany.mockResolvedValue([
        { totalAmount: 900_000, installments: [{ paidAmount: 850_000 }] },
      ]);

      // con el bug viejo: 900_000 + 600_000 = 1_500_000 > 1_000_000 -> bloqueaba mal
      // arreglado: 50_000 (saldo) + 600_000 = 650_000 <= 1_000_000 -> aprueba
      const result = await service.approveCredit(
        'tenant-1',
        'order-1',
        'user-1',
      );

      expect(prisma.saleOrder.updateMany).toHaveBeenCalled();
      expect(result).toBeDefined();
    });

    it('blocks approval when the proposed installment exceeds income capacity', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 900_000, quantity: 1 }],
        }),
      );
      creditEvaluationService.evaluateIncomeCapacity.mockResolvedValue({
        applicable: true,
        monthlyIncome: 3_000_000,
        maxIncomePercentage: 30,
        maxAllowed: 900_000,
        currentCommitment: 500_000,
        proposedMonthlyPayment: 900_000,
        available: 400_000,
        exceeds: true,
      });

      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(prisma.saleOrder.updateMany).not.toHaveBeenCalled();
    });

    it('passes the declared income of every guarantor on the order to the capacity check', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 900_000, quantity: 1 }],
          guarantors: [
            { monthlyIncome: 1_000_000 },
            { monthlyIncome: null },
            { monthlyIncome: 500_000 },
          ],
        }),
      );

      await service.approveCredit('tenant-1', 'order-1');

      expect(
        creditEvaluationService.evaluateIncomeCapacity,
      ).toHaveBeenCalledWith(
        'tenant-1',
        'cust-1',
        expect.any(Number),
        [1_000_000, 0, 500_000],
      );
    });

    it('allows approval when income capacity does not apply (no salary/config data)', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 900_000, quantity: 1 }],
        }),
      );

      const result = await service.approveCredit(
        'tenant-1',
        'order-1',
        'user-1',
      );

      expect(prisma.saleOrder.updateMany).toHaveBeenCalled();
      expect(result).toBeDefined();
    });

    it('blocks approval when a bureau check is required but not yet registered', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 100_000, quantity: 1 }],
        }),
      );
      creditEvaluationService.getBureauCheckStatus.mockResolvedValue({
        required: true,
        latestResult: null,
      });

      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(prisma.saleOrder.updateMany).not.toHaveBeenCalled();
    });

    it('blocks approval when the latest bureau check is flagged', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 100_000, quantity: 1 }],
        }),
      );
      creditEvaluationService.getBureauCheckStatus.mockResolvedValue({
        required: false,
        latestResult: 'FLAGGED',
      });

      await expect(
        service.approveCredit('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(prisma.saleOrder.updateMany).not.toHaveBeenCalled();
    });

    it('allows approval when the latest bureau check is clean', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'PENDING_CREDIT_APPROVAL',
          items: [{ unitPrice: 100_000, quantity: 1 }],
        }),
      );
      creditEvaluationService.getBureauCheckStatus.mockResolvedValue({
        required: false,
        latestResult: 'CLEAN',
      });

      const result = await service.approveCredit(
        'tenant-1',
        'order-1',
        'user-1',
      );

      expect(prisma.saleOrder.updateMany).toHaveBeenCalled();
      expect(result).toBeDefined();
    });
  });

  // ── requestAdjustment ────────────────────────────────────────────────────

  describe('requestAdjustment', () => {
    it('transitions a pending-approval order to CREDIT_NEEDS_ADJUSTMENT', async () => {
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 1 });
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CREDIT_NEEDS_ADJUSTMENT' }),
      );

      const result = await service.requestAdjustment(
        'tenant-1',
        'order-1',
        { suggestedAlternatives: ['ADD_GUARANTOR'], note: 'Falta garante' },
        'user-1',
      );

      expect(prisma.saleOrder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: 'PENDING_CREDIT_APPROVAL' }),
          data: expect.objectContaining({
            status: 'CREDIT_NEEDS_ADJUSTMENT',
            suggestedAlternatives: ['ADD_GUARANTOR'],
            adjustmentNote: 'Falta garante',
          }),
        }),
      );
      expect(result?.status).toBe('CREDIT_NEEDS_ADJUSTMENT');
    });

    it('throws UnprocessableEntityException when order is not pending approval', async () => {
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.requestAdjustment('tenant-1', 'order-1', {
          suggestedAlternatives: ['MORE_INSTALLMENTS'],
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  // ── addGuarantor ─────────────────────────────────────────────────────────

  describe('addGuarantor', () => {
    it('creates a guarantor and leaves the order in CREDIT_NEEDS_ADJUSTMENT', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CREDIT_NEEDS_ADJUSTMENT' }),
      );

      const dto = {
        firstName: 'Juan',
        lastName: 'Pérez',
        documentType: 'CI' as never,
        documentNumber: '1234567',
      };
      const result = await service.addGuarantor(
        'tenant-1',
        'order-1',
        dto,
        'user-1',
      );

      expect(guarantorsRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-1',
          saleOrderId: 'order-1',
          firstName: 'Juan',
        }),
      );
      expect(prisma.saleOrder.update).not.toHaveBeenCalled();
      expect(prisma.saleOrder.updateMany).not.toHaveBeenCalled();
      expect(result?.status).toBe('CREDIT_NEEDS_ADJUSTMENT');
    });

    it('throws UnprocessableEntityException when order does not need adjustments', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING_CREDIT_APPROVAL' }),
      );

      await expect(
        service.addGuarantor('tenant-1', 'order-1', {
          firstName: 'Juan',
          lastName: 'Pérez',
          documentType: 'CI',
          documentNumber: '1234567',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(guarantorsRepository.create).not.toHaveBeenCalled();
    });
  });

  // ── adjustOrder ──────────────────────────────────────────────────────────

  describe('adjustOrder', () => {
    it('throws when the order does not need adjustments', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING_CREDIT_APPROVAL' }),
      );

      await expect(
        service.adjustOrder('tenant-1', 'order-1', { installments: 6 }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('throws when there is nothing to change', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CREDIT_NEEDS_ADJUSTMENT' }),
      );

      await expect(
        service.adjustOrder('tenant-1', 'order-1', {}),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('replaces items, recalculates financedUnitPrice and totals, and keeps the status unchanged', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'CREDIT_NEEDS_ADJUSTMENT',
          saleType: 'CREDIT',
          installments: 3,
          interestRate: 15,
          surchargeType: null,
          surchargeAmount: null,
          items: [makeOrderItem({ id: 'old-item-1' })],
        }),
      );
      productsRepository.findManyByIds.mockResolvedValue([makeProduct()]);
      prisma.creditPlan.findFirst.mockResolvedValue({
        installments: 6,
        interestRate: 25,
        isActive: true,
      });

      await service.adjustOrder(
        'tenant-1',
        'order-1',
        {
          installments: 6,
          items: [
            {
              productId: 'prod-1',
              warehouseId: 'wh-1',
              quantity: 1,
              unitPrice: 2_500_000,
            },
          ],
        },
        'user-1',
      );

      expect(tx.productUnit.updateMany).toHaveBeenCalledWith({
        where: { saleOrderItemId: { in: ['old-item-1'] } },
        data: { saleOrderItemId: null },
      });
      expect(tx.saleOrderItem.deleteMany).toHaveBeenCalledWith({
        where: { saleOrderId: 'order-1' },
      });
      expect(tx.saleOrderItem.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            saleOrderId: 'order-1',
            productId: 'prod-1',
            financedUnitPrice: new Prisma.Decimal(3125000),
          }),
        }),
      );
      expect(tx.saleOrder.update).toHaveBeenCalledWith({
        where: { id: 'order-1' },
        data: {
          installments: 6,
          interestRate: 25,
          subtotal: new Prisma.Decimal(2500000),
          total: new Prisma.Decimal(2500000),
        },
      });
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({ action: 'sale.order.adjusted' }),
      );
    });

    it('recalculates financedUnitPrice on existing items when only installments change', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({
          status: 'CREDIT_NEEDS_ADJUSTMENT',
          saleType: 'CREDIT',
          installments: 3,
          interestRate: 15,
          surchargeType: null,
          surchargeAmount: null,
          items: [
            makeOrderItem({ id: 'item-1', quantity: 1, unitPrice: 2_000_000 }),
          ],
        }),
      );
      prisma.creditPlan.findFirst.mockResolvedValue({
        installments: 6,
        interestRate: 25,
        isActive: true,
      });

      await service.adjustOrder(
        'tenant-1',
        'order-1',
        { installments: 6 },
        'user-1',
      );

      expect(tx.saleOrderItem.deleteMany).not.toHaveBeenCalled();
      expect(tx.saleOrderItem.create).not.toHaveBeenCalled();
      expect(tx.saleOrderItem.update).toHaveBeenCalledWith({
        where: { id: 'item-1' },
        data: { financedUnitPrice: new Prisma.Decimal(2500000) },
      });
    });
  });

  // ── resubmitForApproval ──────────────────────────────────────────────────

  describe('markCreditViewed', () => {
    it('marks a pending request as viewed only the first time, scoped to the tenant', async () => {
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 1 });

      await expect(
        service.markCreditViewed('tenant-1', 'order-1', 'user-1'),
      ).resolves.toEqual({ marked: true });

      expect(prisma.saleOrder.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'order-1',
          tenantId: 'tenant-1',
          status: 'PENDING_CREDIT_APPROVAL',
          creditViewedAt: null,
        },
        data: { creditViewedAt: expect.any(Date), creditViewedById: 'user-1' },
      });
    });

    it('does nothing for a request already viewed, decided or of another tenant', async () => {
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.markCreditViewed('tenant-2', 'order-1', 'user-1'),
      ).resolves.toEqual({ marked: false });
    });
  });

  describe('retryQuotePdf', () => {
    beforeEach(() => {
      (eventEmitter as any).emitAsync = jest.fn().mockResolvedValue([]);
    });

    it('asks for the PDF and returns the quote once it exists', async () => {
      saleOrdersRepository.findById
        .mockResolvedValueOnce(
          makeOrder({ orderType: 'QUOTE', quotePdfFileId: null }),
        )
        .mockResolvedValueOnce(
          makeOrder({ orderType: 'QUOTE', quotePdfFileId: 'file-1' }),
        );

      const result = await service.retryQuotePdf(
        'tenant-1',
        'order-1',
        'user-1',
      );

      expect((eventEmitter as any).emitAsync).toHaveBeenCalledWith(
        'sale.order.quote_pdf.requested',
        { tenantId: 'tenant-1', saleOrderId: 'order-1', issuedById: 'user-1' },
      );
      expect(result.quotePdfFileId).toBe('file-1');
    });

    it('does nothing when the quote already has its PDF', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ orderType: 'QUOTE', quotePdfFileId: 'file-1' }),
      );

      await service.retryQuotePdf('tenant-1', 'order-1');

      expect((eventEmitter as any).emitAsync).not.toHaveBeenCalled();
    });

    it('reports a failure when the PDF is still missing', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ orderType: 'QUOTE', quotePdfFileId: null }),
      );

      await expect(
        service.retryQuotePdf('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('rejects orders that are not quotes and quotes of another tenant', async () => {
      saleOrdersRepository.findById.mockResolvedValueOnce(
        makeOrder({ orderType: 'STANDARD' }),
      );
      await expect(
        service.retryQuotePdf('tenant-1', 'order-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      saleOrdersRepository.findById.mockResolvedValueOnce(null);
      await expect(
        service.retryQuotePdf('tenant-2', 'order-1'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect((eventEmitter as any).emitAsync).not.toHaveBeenCalled();
    });
  });

  describe('resubmitForApproval', () => {
    it('moves the order back to PENDING_CREDIT_APPROVAL', async () => {
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'PENDING_CREDIT_APPROVAL' }),
      );

      await service.resubmitForApproval('tenant-1', 'order-1', 'user-1');

      expect(prisma.saleOrder.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'order-1',
          tenantId: 'tenant-1',
          status: 'CREDIT_NEEDS_ADJUSTMENT',
        },
        // Reenviada = nueva otra vez en la bandeja del analista.
        data: {
          status: 'PENDING_CREDIT_APPROVAL',
          creditViewedAt: null,
          creditViewedById: null,
        },
      });
    });

    it('throws when the order is not in CREDIT_NEEDS_ADJUSTMENT', async () => {
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.resubmitForApproval('tenant-1', 'order-1', 'user-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  // ── rejectCredit ─────────────────────────────────────────────────────────

  describe('rejectCredit', () => {
    it('throws UnprocessableEntityException when order is not pending approval', async () => {
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.rejectCredit(
          'tenant-1',
          'order-1',
          'motivo insuficiente fondos',
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('rejects a PENDING_CREDIT_APPROVAL order', async () => {
      prisma.saleOrder.updateMany.mockResolvedValue({ count: 1 });
      saleOrdersRepository.findById.mockResolvedValue(
        makeOrder({ status: 'CREDIT_REJECTED' }),
      );

      const result = await service.rejectCredit(
        'tenant-1',
        'order-1',
        'Saldo insuficiente',
        'user-1',
      );

      expect(prisma.saleOrder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: 'PENDING_CREDIT_APPROVAL' }),
          data: expect.objectContaining({ status: 'CREDIT_REJECTED' }),
        }),
      );
      expect(result?.status).toBe('CREDIT_REJECTED');
    });
  });

  // ── presupuesto para alguien que todavía no es cliente ─────────────────────

  describe('quote for someone who is not a customer yet', () => {
    const items = [
      {
        productId: 'prod-1',
        warehouseId: 'wh-1',
        quantity: 2,
        unitPrice: 2_500_000,
      },
    ];
    const prospect = {
      name: 'Ferretería El Tornillo SRL',
      document: '80012345-6',
      phone: '0981 123 456',
    };
    const QUOTES = ['sales:quotes:manage'];
    const createdWith = () =>
      tx.saleOrder.create.mock.calls[0][0].data as Record<string, unknown>;

    beforeEach(() => {
      productsRepository.findManyByIds.mockResolvedValue([makeProduct()]);
    });

    it('keeps the data typed by hand on the quote', async () => {
      await service.create(
        'tenant-1',
        { orderType: 'QUOTE', prospect, items },
        'user-1',
        false,
        QUOTES,
      );

      expect(createdWith()).toMatchObject({
        tenantId: 'tenant-1',
        status: 'QUOTED',
        // Cuelga del cliente genérico hasta que se convierte en pedido.
        customerId: 'cust-walkin',
        prospectName: 'Ferretería El Tornillo SRL',
        prospectDocument: '80012345-6',
        prospectPhone: '0981 123 456',
        prospectEmail: null,
        prospectAddress: null,
      });
    });

    it('leaves a quote for a registered customer as it was', async () => {
      await service.create(
        'tenant-1',
        { orderType: 'QUOTE', customerId: 'cust-1', items },
        'user-1',
        false,
        QUOTES,
      );

      expect(createdWith().customerId).toBe('cust-1');
      expect(createdWith().prospectName).toBeUndefined();
    });

    // Un pedido real termina en factura y cuenta por cobrar.
    it('refuses a real order without a registered customer', async () => {
      await expect(
        service.create('tenant-1', { prospect, items }, 'user-1', false, [
          'sales:create',
        ]),
      ).rejects.toThrow(/Solo un presupuesto/);
      expect(tx.saleOrder.create).not.toHaveBeenCalled();
    });

    it('refuses a quote with neither a customer nor typed data', async () => {
      await expect(
        service.create(
          'tenant-1',
          { orderType: 'QUOTE', items },
          'user-1',
          false,
          QUOTES,
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    // El id del cliente llega del navegador: tiene que ser de este tenant.
    it('refuses a customer that does not belong to the tenant', async () => {
      prisma.customer.findFirst.mockResolvedValue(null);

      await expect(
        service.create(
          'tenant-1',
          { orderType: 'QUOTE', customerId: 'cust-otro-tenant', items },
          'user-1',
          false,
          QUOTES,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.customer.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'cust-otro-tenant',
          tenantId: 'tenant-1',
          deletedAt: null,
        },
      });
      expect(tx.saleOrder.create).not.toHaveBeenCalled();
    });

    describe('converting it into an order', () => {
      const quote = (overrides = {}) =>
        makeOrder({
          status: 'QUOTED',
          orderType: 'QUOTE',
          saleType: 'CASH',
          customerId: 'cust-walkin',
          prospectName: 'Ferretería El Tornillo SRL',
          ...overrides,
        });

      it('asks to register the customer first', async () => {
        saleOrdersRepository.findById.mockResolvedValue(quote());

        await expect(
          service.convertQuoteToOrder('tenant-1', 'order-1', 'user-1'),
        ).rejects.toThrow(/todavía no es cliente/);
        expect(prisma.saleOrder.update).not.toHaveBeenCalled();
      });

      it('moves the order to the chosen customer and drops the typed data', async () => {
        saleOrdersRepository.findById.mockResolvedValue(quote());

        await service.convertQuoteToOrder(
          'tenant-1',
          'order-1',
          'user-1',
          'cust-1',
        );

        expect(prisma.saleOrder.update).toHaveBeenCalledWith({
          where: { id: 'order-1' },
          data: {
            status: 'PENDING',
            orderType: 'STANDARD',
            customerId: 'cust-1',
            prospectName: null,
            prospectDocument: null,
            prospectPhone: null,
            prospectEmail: null,
            prospectAddress: null,
          },
        });
      });

      it('refuses a customer of another tenant', async () => {
        saleOrdersRepository.findById.mockResolvedValue(quote());
        prisma.customer.findFirst.mockResolvedValue(null);

        await expect(
          service.convertQuoteToOrder(
            'tenant-1',
            'order-1',
            'user-1',
            'cust-otro-tenant',
          ),
        ).rejects.toBeInstanceOf(NotFoundException);
        expect(prisma.saleOrder.update).not.toHaveBeenCalled();
      });

      it('converts a quote of a registered customer without asking for one', async () => {
        saleOrdersRepository.findById.mockResolvedValue(
          quote({ customerId: 'cust-1', prospectName: null }),
        );

        await service.convertQuoteToOrder('tenant-1', 'order-1', 'user-1');

        expect(prisma.saleOrder.update).toHaveBeenCalledWith({
          where: { id: 'order-1' },
          data: { status: 'PENDING', orderType: 'STANDARD' },
        });
      });
    });
  });
});
