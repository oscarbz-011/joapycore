'use client';

import { Minus, Plus, Printer, ShoppingCart, Trash2 } from 'lucide-react';
import { SaleUnitPicker } from '@/components/sales/sale-unit-picker';
import { NumericInput } from '@/components/numeric-input';
import { PosCustomerPicker } from '@/components/pos/pos-customer-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Customer } from '@/lib/api/sales';
import { lineDecimals, lineTotal, maxQuantity, type CartLine } from '@/lib/pos-cart';
import { formatGs } from '@/lib/pos-checkout';
import type { PosViewMode } from '@/lib/pos-view-mode';
import { formatQty } from '@/lib/quantity';
import { unitSymbol } from '@/lib/units-of-measure';
import { cn } from '@/lib/utils';

export interface TalonarioField {
  label: string;
  value: string;
  problem: string | null;
  onChange: (value: string) => void;
}

export function PosTicket({
  mode,
  cart,
  total,
  presentationsEnabled,
  customer,
  onCustomer,
  talonario,
  onUpdateLine,
  onRemoveLine,
  onClear,
  onCheckout,
  checkoutBlocked,
  lastSale,
  onReprint,
  reprinting,
  printNotice,
}: Readonly<{
  mode: PosViewMode;
  cart: readonly CartLine[];
  total: number;
  presentationsEnabled: boolean;
  customer: Customer | null;
  onCustomer: (customer: Customer | null) => void;
  talonario: TalonarioField | null;
  onUpdateLine: (key: string, patch: Partial<CartLine>) => void;
  onRemoveLine: (key: string) => void;
  onClear: () => void;
  onCheckout: () => void;
  /** Por qué todavía no se puede cobrar; null si se puede. */
  checkoutBlocked: string | null;
  lastSale: { saleOrderId: string; number: string | null; onSheet: boolean } | null;
  onReprint: (saleOrderId: string) => void;
  reprinting: boolean;
  printNotice: string;
}>) {
  const touch = mode === 'TOUCH';
  const stepButton = touch ? 'icon-lg' : 'icon-sm';
  const stepClass = touch ? 'size-11' : undefined;

  return (
    <section aria-label="Ticket" className="flex flex-col rounded-[14px] border border-border bg-card">
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">
          Ticket {cart.length > 0 && <span className="font-normal text-muted-foreground">· {cart.length} ítems</span>}
        </h2>
        {cart.length > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            Vaciar
          </Button>
        )}
      </header>

      {cart.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
          <ShoppingCart size={28} className="mb-2 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">Tocá un producto o leé su código para agregarlo</p>
        </div>
      ) : (
        <ul className="max-h-[45vh] divide-y divide-border overflow-y-auto">
          {cart.map((line) => (
            <li key={line.key} className={cn('space-y-2 px-4', touch ? 'py-3' : 'py-2.5')}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className={cn('font-medium text-foreground', touch ? 'text-base' : 'truncate text-sm')}>
                    {line.name}
                  </p>
                  <p className="text-xs text-muted-foreground">{formatGs(line.unitPrice)} c/u</p>
                </div>
                <p className={cn('shrink-0 text-right font-semibold text-foreground', touch ? 'text-base' : 'text-sm')}>
                  {formatGs(lineTotal(line))}
                </p>
              </div>
              <SaleUnitPicker
                compact
                enabled={presentationsEnabled}
                product={{
                  id: line.productId,
                  unitCode: line.unitCode,
                  salePrice: line.salePrice,
                  isSerialized: line.isSerialized,
                }}
                value={line.saleUnit ?? {}}
                onChange={(saleUnit, change) =>
                  onUpdateLine(line.key, {
                    saleUnit,
                    unitFactor: change.factor,
                    unitPrice: change.unitPrice ?? line.unitPrice,
                    quantity:
                      saleUnit.presentationId || saleUnit.cut ? Math.max(1, Math.round(line.quantity)) : line.quantity,
                  })
                }
              />
              {line.isSerialized && (
                <Input
                  aria-label={`Números de serie de ${line.name}`}
                  placeholder={`N/S separados por coma (${formatQty(line.quantity)} requerido${line.quantity > 1 ? 's' : ''})`}
                  value={line.serialNumbers.join(', ')}
                  onChange={(e) =>
                    onUpdateLine(line.key, {
                      serialNumbers: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  className="h-8 text-xs"
                />
              )}
              <div className="flex items-center justify-between gap-2">
                {lineDecimals(line) > 0 ? (
                  <NumericInput
                    value={line.quantity}
                    onChange={(v) => onUpdateLine(line.key, { quantity: Math.min(maxQuantity(line), Math.max(0, v)) })}
                    decimals={lineDecimals(line)}
                    aria-label={`Cantidad de ${line.name} en ${unitSymbol(line.unitCode)}`}
                    className="w-24 rounded-lg border border-border bg-background px-2 py-1 text-right text-sm"
                  />
                ) : (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size={stepButton}
                      className={stepClass}
                      aria-label={`Quitar uno de ${line.name}`}
                      disabled={line.quantity <= 1}
                      onClick={() => onUpdateLine(line.key, { quantity: Math.max(1, line.quantity - 1) })}
                    >
                      <Minus size={14} />
                    </Button>
                    <span className={cn('text-center font-medium', touch ? 'w-10 text-base' : 'w-8 text-sm')}>
                      {formatQty(line.quantity)}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size={stepButton}
                      className={stepClass}
                      aria-label={`Agregar uno de ${line.name}`}
                      disabled={line.quantity >= maxQuantity(line)}
                      onClick={() =>
                        onUpdateLine(line.key, { quantity: Math.min(maxQuantity(line), line.quantity + 1) })
                      }
                    >
                      <Plus size={14} />
                    </Button>
                  </div>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size={stepButton}
                  aria-label={`Quitar ${line.name} del ticket`}
                  onClick={() => onRemoveLine(line.key)}
                  className={cn('text-muted-foreground hover:text-destructive', stepClass)}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-3 border-t border-border p-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Factura a nombre de</p>
          <PosCustomerPicker value={customer} onChange={onCustomer} />
        </div>

        {talonario && (
          <div className="space-y-1.5">
            <Label htmlFor="talonario-number">{talonario.label}</Label>
            <Input
              id="talonario-number"
              inputMode="numeric"
              value={talonario.value}
              onChange={(e) => talonario.onChange(e.target.value.replace(/\D/g, ''))}
            />
            {talonario.problem ? (
              <p className="text-xs text-destructive">{talonario.problem}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Poné esta hoja en la impresora: al cobrar se imprimen los datos de la venta sobre ella.
              </p>
            )}
          </div>
        )}

        <div className="flex items-baseline justify-between">
          <p className="text-sm font-semibold text-foreground">Total</p>
          <p className={cn('font-bold text-foreground', touch ? 'text-3xl' : 'text-2xl')}>{formatGs(total)}</p>
        </div>

        <Button
          type="button"
          className={cn('w-full', touch && 'h-14 text-lg')}
          size="lg"
          disabled={checkoutBlocked !== null}
          onClick={onCheckout}
        >
          Ir a cobrar
        </Button>
        {checkoutBlocked && cart.length > 0 && <p className="text-xs text-muted-foreground">{checkoutBlocked}</p>}

        {printNotice && (
          <p role="status" className="text-xs text-warn">
            {printNotice}
          </p>
        )}

        {lastSale && (
          <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
            <span>{lastSale.number ? `Última factura N° ${lastSale.number}` : 'Última venta registrada'}</span>
            <Button
              variant="ghost"
              size="sm"
              disabled={reprinting}
              onClick={() => onReprint(lastSale.saleOrderId)}
            >
              <Printer size={13} /> {lastSale.onSheet ? 'Reimprimir sobre la hoja' : 'Reimprimir copia'}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
