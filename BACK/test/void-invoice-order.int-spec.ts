/**
 * Integración contra PostgreSQL de lo que pasa con el pedido cuando
 * Facturación deshace la venta (anula la factura, descarta el borrador o
 * acredita el total): Ventas cancela el pedido y ajusta el stock, y Logística
 * cancela la entrega, todo por el outbox.
 *
 * Correr con: pnpm test:int
 */
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'node:crypto';
import type {
  DomainEventName,
  DomainEvents,
} from '../src/common/events/domain-events';
import { EventBus } from '../src/common/events/event-bus';
import { ProductUnitsRepository } from '../src/modules/inventory/repositories/product-units.repository';
import { ProductsRepository } from '../src/modules/inventory/repositories/products.repository';
import { StockMovementsRepository } from '../src/modules/inventory/repositories/stock-movements.repository';
import { StockSourcesRepository } from '../src/modules/inventory/repositories/stock-sources.repository';
import { StockLedgerService } from '../src/modules/inventory/services/stock-ledger.service';
import { LogisticsOnSaleCancelledListener } from '../src/modules/logistics/events/logistics-on-sale-cancelled.listener';
import { DeliveryNotesRepository } from '../src/modules/logistics/repositories/delivery-notes.repository';
import { DeliveryRoutesRepository } from '../src/modules/logistics/repositories/delivery-routes.repository';
import { LogisticsSourcesRepository } from '../src/modules/logistics/repositories/logistics-sources.repository';
import { DeliveryNotesService } from '../src/modules/logistics/services/delivery-notes.service';
import { SalesOnDeliveryListener } from '../src/modules/sales/events/sales-on-delivery.listener';
import { SalesOnSaleUndoneListener } from '../src/modules/sales/events/sales-on-sale-undone.listener';
import { CreditSourcesRepository } from '../src/modules/sales/repositories/credit-sources.repository';
import { CustomersRepository } from '../src/modules/sales/repositories/customers.repository';
import { SaleOrdersRepository } from '../src/modules/sales/repositories/sale-orders.repository';
import { SalesSourcesRepository } from '../src/modules/sales/repositories/sales-sources.repository';
import { SaleOrdersService } from '../src/modules/sales/services/sale-orders.service';
import { OutboxService } from '../src/outbox/outbox.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantModulesRepository } from '../src/tenants/repositories/tenant-modules.repository';
import { TenantModulesCache } from '../src/tenants/services/tenant-modules.cache';
import { createOutbox } from './support/outbox';

