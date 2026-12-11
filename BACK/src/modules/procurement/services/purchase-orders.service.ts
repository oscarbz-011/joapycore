import { assertQuantityForUnit } from '../../../common/units/quantity';
import { money, sumMoney } from '../../../common/money/money';
import {
  ForbiddenException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EventBus } from '../../../common/events/event-bus';
import { scopeAllows, type RowScope } from '../../../common/access/row-scope';
import { ProductStatus, PurchaseOrderStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PrismaClientOrTx } from '../../../prisma/types';
import {
  PurchaseOrdersRepository,
  orderSequence,
} from '../repositories/purchase-orders.repository';
import { ProcurementSourcesRepository } from '../repositories/procurement-sources.repository';
import { CreatePurchaseOrderDto } from '../dto/create-purchase-order.dto';
import type { AuditLogEvent } from '../../../audit/audit-log.event';
import { startOfBusinessDay } from '../../../common/utils/business-date.util';
import { advanceBalance, requiredAdvance } from '../advance.util';

const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  DRAFT: 'borrador',
  ACTIVE: 'activo',
  INACTIVE: 'descontinuado',
  BLOCKED: 'bloqueado',
};

const MAX_NUMBER_ATTEMPTS = 3;

const STATUS_LABEL: Record<PurchaseOrderStatus, string> = {
  PENDING: 'en borrador',
  SENT: 'enviada',
  CONFIRMED: 'confirmada',
  PARTIALLY_RECEIVED: 'con recepción parcial',
  RECEIVED: 'recibida',
  CANCELLED: 'cancelada',
};

// Las fechas de la orden son días de calendario guardados a medianoche UTC.
const startOfUtcDay = (date: Date) =>
  new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );

