import { Prisma } from '@prisma/client';
import { StockRepository } from './stock.repository';

const WAREHOUSES = [
  { id: 'wh-active', name: 'Central', isActive: true },
  { id: 'wh-inactive', name: 'Anterior', isActive: false },
];

describe('StockRepository', () => {
  let repository: StockRepository;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'plain',
            name: 'Producto común',
            model: null,
            isSerialized: false,
            salesChannels: ['NORMAL'],
            salePrice: new Prisma.Decimal('1725000.00'),
            stockMin: 10,
            category: null,
            brand: null,
          },
          {
            id: 'serial',
            name: 'Producto serial',
            model: 'S-1',
            isSerialized: true,
            salesChannels: ['POS'],
            salePrice: null,
            stockMin: 0,
            category: null,
            brand: null,
          },
          {
            id: 'zero',
            name: 'Producto sin existencia',
            model: null,
            isSerialized: false,
            salesChannels: ['NORMAL'],
            salePrice: new Prisma.Decimal('0'),
            stockMin: 0,
            category: null,
            brand: null,
          },
        ]),
      },
      stockMovement: {
        groupBy: jest.fn().mockResolvedValue([
          {
            productId: 'plain',
            warehouseId: 'wh-active',
            _sum: { quantity: 4 },
          },
          {
            productId: 'plain',
            warehouseId: 'wh-inactive',
            _sum: { quantity: 2 },
          },
          {
            productId: 'plain',
            warehouseId: null,
            _sum: { quantity: 1 },
          },
        ]),
      },
      productUnit: {
        groupBy: jest.fn().mockResolvedValue([
          {
            productId: 'serial',
            warehouseId: 'wh-active',
            _count: { id: 3 },
          },
          {
            productId: 'serial',
            warehouseId: null,
            _count: { id: 1 },
          },
        ]),
      },
    };
    repository = new StockRepository(prisma);
  });

  it('projects movement and serialized stock, zero rows, null locations, and inactive locations with quantity', async () => {
    const result = await repository.findAll('tenant-1', {}, WAREHOUSES);

    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          status: 'ACTIVE',
          salesChannels: { isEmpty: false },
        }),
      }),
    );
    expect(result.warehouses).toEqual([
      { id: 'wh-active', name: 'Central', isActive: true },
      { id: 'wh-inactive', name: 'Anterior', isActive: false },
    ]);
    expect(result.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          product: expect.objectContaining({ id: 'plain' }),
          totalStock: 7,
          unassignedStock: 1,
          stockByWarehouse: [
            expect.objectContaining({ warehouseId: 'wh-active', quantity: 4 }),
            expect.objectContaining({
              warehouseId: 'wh-inactive',
              quantity: 2,
            }),
          ],
        }),
        expect.objectContaining({
          product: expect.objectContaining({ id: 'serial' }),
          totalStock: 4,
          unassignedStock: 1,
        }),
        expect.objectContaining({
          product: expect.objectContaining({ id: 'zero' }),
          totalStock: 0,
          unassignedStock: 0,
        }),
      ]),
    );
  });

  it('keeps company totals and zero rows when one warehouse is selected', async () => {
    const result = await repository.findAll(
      'tenant-1',
      { warehouseId: 'wh-inactive' },
      WAREHOUSES,
    );

    expect(
      result.items.find((row) => row.product.id === 'plain'),
    ).toMatchObject({
      totalStock: 7,
      stockByWarehouse: [
        expect.objectContaining({
          warehouseId: 'wh-inactive',
          quantity: 2,
        }),
      ],
    });
    expect(result.items.find((row) => row.product.id === 'zero')).toMatchObject(
      {
        totalStock: 0,
        stockByWarehouse: [
          expect.objectContaining({
            warehouseId: 'wh-inactive',
            quantity: 0,
          }),
        ],
      },
    );
  });

  it('counts only the stock of the given warehouses when asked to', async () => {
    const result = await repository.findAll(
      'tenant-1',
      {},
      [WAREHOUSES[0]],
      true,
    );

    expect(prisma.stockMovement.groupBy.mock.calls[0][0].where).toMatchObject({
      warehouseId: { in: ['wh-active'] },
    });
    expect(prisma.productUnit.groupBy.mock.calls[0][0].where).toMatchObject({
      warehouseId: { in: ['wh-active'] },
    });
    expect(result.warehouses.map((w) => w.id)).toEqual(['wh-active']);
  });

  it('counts the stock of every warehouse and the unassigned one by default', async () => {
    await repository.findAll('tenant-1', {}, WAREHOUSES);

    expect(
      prisma.stockMovement.groupBy.mock.calls[0][0].where,
    ).not.toHaveProperty('warehouseId');
  });

  it('exposes the sale price as a number and the reorder threshold of each product', async () => {
    const result = await repository.findAll('tenant-1', {}, WAREHOUSES);

    expect(result.items.map((row) => row.product)).toEqual([
      expect.objectContaining({
        id: 'plain',
        salePrice: 1725000,
        stockMin: 10,
      }),
      expect.objectContaining({ id: 'serial', salePrice: null, stockMin: 0 }),
      expect.objectContaining({ id: 'zero', salePrice: 0, stockMin: 0 }),
    ]);
  });

  it('returns a requested product even when it is not eligible for sale', async () => {
    await repository.findAll('tenant-1', { productId: 'plain' }, WAREHOUSES);

    const where = prisma.product.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      tenantId: 'tenant-1',
      deletedAt: null,
      id: 'plain',
    });
    expect(where).not.toHaveProperty('status');
    expect(where).not.toHaveProperty('salesChannels');
  });
});
