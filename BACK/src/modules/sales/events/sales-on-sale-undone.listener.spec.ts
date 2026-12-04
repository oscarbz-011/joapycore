import { SalesOnSaleUndoneListener } from './sales-on-sale-undone.listener';

describe('SalesOnSaleUndoneListener', () => {
  let saleOrders: { cancelUndoneSale: jest.Mock };
  let listener: SalesOnSaleUndoneListener;

  beforeEach(() => {
    saleOrders = { cancelUndoneSale: jest.fn() };
    listener = new SalesOnSaleUndoneListener(saleOrders as any);
  });

  it('cancels the order of a voided invoice or a discarded draft', async () => {
    await listener.onInvoiceCancelled({
      tenantId: 'tenant-1',
      invoiceId: 'inv-1',
      saleOrderId: 'order-1',
    });

    expect(saleOrders.cancelUndoneSale).toHaveBeenCalledWith(
      'tenant-1',
      'order-1',
      { invoiceId: 'inv-1', creditNote: false },
    );
  });

  it('ignores an invoice without an order (interest)', async () => {
    await listener.onInvoiceCancelled({
      tenantId: 'tenant-1',
      invoiceId: 'inv-1',
      saleOrderId: null,
    });

    expect(saleOrders.cancelUndoneSale).not.toHaveBeenCalled();
  });

  it('cancels the order of a total credit note', async () => {
    await listener.onCreditNoteIssued({
      tenantId: 'tenant-1',
      creditNoteId: 'cn-1',
      invoiceId: 'inv-1',
      saleOrderId: 'order-1',
      kind: 'TOTAL',
    });

    expect(saleOrders.cancelUndoneSale).toHaveBeenCalledWith(
      'tenant-1',
      'order-1',
      { invoiceId: 'inv-1', creditNote: true },
    );
  });

  it.each(['ITEMS', 'AMOUNT'] as const)(
    'leaves the order alone with a %s credit note',
    async (kind) => {
      await listener.onCreditNoteIssued({
        tenantId: 'tenant-1',
        creditNoteId: 'cn-1',
        invoiceId: 'inv-1',
        saleOrderId: 'order-1',
        kind,
      });

      expect(saleOrders.cancelUndoneSale).not.toHaveBeenCalled();
    },
  );
});
