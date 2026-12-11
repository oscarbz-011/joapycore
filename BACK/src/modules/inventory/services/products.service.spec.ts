import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ProductsService } from './products.service';

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeProduct(overrides = {}) {
  return {
    id: 'prod-1',
    tenantId: 'tenant-1',
    name: 'Heladera Samsung',
    model: 'HRT-500',
    description: null,
    isSerialized: false,
    unitCode: 77,
    unit: 'unidad',
    costPrice: 2_000_000,
    salePrice: 2_500_000,
    categoryId: 'cat-1',
    status: 'ACTIVE' as const,
    deletedAt: null,
    brand: { id: 'brand-1', name: 'Samsung' },
    category: { id: 'cat-1', name: 'Heladeras' },
    ...overrides,
  };
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('ProductsService', () => {
  let service: ProductsService;
  let productsRepository: {
    findAll: jest.Mock;
    findById: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    softDelete: jest.Mock;
    getStock: jest.Mock;
    getSerializedStock: jest.Mock;
    findByBarcode: jest.Mock;
  };
  let productUnitsRepository: {
    createMany: jest.Mock;
    findByProduct: jest.Mock;
    moveInStockUnits: jest.Mock;
    markAdjustedOut: jest.Mock;
    restoreAdjustedOut: jest.Mock;
  };
  let productSuppliersRepository: {
    findByProduct: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
    clearPreferred: jest.Mock;
  };
  let productBatchesRepository: {
    findByProduct: jest.Mock;
    findAll: jest.Mock;
  };
  let eventEmitter: { emit: jest.Mock };
  let prisma: { $transaction: jest.Mock };
  let warehousesRepository: { findById: jest.Mock };
  let sources: { findTenantIndustry: jest.Mock };
  let suppliers: { findActive: jest.Mock };
  let stockMovementsRepository: {
    lockProducts: jest.Mock;
    sumByProductsAndWarehouse: jest.Mock;
    create: jest.Mock;
  };

  beforeEach(() => {
    productsRepository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      softDelete: jest.fn(),
      getStock: jest.fn().mockResolvedValue(10),
      getSerializedStock: jest.fn().mockResolvedValue(3),
      findByBarcode: jest.fn().mockResolvedValue(null),
      // Rubro del tenant — define el ProductKind por defecto al crear.
    };
    productUnitsRepository = {
      createMany: jest.fn(),
      findByProduct: jest.fn(),
      moveInStockUnits: jest.fn(),
      markAdjustedOut: jest.fn(),
      restoreAdjustedOut: jest.fn().mockResolvedValue(0),
    };
    productSuppliersRepository = {
      findByProduct: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      clearPreferred: jest.fn(),
    };
    productBatchesRepository = {
      findByProduct: jest.fn(),
      findAll: jest.fn(),
    };
    eventEmitter = { emit: jest.fn() };
    prisma = {
      $transaction: jest.fn().mockImplementation((callback) => callback({})),
    };
    warehousesRepository = {
      findById: jest.fn().mockResolvedValue({ id: 'wh-1', isActive: true }),
    };
    suppliers = { findActive: jest.fn().mockResolvedValue({ id: 'sup-1' }) };
    sources = {
      findTenantIndustry: jest.fn().mockResolvedValue('ELECTRODOMESTICOS'),
    };
    stockMovementsRepository = {
      lockProducts: jest.fn(),
      sumByProductsAndWarehouse: jest
        .fn()
        .mockResolvedValue(new Map([['prod-1::wh-1', 10]])),
      create: jest.fn(),
    };

    service = new ProductsService(
      productsRepository as any,
      productUnitsRepository as any,
      productSuppliersRepository as any,
      productBatchesRepository as any,
      eventEmitter as any,
      prisma as any,
      warehousesRepository as any,
      stockMovementsRepository as any,
      sources as any,
      suppliers,
    );
  });

  // ── findAll ────────────────────────────────────────────────────────────────

  describe('findAll', () => {
    it('delegates filters to repository', async () => {
      const filters = { search: 'heladera', categoryId: 'cat-1' };
      productsRepository.findAll.mockResolvedValue([makeProduct()]);

      await service.findAll('tenant-1', filters);

      expect(productsRepository.findAll).toHaveBeenCalledWith(
        'tenant-1',
        filters,
      );
    });
  });

  // ── findOne ────────────────────────────────────────────────────────────────

  describe('findOne', () => {
    it('returns the product when found', async () => {
      productsRepository.findById.mockResolvedValue(makeProduct());

      const result = await service.findOne('tenant-1', 'prod-1');

      expect(result.id).toBe('prod-1');
    });

    it('throws NotFoundException when product does not exist', async () => {
      productsRepository.findById.mockResolvedValue(null);

      await expect(service.findOne('tenant-1', 'ghost')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  // ── findOneWithStock ───────────────────────────────────────────────────────

  describe('findOneWithStock', () => {
    it('uses getStock for non-serialized products', async () => {
      productsRepository.findById.mockResolvedValue(
        makeProduct({ isSerialized: false, unitCode: 77 }),
      );

      const result = await service.findOneWithStock('tenant-1', 'prod-1');

      expect(productsRepository.getStock).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
      );
      expect(productsRepository.getSerializedStock).not.toHaveBeenCalled();
      expect(result.stock).toBe(10);
    });

    it('uses getSerializedStock for serialized products', async () => {
      productsRepository.findById.mockResolvedValue(
        makeProduct({ isSerialized: true, unitCode: 77 }),
      );

      const result = await service.findOneWithStock('tenant-1', 'prod-1');

      expect(productsRepository.getSerializedStock).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
      );
      expect(productsRepository.getStock).not.toHaveBeenCalled();
      expect(result.stock).toBe(3);
    });

    it('throws NotFoundException if product does not exist', async () => {
      productsRepository.findById.mockResolvedValue(null);

      await expect(
        service.findOneWithStock('tenant-1', 'ghost'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ── create ─────────────────────────────────────────────────────────────────

  describe('create', () => {
    const baseDto = {
      categoryId: 'cat-1',
      brandId: 'brand-1',
      name: 'Heladera Samsung',
      isSerialized: false,
      unitCode: 77,
      costPrice: 2_000_000,
      salePrice: 2_500_000,
    };

    it('defaults sellable product kinds to NORMAL only', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', baseDto);

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ salesChannels: ['NORMAL'] }),
      );
    });

    it('leaves raw materials without sales channels', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', {
        ...baseDto,
        kind: 'RAW_MATERIAL',
      });

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ salesChannels: [] }),
      );
    });

    it('holds the sales channels until the first receipt when asked to', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', {
        ...baseDto,
        sellOnFirstReceipt: true,
      });

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          status: 'ACTIVE',
          salesChannels: [],
          salesChannelsOnReceipt: ['NORMAL'],
        }),
      );
    });

    it('holds the channels that were explicitly requested', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', {
        ...baseDto,
        salesChannels: ['POS'],
        sellOnFirstReceipt: true,
      });

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          salesChannels: [],
          salesChannelsOnReceipt: ['POS'],
        }),
      );
    });

    it('preserves explicitly supplied channels', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', {
        ...baseDto,
        salesChannels: ['POS', 'ECOMMERCE'],
      } as any);

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ salesChannels: ['POS', 'ECOMMERCE'] }),
      );
    });

    it('passes dto fields to repository with default unit', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', baseDto);

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ name: 'Heladera Samsung', unitCode: 77 }),
      );
    });

    it('uses the SIFEN unit given', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', { ...baseDto, unitCode: 131 });

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ unitCode: 131 }),
      );
    });

    // ── Multi-rubro: tipo de producto ────────────────────────────────────

    it('defaults to RESALE for a tenant that resells (ferretería)', async () => {
      sources.findTenantIndustry.mockResolvedValue('FERRETERIA');
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', baseDto);

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          kind: 'RESALE',
          isPurchasable: true,
          salesChannels: ['NORMAL'],
        }),
      );
    });

    it('defaults to MANUFACTURED for a carpintería — lo que vende, lo fabrica', async () => {
      sources.findTenantIndustry.mockResolvedValue('MUEBLERIA');
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', baseDto);

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          kind: 'MANUFACTURED',
          // No se le compra a un proveedor: sale de una orden de producción.
          isPurchasable: false,
          salesChannels: ['NORMAL'],
        }),
      );
    });

    it('falls back to RESALE when the tenant has no rubro', async () => {
      sources.findTenantIndustry.mockResolvedValue(null);
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', baseDto);

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ kind: 'RESALE' }),
      );
    });

    it('an explicit kind wins over the rubro default', async () => {
      sources.findTenantIndustry.mockResolvedValue('MUEBLERIA');
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', { ...baseDto, kind: 'RAW_MATERIAL' });

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          kind: 'RAW_MATERIAL',
          // La madera se compra pero no se vende en el mostrador.
          isPurchasable: true,
          salesChannels: [],
        }),
      );
      // No hace falta consultar el rubro si el caller ya definió el tipo.
      expect(sources.findTenantIndustry).not.toHaveBeenCalled();
    });

    it('explicit channels win over the kind defaults — el tornillo que además se vende suelto', async () => {
      sources.findTenantIndustry.mockResolvedValue('MUEBLERIA');
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', {
        ...baseDto,
        kind: 'RAW_MATERIAL',
        salesChannels: ['NORMAL'],
      });

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          kind: 'RAW_MATERIAL',
          isPurchasable: true,
          salesChannels: ['NORMAL'],
        }),
      );
    });

    it('creates as ACTIVE when the ficha comes complete', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', baseDto);

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ status: 'ACTIVE' }),
      );
    });

    it('creates as DRAFT when prices are missing, instead of rejecting', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', {
        ...baseDto,
        costPrice: undefined,
        salePrice: undefined,
      });

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ status: 'DRAFT' }),
      );
    });

    it('creates as DRAFT when the category is missing', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', { ...baseDto, categoryId: undefined });

      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ status: 'DRAFT' }),
      );
    });
  });

  // ── missingToActivate ──────────────────────────────────────────────────────

  describe('missingToActivate', () => {
    const complete = {
      costPrice: 100,
      salePrice: 150,
      categoryId: 'cat-1',
    };

    it('returns an empty list for a complete ficha', () => {
      expect(ProductsService.missingToActivate(complete)).toEqual([]);
    });

    it('lists every missing requirement at once, not just the first', () => {
      expect(
        ProductsService.missingToActivate({
          costPrice: null,
          salePrice: null,
          categoryId: null,
        }),
      ).toEqual(['precio de costo', 'precio de venta', 'categoría']);
    });

    it('treats a price of 0 as missing — null is "pendiente", 0 is not a real price here', () => {
      expect(
        ProductsService.missingToActivate({ ...complete, costPrice: 0 }),
      ).toEqual(['precio de costo']);
    });

    it('reads Prisma Decimal values, not just plain numbers', () => {
      expect(
        ProductsService.missingToActivate({
          ...complete,
          costPrice: { toNumber: () => 100 },
          salePrice: { toNumber: () => 150 },
        }),
      ).toEqual([]);
    });
  });

  // ── update ─────────────────────────────────────────────────────────────────

  describe('barcode', () => {
    const dto = {
      name: 'Gaseosa 500 ml',
      isSerialized: false,
      barcode: '7840058000163',
    };

    it('stores a barcode no other product of the company has', async () => {
      productsRepository.create.mockResolvedValue(makeProduct());

      await service.create('tenant-1', dto);

      expect(productsRepository.findByBarcode).toHaveBeenCalledWith(
        'tenant-1',
        '7840058000163',
      );
      expect(productsRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({ barcode: '7840058000163' }),
      );
    });

    it('names the product that already has it', async () => {
      productsRepository.findByBarcode.mockResolvedValue({
        id: 'prod-9',
        name: 'Gaseosa 2 L',
      });

      await expect(service.create('tenant-1', dto)).rejects.toThrow(
        new ConflictException(
          'El código de barras 7840058000163 ya es del producto "Gaseosa 2 L"',
        ),
      );
      expect(productsRepository.create).not.toHaveBeenCalled();
    });

    it('keeps its own barcode when editing the product', async () => {
      productsRepository.findById.mockResolvedValue(makeProduct());
      productsRepository.findByBarcode.mockResolvedValue({
        id: 'prod-1',
        name: 'Heladera Samsung',
      });

      await service.update('tenant-1', 'prod-1', {
        barcode: '7840058000163',
      });

      expect(productsRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
        { barcode: '7840058000163' },
      );
    });

    it('clears the barcode without looking for an owner', async () => {
      productsRepository.findById.mockResolvedValue(makeProduct());

      await service.update('tenant-1', 'prod-1', { barcode: null });

      expect(productsRepository.findByBarcode).not.toHaveBeenCalled();
      expect(productsRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
        { barcode: null },
      );
    });

    it('turns a race on the unique index into a conflict', async () => {
      productsRepository.create.mockRejectedValue({ code: 'P2002' });

      await expect(service.create('tenant-1', dto)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('update', () => {
    it('throws NotFoundException if product not found', async () => {
      productsRepository.findById.mockResolvedValue(null);

      await expect(
        service.update('tenant-1', 'ghost', { name: 'X' }),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(productsRepository.update).not.toHaveBeenCalled();
    });

    it('updates and returns the refreshed product', async () => {
      const updated = makeProduct({ name: 'Heladera LG' });
      productsRepository.findById
        .mockResolvedValueOnce(makeProduct())
        .mockResolvedValueOnce(updated);

      const result = await service.update('tenant-1', 'prod-1', {
        name: 'Heladera LG',
      });

      expect(productsRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
        expect.objectContaining({ name: 'Heladera LG' }),
      );
      expect(result?.name).toBe('Heladera LG');
    });

    it('refuses to activate a ficha that is still missing data', async () => {
      productsRepository.findById.mockResolvedValue(
        makeProduct({ costPrice: null, salePrice: null }),
      );

      await expect(
        service.update('tenant-1', 'prod-1', { status: 'ACTIVE' }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(productsRepository.update).not.toHaveBeenCalled();
    });

    it('names what is missing so the UI can show the checklist', async () => {
      productsRepository.findById.mockResolvedValue(
        makeProduct({ costPrice: null, categoryId: null }),
      );

      await expect(
        service.update('tenant-1', 'prod-1', { status: 'ACTIVE' }),
      ).rejects.toThrow(/precio de costo, categoría/);
    });

    it('allows completing the ficha and activating in the same request', async () => {
      // Validar contra lo ya guardado (sin precio) en vez del resultado del
      // update haría fallar este caso, que es el flujo normal desde la UI.
      const draft = makeProduct({
        status: 'DRAFT',
        costPrice: null,
        salePrice: null,
      });
      productsRepository.findById
        .mockResolvedValueOnce(draft)
        .mockResolvedValueOnce(makeProduct());

      await service.update('tenant-1', 'prod-1', {
        costPrice: 100,
        salePrice: 150,
        status: 'ACTIVE',
      });

      expect(productsRepository.update).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
        expect.objectContaining({ status: 'ACTIVE' }),
      );
    });

    it('does not validate requirements when moving to a non-ACTIVE status', async () => {
      productsRepository.findById
        .mockResolvedValueOnce(makeProduct({ costPrice: null }))
        .mockResolvedValueOnce(makeProduct({ status: 'BLOCKED' }));

      await service.update('tenant-1', 'prod-1', { status: 'BLOCKED' });

      expect(productsRepository.update).toHaveBeenCalled();
    });
  });

  // ── delete ─────────────────────────────────────────────────────────────────

  describe('delete', () => {
    it('throws NotFoundException if product not found', async () => {
      productsRepository.findById.mockResolvedValue(null);

      await expect(service.delete('tenant-1', 'ghost')).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(productsRepository.softDelete).not.toHaveBeenCalled();
    });

    it('soft-deletes the product when found', async () => {
      productsRepository.findById.mockResolvedValue(makeProduct());

      await service.delete('tenant-1', 'prod-1');

      expect(productsRepository.softDelete).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
      );
    });
  });

  // ── addUnits ───────────────────────────────────────────────────────────────

  describe('addUnits', () => {
    it('throws UnprocessableEntityException for non-serialized product', async () => {
      productsRepository.findById.mockResolvedValue(
        makeProduct({ isSerialized: false, unitCode: 77 }),
      );

      await expect(
        service.addUnits('tenant-1', 'prod-1', {
          warehouseId: 'wh-1',
          serialNumbers: ['SN001'],
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(productUnitsRepository.createMany).not.toHaveBeenCalled();
    });

    it('creates units and emits stock.movement.created for serialized product', async () => {
      productsRepository.findById.mockResolvedValue(
        makeProduct({ isSerialized: true, unitCode: 77 }),
      );
      productUnitsRepository.createMany.mockResolvedValue({ count: 2 });

      const result = await service.addUnits('tenant-1', 'prod-1', {
        warehouseId: 'wh-1',
        serialNumbers: ['SN001', 'SN002'],
      });

      expect(productUnitsRepository.createMany).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
        ['SN001', 'SN002'],
        { warehouseId: 'wh-1' },
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'stock.movement.created',
        expect.objectContaining({
          tenantId: 'tenant-1',
          productId: 'prod-1',
          type: 'IN',
          quantity: 2,
        }),
      );
      expect(result.created).toBe(2);
    });
  });

  describe('addStockMovement', () => {
    it('rejects a movement without an active warehouse', async () => {
      productsRepository.findById.mockResolvedValue(makeProduct());
      warehousesRepository.findById.mockResolvedValue({
        id: 'wh-1',
        isActive: false,
      });

      await expect(
        service.addStockMovement('tenant-1', 'prod-1', {
          reason: 'ADJUSTMENT',
          direction: 'IN',
          quantity: 1,
          warehouseId: 'wh-1',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('rejects a transfer to the same warehouse', async () => {
      productsRepository.findById.mockResolvedValue(makeProduct());

      await expect(
        service.addStockMovement('tenant-1', 'prod-1', {
          reason: 'TRANSFER',
          quantity: 1,
          warehouseId: 'wh-1',
          toWarehouseId: 'wh-1',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('sends a transfer between branches to the remission note', async () => {
      productsRepository.findById.mockResolvedValue(makeProduct());
      warehousesRepository.findById
        .mockResolvedValueOnce({ id: 'wh-1', isActive: true, branchId: 'br-1' })
        .mockResolvedValueOnce({
          id: 'wh-2',
          isActive: true,
          branchId: 'br-2',
        });

      await expect(
        service.addStockMovement('tenant-1', 'prod-1', {
          reason: 'TRANSFER',
          quantity: 1,
          warehouseId: 'wh-1',
          toWarehouseId: 'wh-2',
        }),
      ).rejects.toThrow('necesita una nota de remisión');
      expect(stockMovementsRepository.create).not.toHaveBeenCalled();
    });

    it('rejects a non-serialized OUT that exceeds origin stock', async () => {
      productsRepository.findById.mockResolvedValue(makeProduct());
      stockMovementsRepository.sumByProductsAndWarehouse.mockResolvedValue(
        new Map([['prod-1::wh-1', 1]]),
      );

      await expect(
        service.addStockMovement('tenant-1', 'prod-1', {
          reason: 'ADJUSTMENT',
          direction: 'OUT',
          quantity: 2,
          warehouseId: 'wh-1',
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(stockMovementsRepository.create).not.toHaveBeenCalled();
    });

    it('moves only the selected serialized units and records paired history', async () => {
      productsRepository.findById.mockResolvedValue(
        makeProduct({ isSerialized: true, unitCode: 77 }),
      );
      warehousesRepository.findById
        .mockResolvedValueOnce({ id: 'wh-1', isActive: true })
        .mockResolvedValueOnce({ id: 'wh-2', isActive: true });
      productUnitsRepository.moveInStockUnits.mockResolvedValue(2);

      await service.addStockMovement('tenant-1', 'prod-1', {
        reason: 'TRANSFER',
        quantity: 2,
        warehouseId: 'wh-1',
        toWarehouseId: 'wh-2',
        serialNumbers: ['SN-1', 'SN-2'],
      } as any);

      expect(productUnitsRepository.moveInStockUnits).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
        ['SN-1', 'SN-2'],
        'wh-1',
        'wh-2',
        expect.anything(),
      );
      expect(stockMovementsRepository.create).toHaveBeenCalledTimes(2);
    });

    it('marks a serialized negative adjustment as ADJUSTED_OUT', async () => {
      productsRepository.findById.mockResolvedValue(
        makeProduct({ isSerialized: true, unitCode: 77 }),
      );
      productUnitsRepository.markAdjustedOut.mockResolvedValue(1);

      await service.addStockMovement('tenant-1', 'prod-1', {
        reason: 'ADJUSTMENT',
        direction: 'OUT',
        quantity: 1,
        warehouseId: 'wh-1',
        serialNumbers: ['SN-1'],
      } as any);

      expect(productUnitsRepository.markAdjustedOut).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
        ['SN-1'],
        'wh-1',
        expect.anything(),
      );
    });
  });

  // ── pageMovements ──────────────────────────────────────────────────────────

  describe('pageMovements', () => {
    let findMovementsPage: jest.Mock;

    beforeEach(() => {
      findMovementsPage = jest
        .fn()
        .mockResolvedValue({ items: [{ id: 'mov-1' }], total: 260 });
      (productsRepository as Record<string, unknown>).findMovementsPage =
        findMovementsPage;
    });

    // Antes la pantalla veía solo los últimos 100 movimientos.
    it('reaches any page of the history, newest first', async () => {
      const result = await service.pageMovements(
        'tenant-1',
        { page: 3, limit: 100 },
        { kind: 'all' },
      );

      expect(findMovementsPage).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          skip: 200,
          take: 100,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        { kind: 'all' },
      );
      expect(result).toMatchObject({ total: 260, page: 3, totalPages: 3 });
    });

    it('passes the filters and the search on to the query', async () => {
      await service.pageMovements(
        'tenant-1',
        {
          reason: 'PURCHASE',
          warehouseId: 'wh-1',
          q: 'heladera samsung',
          sortBy: 'quantity',
          sortDir: 'desc',
        },
        { kind: 'all' },
      );

      expect(findMovementsPage).toHaveBeenCalledWith(
        'tenant-1',
        expect.objectContaining({
          reason: 'PURCHASE',
          warehouseId: 'wh-1',
          words: ['heladera', 'samsung'],
          orderBy: [{ quantity: 'desc' }, { id: 'desc' }],
        }),
        { kind: 'all' },
      );
    });

    it('passes the branches the user sees on to the query', async () => {
      const scope = { kind: 'branch' as const, branchIds: ['br-1'] };
      await service.pageMovements('tenant-1', {}, scope);
      expect(findMovementsPage).toHaveBeenCalledWith(
        'tenant-1',
        expect.anything(),
        scope,
      );
    });
  });

  // ── addProductSupplier ─────────────────────────────────────────────────────

  describe('addProductSupplier', () => {
    beforeEach(() => {
      productsRepository.findById.mockResolvedValue(makeProduct());
      productSuppliersRepository.findOne.mockResolvedValue(null);
      productSuppliersRepository.create.mockResolvedValue({ id: 'ps-1' });
    });

    it('links a supplier that Compras reports as active', async () => {
      await service.addProductSupplier('tenant-1', 'prod-1', {
        supplierId: 'sup-1',
      });

      expect(suppliers.findActive).toHaveBeenCalledWith('tenant-1', 'sup-1');
      expect(productSuppliersRepository.create).toHaveBeenCalledWith(
        'tenant-1',
        'prod-1',
        'sup-1',
        { costPrice: undefined, isPreferred: false },
      );
    });

    it('rejects a supplier Compras does not report (missing, inactive or Compras off)', async () => {
      suppliers.findActive.mockResolvedValue(null);

      await expect(
        service.addProductSupplier('tenant-1', 'prod-1', {
          supplierId: 'sup-x',
        }),
      ).rejects.toThrow(new BadRequestException('Proveedor no encontrado'));
      expect(productSuppliersRepository.create).not.toHaveBeenCalled();
    });
  });
});
