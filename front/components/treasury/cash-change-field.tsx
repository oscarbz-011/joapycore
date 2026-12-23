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
}: Readonly<{ id: string; state: ReturnType<typeof useCashChange> }>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Monto recibido</Label>
      <NumericField
        id={id}
        value={numberFromText(state.received)}
        onChange={(n) => state.setReceived(textFromNumber(n))}
        placeholder="Lo que entrega el cliente"
        aria-describedby={`${id}-result`}
      />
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
