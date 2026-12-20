'use client';

import { money } from '@/lib/money';
import { AMOUNT_INPUT_CLASS, currencyDecimals, formatAmount } from '@/lib/treasury';
import {
  denominationKey,
  denominationsFor,
  type CashQuantities,
  type Denomination,
} from '@/lib/cash-count';
import { NumericInput } from '@/components/numeric-input';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** Arqueo por billetes y monedas; en monedas sin desglose, solo el total. */
export function CashDenominationCount({
  id,
  currency,
  quantities,
  onQuantitiesChange,
  total,
  onTotalChange,
}: Readonly<{
  id: string;
  currency: string;
  quantities: CashQuantities;
  onQuantitiesChange: (next: CashQuantities) => void;
  total: number | null;
  onTotalChange: (next: number | null) => void;
}>) {
  const set = denominationsFor(currency);

  if (!set) {
    return (
      <Card className="space-y-1.5 p-6">
        <Label htmlFor={`${id}-total`}>Efectivo contado ({currency}) *</Label>
        <NumericInput
          id={`${id}-total`}
          className={AMOUNT_INPUT_CLASS}
          value={total ?? 0}
          decimals={currencyDecimals(currency)}
          onChange={onTotalChange}
        />
        <p className="text-xs text-muted-foreground">En {currency} se declara solo el total.</p>
      </Card>
    );
  }

  const setQuantity = (d: Denomination, quantity: number) =>
    onQuantitiesChange({ ...quantities, [denominationKey(d)]: Math.max(0, Math.trunc(quantity)) });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <DenominationTable
        id={`${id}-bills`}
        title="Billetes"
        currency={currency}
        rows={set.BILL}
        quantities={quantities}
        onChange={setQuantity}
      />
      <DenominationTable
        id={`${id}-coins`}
        title="Monedas"
        currency={currency}
        rows={set.COIN}
        quantities={quantities}
        onChange={setQuantity}
      />
    </div>
  );
}

function DenominationTable({
  id,
  title,
  currency,
  rows,
  quantities,
  onChange,
}: Readonly<{
  id: string;
  title: string;
  currency: string;
  rows: Denomination[];
  quantities: CashQuantities;
  onChange: (d: Denomination, quantity: number) => void;
}>) {
  return (
    <Card className="p-4">
      <h3 id={id} className="mb-2 text-sm font-semibold text-foreground">
        {title}
      </h3>
      <Table aria-labelledby={id}>
        <TableHeader>
          <TableRow>
            <TableHead>Valor</TableHead>
            <TableHead className="w-28">Cantidad</TableHead>
            <TableHead className="text-right">Subtotal</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((d) => {
            const quantity = quantities[denominationKey(d)] ?? 0;
            const label = formatAmount(d.value, currency);
            return (
              <TableRow key={denominationKey(d)}>
                <TableCell className="tabular-nums">{label}</TableCell>
                <TableCell>
                  <NumericInput
                    aria-label={`Cantidad de ${title.toLowerCase()} de ${label}`}
                    className={AMOUNT_INPUT_CLASS}
                    value={quantity}
                    decimals={0}
                    onChange={(v) => onChange(d, v)}
                  />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatAmount(money(d.value).times(quantity), currency)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
