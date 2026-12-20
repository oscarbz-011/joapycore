import { money } from '@/lib/money';
import { formatAmount } from '@/lib/treasury';
import type { CashCountLine } from '@/lib/api/treasury';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** El arqueo guardado de una apertura o un cierre, con lo que entró o salió de la caja. */
export function CashCountSummary({
  title,
  currency,
  lines,
  declared,
  details,
}: Readonly<{
  title: string;
  currency: string;
  lines: CashCountLine[] | null;
  declared: string | null;
  details: { label: string; value: string }[];
}>) {
  return (
    <Card className="overflow-hidden p-0">
      <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-foreground">{title}</h2>
      {lines && lines.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Billete o moneda</TableHead>
              <TableHead className="text-right">Cantidad</TableHead>
              <TableHead className="text-right">Subtotal</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={`${line.kind}:${line.value}`}>
                <TableCell>
                  {line.kind === 'BILL' ? 'Billete' : 'Moneda'} de {formatAmount(line.value, currency)}
                </TableCell>
                <TableCell className="text-right tabular-nums">{line.quantity}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatAmount(money(line.value).times(line.quantity), currency)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={2} className="font-semibold">
                Total contado
              </TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{formatAmount(declared, currency)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      ) : (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          Total contado: <span className="tabular-nums text-foreground">{formatAmount(declared, currency)}</span>
          {lines ? '' : ' (sin desglose)'}
        </p>
      )}
      {details.length > 0 && (
        <dl className="space-y-1 border-t border-border px-4 py-3 text-sm">
          {details.map((d) => (
            <div key={d.label} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{d.label}</dt>
              <dd className="text-right text-foreground">{d.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}
