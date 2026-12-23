import type { SaleUnitValue } from '@/components/sales/sale-unit-picker';
import type { ProductWithStock } from './api/inventory';
import { money, sumMoney } from './money';
import { qty, quantityDecimals } from './quantity';

export interface CartLine {
  key: string;
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  isSerialized: boolean;
  serialNumbers: string[];
  stock: number;
  unitCode: number;
  salePrice: number | null;
  saleUnit?: SaleUnitValue;
  unitFactor?: number | null;
}

/** Una presentación o un corte se venden enteros; lo demás según su unidad. */
export function lineDecimals(line: CartLine): number {
  return line.saleUnit ? 0 : quantityDecimals(line);
}

/** Lo que alcanza el stock, contado en la unidad en que se vende la línea. */
export function maxQuantity(line: CartLine): number {
  const factor = line.unitFactor ?? 1;
  if (!factor || factor === 1) return line.stock;
  return qty(line.stock).div(factor).toDecimalPlaces(0, 1).toNumber();
}

export function lineTotal(line: CartLine): number {
  return money(line.unitPrice).mul(line.quantity).toNumber();
}

export function cartTotal(cart: readonly CartLine[]): number {
  return sumMoney(cart.map((l) => money(l.unitPrice).mul(l.quantity))).toNumber();
}

/** Suma uno a la línea del producto, o agrega una línea nueva (un serializado va siempre aparte). */
export function addToCart(cart: readonly CartLine[], product: ProductWithStock, key: string): CartLine[] {
  const existing = product.isSerialized ? undefined : cart.find((l) => l.productId === product.id && !l.saleUnit);
  if (existing) {
    return cart.map((l) => (l === existing ? { ...l, quantity: Math.min(maxQuantity(l), l.quantity + 1) } : l));
  }
  return [
    ...cart,
    {
      key,
      productId: product.id,
      name: product.name,
      quantity: 1,
      unitPrice: Number(product.salePrice),
      isSerialized: product.isSerialized,
      serialNumbers: [],
      stock: product.stock,
      unitCode: product.unitCode,
      salePrice: product.salePrice,
      unitFactor: 1,
    },
  ];
}

export const serialsComplete = (cart: readonly CartLine[]) =>
  cart.every((l) => !l.isSerialized || l.serialNumbers.length === l.quantity);
