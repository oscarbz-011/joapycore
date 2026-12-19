'use client';

import { useState } from 'react';
import { AMOUNT_INPUT_CLASS, countGap, countProblem, currencyDecimals, formatAmount } from '@/lib/treasury';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

/** Arqueo de apertura o cierre: lo contado frente a lo esperado, con motivo si no coincide. */
export function CashCountForm({
  expected,
  currency,
  expectedLabel,
  submitLabel,
  pendingLabel,
  isPending,
  error,
  onCancel,
  onSubmit,
}: Readonly<{
  expected: string | null | undefined;
  currency: string;
  expectedLabel: string;
  submitLabel: string;
  pendingLabel: string;
  isPending: boolean;
  error: string;
  onCancel: () => void;
  onSubmit: (count: { declared: number; note?: string }) => void;
}>) {
  const [declared, setDeclared] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const gap = countGap(declared, expected);
  const problem = countProblem(declared, expected, note);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (declared === null) return;
        onSubmit({ declared, note: note.trim() || undefined });
      }}
    >
      <Card className="space-y-4 p-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">{expectedLabel}</p>
            <p className="text-lg font-semibold tabular-nums text-foreground">{formatAmount(expected, currency)}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cash-declared">Efectivo contado ({currency}) *</Label>
            <NumericInput
              id="cash-declared"
              className={AMOUNT_INPUT_CLASS}
              value={declared ?? 0}
              placeholder='Contá el efectivo'
              decimals={currencyDecimals(currency)}
              onChange={setDeclared}
            />
            {gap && (
              <p className={`text-xs ${gap.gap.isZero() ? 'text-muted-foreground' : 'text-destructive'}`}>
                {gap.gap.isZero()
                  ? 'Coincide con lo esperado.'
                  : `${gap.gap.isPositive() ? 'Sobrante' : 'Faltante'} de ${formatAmount(gap.gap.abs(), currency)}`}
              </p>
            )}
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="cash-note">Observación {gap?.needsNote && '*'}</Label>
            <Textarea
              id="cash-note"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={gap?.needsNote ? 'Explicá la diferencia' : 'Opcional'}
            />
          </div>
        </div>

        {(error || (problem && declared !== null)) && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error || problem}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="submit" disabled={isPending || problem !== null}>
            {isPending ? pendingLabel : submitLabel}
          </Button>
        </div>
      </Card>
    </form>
  );
}