describe('Venta deshecha por Facturación → pedido, stock y entrega (PostgreSQL)', () => {
  let prisma: PrismaService;
  let outbox: OutboxService;
  let sales: SaleOrdersService;
  let notes: DeliveryNotesService;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService(new ConfigService(process.env));
    await prisma.$connect();
    const events = new EventEmitter2();
    const durable = createOutbox(prisma, events);
    outbox = durable.outbox;
    jest.spyOn(outbox['logger'], 'error').mockImplementation(() => undefined);
    const tenantModules = new TenantModulesCache(
      new TenantModulesRepository(prisma),
    );
    sales = new SaleOrdersService(
      prisma,
      new SaleOrdersRepository(prisma),
      { findManyByIds: jest.fn(), findPresentationsByIds: jest.fn() },
      {} as never,
      {} as never,
      new EventBus(events),
      new StockLedgerService(
        new StockMovementsRepository(prisma),
        new ProductUnitsRepository(prisma),
        new StockSourcesRepository(prisma),
        new ProductsRepository(prisma),
      ),
      outbox,
      new CreditSourcesRepository(prisma),
      new SalesSourcesRepository(prisma),
      new CustomersRepository(prisma),
      tenantModules,
      {
        record: () => Promise.resolve(null),
        assertTillAccount: () => Promise.resolve(),
      },
    );
    notes = new DeliveryNotesService(
      new DeliveryNotesRepository(prisma),
      new EventBus(events),
      new LogisticsSourcesRepository(prisma),
      prisma,
      outbox,
      new DeliveryRoutesRepository(prisma),
    );
    const delivered = new SalesOnDeliveryListener(sales);
    durable.consume('delivery.note.delivered', 'sales.deliver-order', (e) =>
      delivered.handle(e),
    );
    const undone = new SalesOnSaleUndoneListener(sales);
    durable.consume(
      'invoice.cancelled',
      'sales.cancel-on-invoice-cancelled',
      (e: DomainEvents['invoice.cancelled']) => undone.onInvoiceCancelled(e),
    );
    durable.consume(
      'credit-note.issued',
      'sales.cancel-on-total-credit-note',
      (e: DomainEvents['credit-note.issued']) => undone.onCreditNoteIssued(e),
    );
    const logistics = new LogisticsOnSaleCancelledListener(notes);
    durable.consume(
      'sale.order.cancelled',
      'logistics.cancel-note-of-order',
      (e: DomainEvents['sale.order.cancelled']) => logistics.handle(e),
      { module: 'logistics' },
    );
  });

  afterAll(async () => {
    if (!prisma) return;
    const where = { tenantId: { in: tenantIds } };
    await prisma.outboxDelivery.deleteMany({ where });
    await prisma.outboxEvent.deleteMany({ where });
    await prisma.stockMovement.deleteMany({ where });
    await prisma.deliveryNote.deleteMany({ where });
    await prisma.saleOrderItem.deleteMany({
      where: { saleOrder: { tenantId: { in: tenantIds } } },
    });
    await prisma.saleOrder.deleteMany({ where });
    await prisma.customer.deleteMany({ where });
    await prisma.product.deleteMany({ where });
    await prisma.warehouse.deleteMany({ where });
    await prisma.tenantModule.deleteMany({ where });
    await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    await prisma.onModuleDestroy();
  });

  // Pedido de 3 unidades con su reserva y su entrega pendiente; hay 10.
  async function seed() {
    const tenant = await prisma.tenant.create({
      data: { name: `TEST void ${randomUUID()}` },
      select: { id: true },
    });
    const tenantId = tenant.id;
    tenantIds.push(tenantId);
    await prisma.tenantModule.create({
      data: { tenantId, moduleName: 'logistics', active: true },
    });
    const warehouse = await prisma.warehouse.create({
      data: { tenantId, name: `TEST warehouse ${randomUUID()}` },
      select: { id: true },
    });
    const product = await prisma.product.create({
      data: {
        tenantId,
        name: `TEST product ${randomUUID()}`,
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    await prisma.stockMovement.create({
      data: {
        tenantId,
        productId: product.id,
        warehouseId: warehouse.id,
        type: 'IN',
        quantity: 10,
      },
    });
    const customer = await prisma.customer.create({
      data: { tenantId, firstName: 'Ana', lastName: 'Prueba' },
      select: { id: true },
    });
    const order = await prisma.saleOrder.create({
      data: {
        tenantId,
        customerId: customer.id,
        orderDate: new Date(),
        status: 'INVOICED',
        items: {
          create: {
            tenantId,
            productId: product.id,
            warehouseId: warehouse.id,
            quantity: 3,
            unitPrice: 1000,
          },
        },
      },
      select: { id: true, items: { select: { id: true } } },
    });
    await prisma.stockMovement.create({
      data: {
        tenantId,
        productId: product.id,
        warehouseId: warehouse.id,
        type: 'RESERVED',
        quantity: -3,
        referenceId: order.items[0].id,
      },
    });
    const note = await prisma.deliveryNote.create({
      data: { tenantId, saleOrderId: order.id, method: 'PICKUP' },
      select: { id: true },
    });
    return {
      tenantId,
      productId: product.id,
      orderId: order.id,
      noteId: note.id,
      invoiceId: randomUUID(),
    };
  }

  async function publish<K extends DomainEventName>(
    tenantId: string,
    name: K,
    payload: DomainEvents[K],
  ) {
    const id = await prisma.$transaction((tx) =>
      outbox.enqueue(tx, tenantId, name, payload),
    );
    await outbox.dispatch(id);
    return id;
  }

  const available = async (tenantId: string, productId: string) => {
    const sum = await prisma.stockMovement.aggregate({
      where: { tenantId, productId },
      _sum: { quantity: true },
    });
    return sum._sum.quantity;
  };
  const orderStatus = async (id: string) =>
    (await prisma.saleOrder.findUniqueOrThrow({ where: { id } })).status;
  const noteStatus = async (id: string) =>
    (await prisma.deliveryNote.findUniqueOrThrow({ where: { id } })).status;

  it('voiding the invoice of an undelivered order cancels it and its delivery, and stock ends where it started', async () => {
    const s = await seed();
    expect(await available(s.tenantId, s.productId)).toEqual(7);

    await publish(s.tenantId, 'invoice.cancelled', {
      tenantId: s.tenantId,
      invoiceId: s.invoiceId,
      saleOrderId: s.orderId,
    });

    expect(await orderStatus(s.orderId)).toBe('CANCELLED');
    expect(await noteStatus(s.noteId)).toBe('CANCELLED');
    expect(await available(s.tenantId, s.productId)).toEqual(10);

    // El caso del bug: la entrega ya no se puede cerrar ni descontar stock.
    await expect(notes.complete(s.tenantId, s.noteId)).rejects.toThrow(
      'ya fue cerrada',
    );
    expect(await available(s.tenantId, s.productId)).toEqual(10);

    // El outbox repite el evento: no cambia nada.
    await publish(s.tenantId, 'invoice.cancelled', {
      tenantId: s.tenantId,
      invoiceId: s.invoiceId,
      saleOrderId: s.orderId,
    });
    expect(await available(s.tenantId, s.productId)).toEqual(10);
  });

  it('voiding the invoice of a delivered order brings the goods back once', async () => {
    const s = await seed();
    await notes.complete(s.tenantId, s.noteId);
    expect(await orderStatus(s.orderId)).toBe('DELIVERED');
    expect(await available(s.tenantId, s.productId)).toEqual(7);

    await publish(s.tenantId, 'invoice.cancelled', {
      tenantId: s.tenantId,
      invoiceId: s.invoiceId,
      saleOrderId: s.orderId,
    });
    await publish(s.tenantId, 'invoice.cancelled', {
      tenantId: s.tenantId,
      invoiceId: s.invoiceId,
      saleOrderId: s.orderId,
    });

    expect(await orderStatus(s.orderId)).toBe('CANCELLED');
    expect(await noteStatus(s.noteId)).toBe('DELIVERED');
    expect(await available(s.tenantId, s.productId)).toEqual(10);
    const back = await prisma.stockMovement.findMany({
      where: { tenantId: s.tenantId, referenceId: s.invoiceId },
      select: { type: true, quantity: true },
    });
    expect(back).toEqual([{ type: 'IN', quantity: 3 }]);
  });

  it('a total credit note cancels an undelivered order; one by amount does not', async () => {
    const s = await seed();

    await publish(s.tenantId, 'credit-note.issued', {
      tenantId: s.tenantId,
      creditNoteId: randomUUID(),
      invoiceId: s.invoiceId,
      saleOrderId: s.orderId,
      kind: 'AMOUNT',
    });
    expect(await orderStatus(s.orderId)).toBe('INVOICED');

    await publish(s.tenantId, 'credit-note.issued', {
      tenantId: s.tenantId,
      creditNoteId: randomUUID(),
      invoiceId: s.invoiceId,
      saleOrderId: s.orderId,
      kind: 'TOTAL',
    });
    expect(await orderStatus(s.orderId)).toBe('CANCELLED');
    expect(await noteStatus(s.noteId)).toBe('CANCELLED');
    expect(await available(s.tenantId, s.productId)).toEqual(10);
  });

  it('a total credit note leaves a delivered order to what the note restocked', async () => {
    const s = await seed();
    await notes.complete(s.tenantId, s.noteId);

    await publish(s.tenantId, 'credit-note.issued', {
      tenantId: s.tenantId,
      creditNoteId: randomUUID(),
      invoiceId: s.invoiceId,
      saleOrderId: s.orderId,
      kind: 'TOTAL',
    });

    expect(await orderStatus(s.orderId)).toBe('DELIVERED');
    expect(await available(s.tenantId, s.productId)).toEqual(7);
  });

  it('does not cancel another tenant’s order', async () => {
    const own = await seed();
    const other = await seed();

    await publish(own.tenantId, 'invoice.cancelled', {
      tenantId: own.tenantId,
      invoiceId: own.invoiceId,
      saleOrderId: other.orderId,
    });

    expect(await orderStatus(other.orderId)).toBe('INVOICED');
    expect(await noteStatus(other.noteId)).toBe('PENDING');
    expect(await available(other.tenantId, other.productId)).toEqual(7);
  });
});