// Estados en los que la orden todavía espera mercadería.
const AWAITING_DELIVERY: PurchaseOrderStatus[] = [
  'PENDING',
  'SENT',
  'CONFIRMED',
  'PARTIALLY_RECEIVED',
];

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purchaseOrdersRepository: PurchaseOrdersRepository,
    private readonly eventEmitter: EventBus,
    private readonly sources: ProcurementSourcesRepository,
  ) {}

  findAll(tenantId: string, scope: RowScope) {
    return this.purchaseOrdersRepository.findAll(tenantId, scope);
  }

  async findOne(tenantId: string, id: string) {
    const order = await this.purchaseOrdersRepository.findById(tenantId, id);
    if (!order) throw new NotFoundException('Purchase order not found');
    return { ...order, advance: await this.advanceOf(tenantId, order) };
  }

  /** Lo que no ve, tampoco lo toca: fuera de su alcance no existe. */
  async findOneInScope(tenantId: string, id: string, scope: RowScope) {
    const order = await this.findOne(tenantId, id);
    if (!scopeAllows(scope, { branchId: order.branchId })) {
      throw new NotFoundException('Purchase order not found');
    }
    return order;
  }

  // Quien ve una sola sucursal compra para ella sin elegirla.
  private async orderBranch(
    tenantId: string,
    scope: RowScope,
    branchId?: string,
  ) {
    const chosen =
      branchId ??
      (scope.kind === 'branch' && scope.branchIds.length === 1
        ? scope.branchIds[0]
        : undefined);
    if (scope.kind === 'branch') {
      if (!chosen) {
        throw new UnprocessableEntityException('Elegí la sucursal de la orden');
      }
      if (!scope.branchIds.includes(chosen)) {
        throw new ForbiddenException(
          'No podés comprar para una sucursal que no ves',
        );
      }
    }
    if (chosen && !(await this.sources.branchExists(tenantId, chosen))) {
      throw new UnprocessableEntityException('La sucursal no existe');
    }
    return chosen ?? null;
  }

  // Saldo del anticipo de la orden: pedido, pagado, aplicado y pendiente.
  private async advanceOf(
    tenantId: string,
    order: {
      id: string;
      advanceAmount: unknown;
      advancePayments: { kind: string; amount: unknown }[];
    },
  ) {
    return advanceBalance({
      required: order.advanceAmount,
      payments: order.advancePayments,
      applied: await this.purchaseOrdersRepository.advanceApplied(
        tenantId,
        order.id,
      ),
    });
  }

  async create(
    tenantId: string,
    userId: string,
    dto: CreatePurchaseOrderDto,
    scope: RowScope,
  ) {
    const branchId = await this.orderBranch(tenantId, scope, dto.branchId);

    // Una ficha en DRAFT (incompleta), INACTIVE (descontinuada) o BLOCKED
    // (restringida) no se compra. La ficha se puede crear a medias para no
    // frenar la carga de catálogo, pero para operar tiene que estar completa
    // — ver ProductsService.missingToActivate.
    const productIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.sources.findProductStatuses(
      tenantId,
      productIds,
    );
    const productsById = new Map(products.map((p) => [p.id, p]));
    for (const item of dto.items) {
      const product = productsById.get(item.productId);
      if (product) assertQuantityForUnit(item.quantity, product);
    }

    // Un producto fabricado internamente (MANUFACTURED, ej. el mueble de una
    // carpintería) no se le compra a un proveedor: su stock entra por una
    // orden de producción. El flag es editable por producto para los casos
    // mixtos — ver ProductKind / KIND_DEFAULT_FLAGS.
    const notForPurchase = products.filter((p) => !p.isPurchasable);
    if (notForPurchase.length) {
      const detail = notForPurchase.map((p) => p.name).join(', ');
      throw new UnprocessableEntityException(
        `Este producto no se compra a proveedores, se fabrica: ${detail}`,
      );
    }

    // Un borrador sí se puede pedir: al decidir una compra desde la
    // comparación de catálogos el producto nace incompleto. Lo que no se
    // puede es recibirlo así (ver PurchaseReceiptsService.create).
    const notPurchasable = products.filter(
      (p) =>
        p.status !== ProductStatus.ACTIVE && p.status !== ProductStatus.DRAFT,
    );
    if (notPurchasable.length) {
      const detail = notPurchasable
        .map((p) => `${p.name} (${PRODUCT_STATUS_LABEL[p.status]})`)
        .join(', ');
      throw new UnprocessableEntityException(
        `No se puede comprar un producto descontinuado o bloqueado: ${detail}`,
      );
    }

    // Las líneas que salen del catálogo tienen que ser de este proveedor y
    // estar vinculadas al producto que se pide: el código y la descripción del
    // proveedor que van a la orden salen de ahí, no de lo que mande el cliente.
    const catalogIds = [
      ...new Set(dto.items.flatMap((i) => i.catalogItemId ?? [])),
    ];
    const catalogItems = catalogIds.length
      ? await this.purchaseOrdersRepository.findCatalogItems(
          tenantId,
          dto.supplierId,
          catalogIds,
        )
      : [];
    const catalogById = new Map(catalogItems.map((item) => [item.id, item]));
    for (const item of dto.items) {
      if (!item.catalogItemId) continue;
      const catalogItem = catalogById.get(item.catalogItemId);
      if (!catalogItem) {
        throw new UnprocessableEntityException(
          'Un ítem de la orden no pertenece al catálogo de este proveedor',
        );
      }
      if (catalogItem.productId !== item.productId) {
        throw new UnprocessableEntityException(
          `El ítem ${catalogItem.supplierSku} del catálogo no está vinculado a ese producto`,
        );
      }
    }

    // Anticipo: el monto que venga en la orden o, si no, el porcentaje que
    // pide habitualmente el proveedor. Nunca más que el total.
    const supplier = await this.purchaseOrdersRepository.findSupplierTerms(
      tenantId,
      dto.supplierId,
    );
    const orderTotal = sumMoney(
      dto.items.map((item) => money(item.unitCost).mul(item.quantity)),
    );
    const advanceAmount = requiredAdvance(orderTotal, {
      amount: dto.advanceAmount,
      percent: supplier?.advancePercent ?? null,
    });
    if (money(advanceAmount).gt(orderTotal)) {
      throw new UnprocessableEntityException(
        'El anticipo no puede superar el total de la orden',
      );
    }

    const orderDate = startOfBusinessDay();
    if (dto.expectedDate && new Date(dto.expectedDate) < orderDate) {
      throw new UnprocessableEntityException(
        'La fecha de entrega no puede ser anterior a la fecha de la orden',
      );
    }

    const createOrder = () =>
      this.prisma.$transaction(async (tx) => {
        const order = await this.purchaseOrdersRepository.create(
          tenantId,
          {
            orderNumber: await this.nextOrderNumber(tenantId, tx),
            supplierId: dto.supplierId,
            purchaseType: dto.purchaseType,
            status: 'PENDING',
            // La fecha de la orden es el día en que se crea: no se elige.
            orderDate,
            expectedDate: dto.expectedDate
              ? new Date(dto.expectedDate)
              : undefined,
            exchangeRate: dto.exchangeRate,
            customsDuty: dto.customsDuty,
            customsRef: dto.customsRef,
            notes: dto.notes,
            branchId,
            advanceAmount,
            paymentTermDays: supplier?.paymentTermDays ?? 0,
          },
          tx,
        );

        for (const item of dto.items) {
          const catalogItem = item.catalogItemId
            ? catalogById.get(item.catalogItemId)
            : undefined;
          await this.purchaseOrdersRepository.createItem(
            {
              tenantId,
              purchaseOrderId: order.id,
              productId: item.productId,
              quantity: item.quantity,
              unitCost: item.unitCost,
              catalogItemId: catalogItem?.id ?? null,
              supplierSku: catalogItem?.supplierSku ?? null,
              supplierDescription: catalogItem?.description ?? null,
            },
            tx,
          );
        }

        await this.purchaseOrdersRepository.recordStatusChange(
          {
            tenantId,
            purchaseOrderId: order.id,
            fromStatus: null,
            toStatus: 'PENDING',
            changedById: userId,
          },
          tx,
        );

        this.eventEmitter.emit('audit.log', {
          tenantId,
          userId,
          module: 'procurement',
          action: 'purchase.order.created',
          resourceId: order.id,
        } satisfies AuditLogEvent);
        return order;
      });

    // Dos altas simultáneas pueden leer el mismo último número: el índice
    // único (empresa, número) rechaza la segunda, que reintenta con el
    // siguiente.
    for (let attempt = 1; ; attempt++) {
      try {
        return await createOrder();
      } catch (error) {
        const duplicated = (error as { code?: string }).code === 'P2002';
        if (!duplicated || attempt >= MAX_NUMBER_ATTEMPTS) throw error;
      }
    }
  }

  private async nextOrderNumber(tenantId: string, tx: PrismaClientOrTx) {
    const last = await this.purchaseOrdersRepository.findLastOrderNumber(
      tenantId,
      tx,
    );
    const year = String(new Date().getFullYear()).slice(-2);
    const next = orderSequence(last?.orderNumber ?? null) + 1;
    return `OC-${year}-${String(next).padStart(6, '0')}`;
  }

  async send(tenantId: string, id: string, userId?: string) {
    const order = await this.changeStatus(tenantId, id, {
      from: ['PENDING'],
      to: 'SENT',
      userId,
      action: 'purchase.order.sent',
      refusal: 'Solo se puede enviar una orden en borrador',
    });
    // El PDF es lo que se le manda al proveedor: se deja pedido al enviar,
    // sin esperarlo (si falla, se puede volver a pedir desde la orden).
    this.eventEmitter.emit('purchase.order.pdf.requested', {
      tenantId,
      purchaseOrderId: id,
      requestedById: userId,
    });
    return order;
  }

  // También desde borrador: el proveedor puede confirmar por teléfono sin que
  // la orden se haya enviado desde el sistema.
  //
  // `expectedDate` es la entrega que el proveedor confirma en ese momento:
  // un dato de control interno, que no figura en el PDF de la orden.
  async confirm(
    tenantId: string,
    id: string,
    userId?: string,
    expectedDate?: string,
  ) {
    const confirmedDate = expectedDate ? new Date(expectedDate) : undefined;
    if (confirmedDate) {
      const current = await this.findOne(tenantId, id);
      if (confirmedDate < startOfUtcDay(current.orderDate)) {
        throw new UnprocessableEntityException(
          'La fecha de entrega no puede ser anterior a la fecha de la orden',
        );
      }
    }
    const order = await this.changeStatus(tenantId, id, {
      from: ['PENDING', 'SENT'],
      to: 'CONFIRMED',
      userId,
      action: 'purchase.order.confirmed',
      refusal: 'Solo se puede confirmar una orden en borrador o enviada',
      extra: confirmedDate ? { expectedDate: confirmedDate } : undefined,
    });
    this.eventEmitter.emit('purchase.order.confirmed', {
      tenantId,
      purchaseOrderId: id,
    });
    return order;
  }

  // El proveedor puede reprogramar una entrega ya confirmada. Es un dato de
  // control interno: no cambia el estado ni figura en el PDF de la orden.
  async setExpectedDate(
    tenantId: string,
    id: string,
    expectedDate: string | null,
    userId?: string,
  ) {
    const order = await this.findOne(tenantId, id);
    if (!AWAITING_DELIVERY.includes(order.status)) {
      throw new UnprocessableEntityException(
        `No se puede cambiar la entrega estimada: esta orden está ${STATUS_LABEL[order.status]}`,
      );
    }
    const date = expectedDate ? new Date(expectedDate) : null;
    if (date && date < startOfUtcDay(order.orderDate)) {
      throw new UnprocessableEntityException(
        'La fecha de entrega no puede ser anterior a la fecha de la orden',
      );
    }
    const { count } = await this.purchaseOrdersRepository.setExpectedDate(
      tenantId,
      id,
      date,
      AWAITING_DELIVERY,
    );
    if (count === 0) {
      throw new ConflictException(
        'La orden cambió de estado mientras tanto. Volvé a cargarla.',
      );
    }
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId,
      module: 'procurement',
      action: 'purchase.order.expected_date.changed',
      resourceId: id,
      before: { expectedDate: order.expectedDate },
      after: { expectedDate: date },
    } satisfies AuditLogEvent);
    return this.findOne(tenantId, id);
  }

  // Con mercadería recibida ya hay stock y una cuenta por pagar que dependen
  // de la orden: a partir de ahí no se cancela.
  async cancel(tenantId: string, id: string, reason: string, userId?: string) {
    // Con plata adelantada al proveedor, primero se registra su devolución:
    // cancelar la orden no puede dejar ese saldo sin dueño.
    const { advance } = await this.findOne(tenantId, id);
    if (advance.available > 0.01) {
      throw new UnprocessableEntityException(
        `Esta orden tiene un anticipo pagado de Gs. ${Math.round(advance.available).toLocaleString('es-PY')}. Registrá su devolución antes de cancelarla.`,
      );
    }
    return this.changeStatus(tenantId, id, {
      from: ['PENDING', 'SENT', 'CONFIRMED'],
      to: 'CANCELLED',
      userId,
      reason: reason.trim(),
      action: 'purchase.order.cancelled',
      refusal: 'No se puede cancelar una orden con mercadería recibida',
    });
  }

  private async changeStatus(
    tenantId: string,
    id: string,
    change: {
      from: PurchaseOrderStatus[];
      to: PurchaseOrderStatus;
      userId?: string;
      reason?: string;
      action: string;
      refusal: string;
      extra?: { expectedDate?: Date };
    },
  ) {
    const order = await this.findOne(tenantId, id);
    if (!change.from.includes(order.status)) {
      throw new UnprocessableEntityException(
        `${change.refusal}: esta orden está ${STATUS_LABEL[order.status]}`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const { count } = await this.purchaseOrdersRepository.transition(
        tenantId,
        id,
        change.from,
        change.to,
        tx,
        ...(change.extra ? [change.extra] : []),
      );
      if (count === 0) {
        throw new ConflictException(
          'La orden cambió de estado mientras tanto. Volvé a cargarla.',
        );
      }
      await this.purchaseOrdersRepository.recordStatusChange(
        {
          tenantId,
          purchaseOrderId: id,
          fromStatus: order.status,
          toStatus: change.to,
          reason: change.reason ?? null,
          changedById: change.userId ?? null,
        },
        tx,
      );
    });

    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: change.userId,
      module: 'procurement',
      action: change.action,
      resourceId: id,
      before: { status: order.status },
      after: {
        status: change.to,
        reason: change.reason,
        ...(change.extra?.expectedDate
          ? { expectedDate: change.extra.expectedDate }
          : {}),
      },
    } satisfies AuditLogEvent);
    return this.findOne(tenantId, id);
  }
}
