import { Injectable } from '@nestjs/common';
import { OnDomainEvent } from '../../../common/events/on-domain-event.decorator';
import { DeliveryNotesService } from '../services/delivery-notes.service';
import type { DomainEvents } from '../../../common/events/domain-events';

@Injectable()
export class LogisticsOnSaleCancelledListener {
  constructor(private readonly deliveryNotes: DeliveryNotesService) {}

  @OnDomainEvent('sale.order.cancelled', {
    consumer: 'logistics.cancel-note-of-order',
    module: 'logistics',
    suppressErrors: false,
  })
  async handle(event: DomainEvents['sale.order.cancelled']) {
    await this.deliveryNotes.cancelForOrder(event.tenantId, event.saleOrderId);
  }
}
