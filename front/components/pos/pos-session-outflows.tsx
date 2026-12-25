'use client';

import { AlertTriangle } from 'lucide-react';
import { SortableHeader } from '@/components/sortable-header';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import type { PosClosingPreview } from '@/lib/api/pos';
import { formatGs } from '@/lib/pos-checkout';
import { useTableSort } from '@/lib/use-table-sort';

type Outflow = PosClosingPreview['outflows'][number];

const KIND: Record<Outflow['kind'], string> = { WITHDRAWAL: 'Retiro', EXPENSE: 'Gasto' };
const STATUS: Record<Outflow['status'], string> = {
  PENDING: 'Pendiente de aprobación',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
};

const SORT = {
  kind: (o: Outflow) => KIND[o.kind],
  reason: (o: Outflow) => o.reason,
  status: (o: Outflow) => STATUS[o.status],
  amount: (o: Outflow) => o.amount,
};

/** Retiros y gastos de la sesión, para que el arqueo explique lo que salió de la caja. */
export function PosSessionOutflows({ outflows }: Readonly<{ outflows: PosClosingPreview['outflows'] }>) {
  const { sorted, sort, toggle } = useTableSort(outflows, SORT);
  const pending = outflows.some((o) => o.status === 'PENDING');

  return (
    <Card className="overflow-hidden p-0">
      <div className="px-6 pt-5 pb-3">
        <h3 className="text-sm font-semibold text-foreground">Retiros y gastos de la caja</h3>
      </div>
      {outflows.length === 0 ? (
        <p className="px-6 pb-5 text-sm text-muted-foreground">No hubo retiros ni gastos en esta sesión.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-y border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <SortableHeader label="Tipo" sortKey="kind" sort={sort} onSort={toggle} />
                <SortableHeader label="Motivo" sortKey="reason" sort={sort} onSort={toggle} />
                <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
                <SortableHeader label="Monto" sortKey="amount" sort={sort} onSort={toggle} align="right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sorted.map((o, i) => (
                <tr key={`${o.reason}-${i}`}>
                  <td className="px-4 py-3 text-foreground">{KIND[o.kind]}</td>
                  <td className="px-4 py-3 text-muted-foreground">{o.reason}</td>
                  <td className="px-4 py-3">
                    <Badge variant={o.status === 'PENDING' ? 'outline' : 'secondary'}>{STATUS[o.status]}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-foreground">{formatGs(o.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pending && (
        <p role="alert" className="flex items-start gap-2 border-t border-border px-6 py-3 text-sm text-warn">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          Hay egresos pendientes de aprobación: resolvelos antes de cerrar la caja.
        </p>
      )}
    </Card>
  );
}
