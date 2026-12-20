'use client';

import { useState, type ReactNode } from 'react';
import type Decimal from 'decimal.js';
import { money } from '@/lib/money';
import { formatAmount } from '@/lib/treasury';
import { countPayload, countTotal, denominationsFor, type CashQuantities } from '@/lib/cash-count';
import type { CashCountInput } from '@/lib/api/treasury';
import { CashDenominationCount } from './cash-denomination-count';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

export interface CountSummaryLine {
  label: string;
  value: Decimal.Value | null | undefined;
  strong?: boolean;
}

/** Arqueo de apertura o cierre: billetes y monedas frente a lo esperado, con motivo si no coincide. */
export function CashCountForm({
  currency,
  expected,
  summary,
  children,
  extraProblem,
  submitLabel,
  pendingLabel,
  isPending,
  error,
  onCancel,
  onSubmit,
}: Readonly<{
  currency: string;
  expected: Decimal.Value | null | undefined;
  summary: CountSummaryLine[];
  children?: (counted: Decimal) => ReactNode;
  extraProblem?: (counted: Decimal) => string | null;
  submitLabel: string;
  pendingLabel: string;
  isPending: boolean;
  error: string;
  onCancel: () => void;
  onSubmit: (count: CashCountInput, counted: Decimal) => void;
}>) {
  const [quantities, setQuantities] = useState<CashQuantities>({});
  const [total, setTotal] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const byDenomination = denominationsFor(currency) !== null;
  const counted = byDenomination ? countTotal(currency, quantities) : money(total ?? 0);
  const gap = expected === null || expected === undefined ? null : counted.minus(money(expected));
  const needsNote = gap !== null && !gap.isZero();
  const problem =
    (!byDenomination && total === null ? 'Indicá cuánto efectivo contaste' : null) ??
    (needsNote && !note.trim() ? 'Lo contado no coincide con lo esperado: explicá la diferencia' : null) ??
    extraProblem?.(counted) ??
    null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (problem) return;
        onSubmit({ ...countPayload(currency, quantities, total), note: note.trim() || undefined }, counted);
      }}
      className="space-y-4"
    >
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <CashDenominationCount
            id="cash-count"
            currency={currency}
            quantities={quantities}
            onQuantitiesChange={setQuantities}
            total={total}
            onTotalChange={setTotal}
          />
        </div>

        <div className="space-y-4">
          <Card className="p-6">
            <h3 className="mb-3 text-sm font-semibold text-foreground">Resumen</h3>
            <dl className="space-y-2 text-sm">
              {summary.map((line) => (
                <SummaryRow key={line.label} label={line.label} strong={line.strong}>
                  {formatAmount(line.value, currency)}
                </SummaryRow>
              ))}
              <SummaryRow label="Total contado" strong>
                {formatAmount(counted, currency)}
              </SummaryRow>
              {gap && (
                <SummaryRow label="Diferencia">
                  <span className={gap.isZero() ? 'text-muted-foreground' : 'text-destructive'} aria-live="polite">
                    {gap.isZero()
                      ? 'Coincide'
                      : `${gap.isPositive() ? 'Sobrante' : 'Faltante'} de ${formatAmount(gap.abs(), currency)}`}
                  </span>
                </SummaryRow>
              )}
            </dl>
          </Card>

          {children?.(counted)}

          <Card className="space-y-1.5 p-6">
            <Label htmlFor="cash-note">Observación {needsNote && '*'}</Label>
            <Textarea
              id="cash-note"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={needsNote ? 'Explicá la diferencia' : 'Opcional'}
            />
          </Card>
        </div>
      </div>

      {(error || problem) && (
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
    </form>
  );
}

function SummaryRow({ label, strong, children }: Readonly<{ label: string; strong?: boolean; children: ReactNode }>) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? 'border-t border-border pt-2 font-semibold' : ''}`}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums text-foreground">{children}</dd>
    </div>
  );
}
