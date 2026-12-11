import { LogisticsOnSaleCancelledListener } from './logistics-on-sale-cancelled.listener';

describe('LogisticsOnSaleCancelledListener', () => {
  it('cancels the delivery of the cancelled order', async () => {
    const deliveryNotes = { cancelForOrder: jest.fn() };
    const listener = new LogisticsOnSaleCancelledListener(deliveryNotes as any);

    await listener.handle({ tenantId: 'tenant-1', saleOrderId: 'order-1' });

    expect(deliveryNotes.cancelForOrder).toHaveBeenCalledWith(
      'tenant-1',
      'order-1',
    );
  });
});
