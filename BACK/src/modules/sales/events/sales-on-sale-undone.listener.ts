import { Injectable } from '@nestjs/common';
import { OnDomainEvent } from '../../../common/events/on-domain-event.decorator';
import { SaleOrdersService } from '../services/sale-orders.service';
import type { DomainEvents } from '../../../common/events/domain-events';

/** Facturación deshizo la venta: el pedido no puede seguir vivo ni entregarse. */
@Injectable()
export class SalesOnSaleUndoneListener {
  constructor(private readonly saleOrders: SaleOrdersService) {}

  @OnDomainEvent('invoice.cancelled', {
    consumer: 'sales.cancel-on-invoice-cancelled',
    suppressErrors: false,
  })
  async onInvoiceCancelled(event: DomainEvents['invoice.cancelled']) {
    if (!event.saleOrderId) return;
    await this.saleOrders.cancelUndoneSale(event.tenantId, event.saleOrderId, {
      invoiceId: event.invoiceId,
      creditNote: false,
    });
  }

  @OnDomainEvent('credit-note.issued', {
    consumer: 'sales.cancel-on-total-credit-note',
    suppressErrors: false,
  })
  async onCreditNoteIssued(event: DomainEvents['credit-note.issued']) {
    if (event.kind !== 'TOTAL' || !event.saleOrderId) return;
    await this.saleOrders.cancelUndoneSale(event.tenantId, event.saleOrderId, {
      invoiceId: event.invoiceId,
      creditNote: true,
    });
  }
}
