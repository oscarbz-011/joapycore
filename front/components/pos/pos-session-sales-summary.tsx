'use client';

import { useQuery } from '@tanstack/react-query';
import { SortableHeader } from '@/components/sortable-header';
import { Card } from '@/components/ui/card';
import { posApi } from '@/lib/api/pos';
import { formatGs } from '@/lib/pos-checkout';
import { sessionSalesByMethod, type SessionMethodTotal } from '@/lib/pos-payment-methods';
import { useTableSort } from '@/lib/use-table-sort';

const SORT = {
  name: (r: SessionMethodTotal) => r.name,
  count: (r: SessionMethodTotal) => r.count,
  total: (r: SessionMethodTotal) => r.total,
};

/** Lo vendido en la sesión, por medio de pago, para tenerlo a la vista en el arqueo. */
export function PosSessionSalesSummary({ sessionId }: Readonly<{ sessionId: string }>) {
  const query = useQuery({
    queryKey: ['pos-session-sales', sessionId],
    queryFn: () => posApi.listSessionSales(sessionId),
  });
  const summary = sessionSalesByMethod(query.data ?? []);
  const { sorted, sort, toggle } = useTableSort(summary.rows, SORT);

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-6 pt-5 pb-3">
        <h3 className="text-sm font-semibold text-foreground">Ventas de la sesión</h3>
        {query.isSuccess && (
          <p className="text-xs text-muted-foreground">
            {summary.salesCount} {summary.salesCount === 1 ? 'venta' : 'ventas'}
          </p>
        )}
      </div>
      {query.isLoading ? (
        <p className="px-6 pb-5 text-sm text-muted-foreground">Cargando las ventas…</p>
      ) : query.isError ? (
        <p role="alert" className="px-6 pb-5 text-sm text-destructive">
          No se pudieron cargar las ventas de la sesión.
        </p>
      ) : summary.rows.length === 0 ? (
        <p className="px-6 pb-5 text-sm text-muted-foreground">No hubo ventas en esta sesión.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-y border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <SortableHeader label="Medio de pago" sortKey="name" sort={sort} onSort={toggle} />
                <SortableHeader label="Cobros" sortKey="count" sort={sort} onSort={toggle} align="right" />
                <SortableHeader label="Total" sortKey="total" sort={sort} onSort={toggle} align="right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sorted.map((row) => (
                <tr key={row.name}>
                  <td className="px-4 py-3 text-foreground">{row.name}</td>
                  <td className="px-4 py-3 text-right text-muted-foreground">{row.count}</td>
                  <td className="px-4 py-3 text-right font-medium text-foreground">{formatGs(row.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-border bg-muted/20">
              <tr>
                <th scope="row" className="px-4 py-3 text-left font-semibold text-foreground">
                  Total vendido
                </th>
                <td className="px-4 py-3 text-right text-muted-foreground">
                  {summary.rows.reduce((n, r) => n + r.count, 0)}
                </td>
                <td className="px-4 py-3 text-right font-semibold text-foreground">{formatGs(summary.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}
