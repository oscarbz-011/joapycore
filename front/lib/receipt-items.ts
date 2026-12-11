import type { ReceiptItemPayload } from '@/lib/api/procurement';

export interface ReceiptItemSource {
  id: string;
  product: { isSerialized: boolean; usesLots: boolean };
}

export interface ReceiptLine {
  quantity: number;
  serials: string;
  batchNumber: string;
  expiresAt: string;
}

function serialsOf(line: ReceiptLine): string[] {
  return line.serials.split('\n').map((s) => s.trim()).filter(Boolean);
}

// Una recepción parcial deja ítems en cero: no viajan, el backend rechaza
// cantidades que no sean positivas.
export function buildReceiptItems(
  items: ReceiptItemSource[],
  lines: Record<string, ReceiptLine | undefined>,
): ReceiptItemPayload[] {
  return items.flatMap<ReceiptItemPayload>((item) => {
    const line = lines[item.id];
    if (!line) return [];
    if (item.product.isSerialized) {
      const serialNumbers = serialsOf(line);
      return serialNumbers.length
        ? [{ purchaseOrderItemId: item.id, quantity: serialNumbers.length, serialNumbers }]
        : [];
    }
    const quantity = Number(line.quantity) || 0;
    if (quantity <= 0) return [];
    return [
      {
        purchaseOrderItemId: item.id,
        quantity,
        batchNumber: item.product.usesLots && line.batchNumber.trim() ? line.batchNumber.trim() : undefined,
        expiresAt: item.product.usesLots && line.expiresAt ? line.expiresAt : undefined,
      },
    ];
  });
}
