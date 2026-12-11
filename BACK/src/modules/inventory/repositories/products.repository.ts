import { scopeWhere, type RowScope } from '../../../common/access/row-scope';
import {
  qty,
  type Quantity,
  type QuantityValue,
} from '../../../common/units/quantity';
import { Injectable } from '@nestjs/common';
import {
  MovementReason,
  OrderChannel,
  Prisma,
  ProductKind,
  ProductStatus,
  StockMovementType,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  accentVariants,
  normalizeSearch,
} from '../../../common/pagination/pagination';
import { PrismaService } from '../../../prisma/prisma.service';
import { PrismaClientOrTx } from '../../../prisma/types';

export interface ProductFilters {
  categoryId?: string;
  brandId?: string;
  isSerialized?: boolean;
  status?: ProductStatus;
  kind?: ProductKind;
  isPurchasable?: boolean;
  salesChannel?: OrderChannel;
  search?: string;
}

// La sucursal de un movimiento es la de su depósito.
const movementScope = (scope: RowScope) =>
  scopeWhere<Prisma.StockMovementWhereInput>(scope, {
    branch: 'warehouse.branchId',
  });

@Injectable()
export class ProductsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll(tenantId: string, filters: ProductFilters = {}) {
    const where: Prisma.ProductWhereInput = {
      tenantId,
      deletedAt: null,
      ...(filters.categoryId && { categoryId: filters.categoryId }),
      ...(filters.brandId && { brandId: filters.brandId }),
      ...(filters.isSerialized !== undefined && {
        isSerialized: filters.isSerialized,
      }),
      ...(filters.status && { status: filters.status }),
      ...(filters.kind && { kind: filters.kind }),
      ...(filters.isPurchasable !== undefined && {
        isPurchasable: filters.isPurchasable,
      }),
      ...(filters.salesChannel && {
        salesChannels: { has: filters.salesChannel },
      }),
      ...(filters.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { model: { contains: filters.search, mode: 'insensitive' } },
          { barcode: filters.search.trim() },
        ],
      }),
    };
    return this.prisma.product.findMany({
      where,
      include: { brand: true, category: true },
      orderBy: { name: 'asc' },
    });
  }

  findById(tenantId: string, id: string) {
    return this.prisma.product.findFirst({
      where: { tenantId, id, deletedAt: null },
      include: { brand: true, category: true },
    });
  }

  // Fetches multiple products in a single query — use this in loops to avoid N+1.
  findManyByIds(tenantId: string, ids: string[]) {
    return this.prisma.product.findMany({
      where: { tenantId, id: { in: ids }, deletedAt: null },
    });
  }

  /** Unidades que la empresa ya usa, en sus productos o en sus presentaciones. */
  async findUnitCodesInUse(tenantId: string): Promise<number[]> {
    const [products, presentations] = await Promise.all([
      this.prisma.product.findMany({
        where: { tenantId, deletedAt: null },
        distinct: ['unitCode'],
        select: { unitCode: true },
      }),
      this.prisma.productPresentation.findMany({
        where: { tenantId },
        distinct: ['unitCode'],
        select: { unitCode: true },
      }),
    ]);
    return [
      ...new Set([...products, ...presentations].map((row) => row.unitCode)),
    ].sort((a, b) => a - b);
  }

  findPresentationsByIds(tenantId: string, ids: string[]) {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.productPresentation.findMany({
      where: { tenantId, id: { in: ids } },
    });
  }

  findForTransfer(
    tenantId: string,
    ids: string[],
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.product.findMany({
      where: { tenantId, id: { in: ids }, deletedAt: null },
      select: { id: true, name: true, isSerialized: true },
    });
  }

  create(
    tenantId: string,
    data: Omit<Prisma.ProductUncheckedCreateInput, 'tenantId'>,
  ) {
    return this.prisma.product.create({ data: { ...data, tenantId } });
  }

  update(tenantId: string, id: string, data: Prisma.ProductUpdateInput) {
    return this.prisma.product.updateMany({
      where: { tenantId, id, deletedAt: null },
      data,
    });
  }

  // Libera el código de barras para que otro producto lo pueda usar.
  softDelete(tenantId: string, id: string) {
    return this.prisma.product.updateMany({
      where: { tenantId, id },
      data: {
        deletedAt: new Date(),
        status: ProductStatus.INACTIVE,
        barcode: null,
      },
    });
  }

  findByBarcode(tenantId: string, barcode: string) {
    return this.prisma.product.findFirst({
      where: { tenantId, barcode },
      select: { id: true, name: true },
    });
  }

  async findAllWithStock(tenantId: string, filters: ProductFilters = {}) {
    const products = await this.findAll(tenantId, filters);
    if (products.length === 0) return [];

    const nonSerialized = products
      .filter((p) => !p.isSerialized)
      .map((p) => p.id);
    const serialized = products.filter((p) => p.isSerialized).map((p) => p.id);

    const [movSums, unitCounts] = await Promise.all([
      nonSerialized.length > 0
        ? this.prisma.stockMovement.groupBy({
            by: ['productId'],
            where: { tenantId, productId: { in: nonSerialized } },
            _sum: { quantity: true },
          })
        : [],
      serialized.length > 0
        ? this.prisma.productUnit.groupBy({
            by: ['productId'],
            where: {
              tenantId,
              productId: { in: serialized },
              status: 'IN_STOCK',
            },
            _count: { id: true },
          })
        : [],
    ]);

    const stockMap = new Map<string, Quantity>();
    (
      movSums as {
        productId: string;
        _sum: { quantity: Prisma.Decimal | null };
      }[]
    ).forEach((s) => stockMap.set(s.productId, qty(s._sum.quantity)));
    (unitCounts as { productId: string; _count: { id: number } }[]).forEach(
      (s) => stockMap.set(s.productId, qty(s._count.id)),
    );

    return products.map((p) => ({ ...p, stock: qty(stockMap.get(p.id)) }));
  }

  // Stock for non-serialized products: sum of movements
  async getStock(tenantId: string, productId: string): Promise<Quantity> {
    const result = await this.prisma.stockMovement.aggregate({
      where: { tenantId, productId },
      _sum: { quantity: true },
    });
    return qty(result._sum.quantity);
  }

  // Stock for serialized products: count of IN_STOCK units
  getSerializedStock(tenantId: string, productId: string) {
    return this.prisma.productUnit.count({
      where: { tenantId, productId, status: 'IN_STOCK' },
    });
  }

  createStockMovement(
    tenantId: string,
    productId: string,
    data: {
      type: StockMovementType;
      reason?: MovementReason;
      quantity: QuantityValue;
      warehouseId?: string;
      referenceId?: string;
      notes?: string;
    },
  ) {
    return this.prisma.stockMovement.create({
      data: { tenantId, productId, ...data },
    });
  }

  findMovements(
    tenantId: string,
    filters: {
      productId?: string;
      warehouseId?: string;
      reason?: MovementReason;
      take?: number;
      skip?: number;
    } = {},
    scope: RowScope,
  ) {
    return this.prisma.stockMovement.findMany({
      where: {
        tenantId,
        ...movementScope(scope),
        ...(filters.productId && { productId: filters.productId }),
        ...(filters.warehouseId && { warehouseId: filters.warehouseId }),
        ...(filters.reason && { reason: filters.reason }),
      },
      include: {
        product: { select: { id: true, name: true, model: true } },
        warehouse: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: filters.take ?? 50,
      skip: filters.skip ?? 0,
    });
  }

  // Una página del historial, con el total de los que cumplen el filtro.
  async findMovementsPage(
    tenantId: string,
    query: {
      productId?: string;
      warehouseId?: string;
      reason?: MovementReason;
      words: string[];
      orderBy: Prisma.StockMovementOrderByWithRelationInput[];
      skip: number;
      take: number;
    },
    scope: RowScope,
  ) {
    const where: Prisma.StockMovementWhereInput = {
      tenantId,
      ...movementScope(scope),
      ...(query.productId && { productId: query.productId }),
      ...(query.warehouseId && { warehouseId: query.warehouseId }),
      ...(query.reason && { reason: query.reason }),
      AND: query.words.map((word) => ({
        product: {
          OR: [
            // Sin distinguir acentos, contra el texto que mantiene la base.
            { searchText: { contains: normalizeSearch(word) } },
            // Base creada sin migraciones: no tiene ese texto.
            {
              searchText: null,
              OR: accentVariants(word).flatMap((variant) => [
                { name: { contains: variant, mode: 'insensitive' as const } },
                { model: { contains: variant, mode: 'insensitive' as const } },
              ]),
            },
          ],
        },
      })),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({
        where,
        include: {
          product: { select: { id: true, name: true, model: true } },
          warehouse: { select: { id: true, name: true } },
        },
        orderBy: query.orderBy,
        skip: query.skip,
        take: query.take,
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return { items, total };
  }

  createTransferMovements(
    tenantId: string,
    productId: string,
    data: {
      quantity: QuantityValue;
      fromWarehouseId?: string;
      toWarehouseId: string;
      notes?: string;
    },
  ) {
    const referenceId = randomUUID();
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.stockMovement.create({
        data: {
          tenantId,
          productId,
          type: 'OUT',
          reason: 'TRANSFER',
          quantity: qty(data.quantity).neg(),
          warehouseId: data.fromWarehouseId,
          referenceId,
          notes: data.notes,
        },
      });
      const inMovement = await tx.stockMovement.create({
        data: {
          tenantId,
          productId,
          type: 'IN',
          reason: 'TRANSFER',
          quantity: qty(data.quantity),
          warehouseId: data.toWarehouseId,
          referenceId,
          notes: data.notes,
        },
      });
      return [out, inMovement];
    });
  }

  async getStockByWarehouse(
    tenantId: string,
    productId: string,
    warehouseId: string,
  ): Promise<Quantity> {
    const result = await this.prisma.stockMovement.aggregate({
      where: { tenantId, productId, warehouseId },
      _sum: { quantity: true },
    });
    return qty(result._sum.quantity);
  }
}
