import {
  assertQuantityForUnit,
  qty,
  remainingQty,
} from '../../../common/units/quantity';
import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EventBus } from '../../../common/events/event-bus';
import { scopeAllows, type RowScope } from '../../../common/access/row-scope';
import { ProductStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { OutboxService } from '../../../outbox/outbox.service';
import { PurchaseOrdersRepository } from '../repositories/purchase-orders.repository';
import { PurchaseReceiptsRepository } from '../repositories/purchase-receipts.repository';
import { ProcurementSourcesRepository } from '../repositories/procurement-sources.repository';
import { CreatePurchaseReceiptDto } from '../dto/create-purchase-receipt.dto';
import type { AuditLogEvent } from '../../../audit/audit-log.event';

@Injectable()
export class PurchaseReceiptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purchaseOrdersRepository: PurchaseOrdersRepository,
    private readonly purchaseReceiptsRepository: PurchaseReceiptsRepository,
    private readonly sources: ProcurementSourcesRepository,
    private readonly eventEmitter: EventBus,
    private readonly outbox: OutboxService,
  ) {}

  findByOrder(tenantId: string, orderId: string) {
    return this.purchaseReceiptsRepository.findByOrder(tenantId, orderId);
  }

  async findOne(tenantId: string, id: string) {
    const receipt = await this.purchaseReceiptsRepository.findById(
      tenantId,
      id,
    );
    if (!receipt) throw new NotFoundException('Purchase receipt not found');
    return receipt;
  }

  /** Lo que no ve, tampoco lo toca: fuera de su alcance no existe. */
  async findOneInScope(tenantId: string, id: string, scope: RowScope) {
    const receipt = await this.findOne(tenantId, id);
    if (!scopeAllows(scope, { branchId: receipt.purchaseOrder.branchId })) {
      throw new NotFoundException('Purchase receipt not found');
    }
    return receipt;
  }

  async create(
    tenantId: string,
    orderId: string,
    dto: CreatePurchaseReceiptDto,
    userId?: string,
  ) {
    const order = await this.purchaseOrdersRepository.findById(
      tenantId,
      orderId,
    );
    if (!order) throw new NotFoundException('Purchase order not found');
    if (!['CONFIRMED', 'PARTIALLY_RECEIVED'].includes(order.status)) {
      throw new UnprocessableEntityException(
        'Order must be CONFIRMED to receive items',
      );
    }

    // El ingreso al stock ocurre después, en Inventario: si el depósito no
    // sirve, fallaría sin aviso con la recepción y la deuda ya guardadas.
    const warehouse = await this.sources.findWarehouse(
      tenantId,
      dto.warehouseId,
    );
    if (!warehouse?.isActive) {
      throw new UnprocessableEntityException(
        'El depósito de ingreso no existe o está inactivo',
      );
    }

    const seen = new Set<string>();
    const itemsById = new Map(order.items.map((i) => [i.id, i]));

    // La orden admite productos en borrador, pero la mercadería no entra al
    // stock de una ficha incompleta (sin categoría o sin precio de venta).
    const drafts = [
      ...new Set(
        dto.items
          .map((line) => itemsById.get(line.purchaseOrderItemId)?.product)
          .filter((product) => product?.status === ProductStatus.DRAFT)
          .map((product) => product!.name),
      ),
    ];
    if (drafts.length) {
      throw new UnprocessableEntityException(
        `Completá la ficha de ${drafts.join(', ')} antes de recibir la mercadería: le falta categoría o precio de venta`,
      );
    }
    for (const line of dto.items) {
      if (seen.has(line.purchaseOrderItemId)) {
        throw new UnprocessableEntityException(
          'No se puede recibir la misma línea de la orden dos veces en una sola recepción',
        );
      }
      seen.add(line.purchaseOrderItemId);

      const item = itemsById.get(line.purchaseOrderItemId);
      if (!item) {
        throw new NotFoundException(
          `Item ${line.purchaseOrderItemId} not found in this order`,
        );
      }
      assertQuantityForUnit(line.quantity, item.product);
      const remaining = remainingQty(item.quantity, item.receivedQty);
      if (qty(line.quantity).gt(remaining)) {
        throw new UnprocessableEntityException(
          `La cantidad para ${item.product.name} (${qty(line.quantity).toString()}) supera el saldo pendiente (${remaining.toString()})`,
        );
      }
      if (item.product.isSerialized) {
        const serials = line.serialNumbers ?? [];
        if (serials.length !== line.quantity) {
          throw new UnprocessableEntityException(
            `Se requieren ${line.quantity} números de serie para ${item.product.name}`,
          );
        }
      }
    }

    const { receipt, eventId } = await this.prisma.$transaction(async (tx) => {
      const receiptNumber =
        await this.purchaseReceiptsRepository.nextReceiptNumber(tenantId, tx);
      const created = await this.purchaseReceiptsRepository.create(
        tenantId,
        {
          purchaseOrderId: orderId,
          receiptNumber,
          warehouseId: dto.warehouseId,
          notes: dto.notes,
          createdById: userId,
          items: {
            create: dto.items.map((line) => {
              const item = itemsById.get(line.purchaseOrderItemId)!;
              return {
                tenantId,
                purchaseOrderItemId: line.purchaseOrderItemId,
                productId: item.productId,
                quantity: line.quantity,
                unitCost: item.unitCost,
                batchNumber: line.batchNumber,
                expiresAt: line.expiresAt
                  ? new Date(line.expiresAt)
                  : undefined,
                serialNumbers: line.serialNumbers ?? [],
              };
            }),
          },
        },
        tx,
      );

      for (const line of dto.items) {
        const item = itemsById.get(line.purchaseOrderItemId)!;
        await this.purchaseOrdersRepository.updateItemReceivedQty(
          item.id,
          qty(item.receivedQty).plus(line.quantity),
          tx,
        );
      }

      const updatedItems = await this.purchaseOrdersRepository.findItems(
        orderId,
        tx,
      );
      const allReceived = updatedItems.every((i) =>
        qty(i.receivedQty).gte(i.quantity),
      );
      const nextStatus = allReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
      await this.purchaseOrdersRepository.updateStatus(
        tenantId,
        orderId,
        nextStatus,
        tx,
      );
      // Una segunda recepción parcial no cambia el estado: no suma al historial.
      if (nextStatus !== order.status) {
        await this.purchaseOrdersRepository.recordStatusChange(
          {
            tenantId,
            purchaseOrderId: orderId,
            fromStatus: order.status,
            toStatus: nextStatus,
            changedById: userId,
          },
          tx,
        );
      }

      // El ingreso al stock y la cuenta por pagar se reintentan si fallan, y
      // si se agotan los reintentos quedan en "Procesos con errores".
      const eventId = await this.outbox.enqueue(
        tx,
        tenantId,
        'purchase.receipt.created',
        {
          tenantId,
          purchaseOrderId: orderId,
          purchaseReceiptId: created.id,
          warehouseId: dto.warehouseId,
        },
      );
      return { receipt: created, eventId };
    });

    await this.outbox.dispatch(eventId);
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId,
      module: 'procurement',
      action: 'purchase.receipt.created',
      resourceId: receipt.id,
    } satisfies AuditLogEvent);

    return this.findOne(tenantId, receipt.id);
  }
}
