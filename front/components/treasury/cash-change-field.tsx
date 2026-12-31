'use client';

import { useState } from 'react';
import { cashChange } from '@/lib/cash-change';
import { formatAmount } from '@/lib/treasury';
import { Label } from '@/components/ui/label';
import { NumericField } from '@/components/numeric-input';
import { numberFromText, textFromNumber } from '@/lib/numeric-format';

/** El efectivo que entrega el cliente y su vuelto. No se guarda: solo ayuda a dar el cambio. */
export function useCashChange(total: number) {
  const [received, setReceived] = useState('');
  return { received, setReceived, ...cashChange(total, received) };
}

export function CashChangeField({
  id,
  state,
  total,
  rounding = 0,
  problem,
}: Readonly<{
  id: string;
  state: ReturnType<typeof useCashChange>;
  /** Lo que salda el cobro antes del redondeo. */
  total?: number;
  rounding?: number;
  /** Por qué ese monto no se puede cobrar en efectivo. */
  problem?: string | null;
}>) {
  return (
    <div className="space-y-1.5">
      {rounding > 0 && total != null && (
        <dl className="space-y-0.5 rounded-lg bg-muted/30 px-3 py-2 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <dt>Redondeo del efectivo</dt>
            <dd className="tabular-nums">-{formatAmount(rounding, 'PYG')}</dd>
          </div>
          <div className="flex justify-between font-semibold text-foreground">
            <dt>A cobrar en efectivo</dt>
            <dd className="tabular-nums">{formatAmount(total - rounding, 'PYG')}</dd>
          </div>
        </dl>
      )}
      <Label htmlFor={id}>Monto recibido</Label>
      <NumericField
        id={id}
        value={numberFromText(state.received)}
        onChange={(n) => state.setReceived(textFromNumber(n))}
        placeholder="Lo que entrega el cliente"
        aria-describedby={`${id}-result`}
      />
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <p id={`${id}-result`} aria-live="polite" className="text-sm">
        {state.entered &&
          (state.short > 0 ? (
            <span className="text-destructive">Faltan {formatAmount(state.short, 'PYG')}</span>
          ) : (
            <span className="font-semibold text-foreground">Vuelto: {formatAmount(state.change, 'PYG')}</span>
          ))}
      </p>
    </div>
  );
}
