import { describe, expect, it } from 'vitest';
import { buildReceiptItems, type ReceiptItemSource, type ReceiptLine } from './receipt-items';

const item = (id: string, product: Partial<ReceiptItemSource['product']> = {}): ReceiptItemSource => ({
  id,
  product: { isSerialized: false, usesLots: false, ...product },
});
const line = (patch: Partial<ReceiptLine> = {}): ReceiptLine => ({
  quantity: 0,
  serials: '',
  batchNumber: '',
  expiresAt: '',
  ...patch,
});

describe('buildReceiptItems', () => {
  it('sends only the items with something to receive', () => {
    const items = buildReceiptItems(
      [item('a'), item('b'), item('c')],
      { a: line({ quantity: 5 }), b: line({ quantity: 0 }), c: line({ quantity: 2 }) },
    );
    expect(items.map((i) => [i.purchaseOrderItemId, i.quantity])).toEqual([
      ['a', 5],
      ['c', 2],
    ]);
  });

  it('leaves out an item whose line was never touched', () => {
    expect(buildReceiptItems([item('a'), item('b')], { a: line({ quantity: 1 }) })).toHaveLength(1);
  });

  it('counts a serialized item by the serial numbers typed, not by the pending balance', () => {
    const items = buildReceiptItems(
      [item('s', { isSerialized: true }), item('t', { isSerialized: true })],
      { s: line({ quantity: 3, serials: 'SN1\n\n SN2 \n' }), t: line({ quantity: 2 }) },
    );
    expect(items).toEqual([{ purchaseOrderItemId: 's', quantity: 2, serialNumbers: ['SN1', 'SN2'] }]);
  });

  it('keeps the lot only for products that use lots', () => {
    const [lot, plain] = buildReceiptItems(
      [item('l', { usesLots: true }), item('p')],
      {
        l: line({ quantity: 1, batchNumber: ' L-1 ', expiresAt: '2027-01-31' }),
        p: line({ quantity: 1, batchNumber: 'X', expiresAt: '2027-01-31' }),
      },
    );
    expect(lot).toMatchObject({ batchNumber: 'L-1', expiresAt: '2027-01-31' });
    expect(plain.batchNumber).toBeUndefined();
    expect(plain.expiresAt).toBeUndefined();
  });

  it('returns nothing when every quantity is empty', () => {
    expect(buildReceiptItems([item('a')], { a: line() })).toEqual([]);
  });
});
