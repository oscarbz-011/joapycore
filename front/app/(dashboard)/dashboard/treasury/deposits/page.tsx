'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type CashDeposit, type CashDepositStatus } from '@/lib/api/treasury';
import { money } from '@/lib/money';
import { usePermission } from '@/lib/permissions';
import {
  CASH_DEPOSIT_STATUS_LABELS,
  CASH_PATH,
  DEPOSITS_PATH,
  formatAmount,
  formatDateTime,
  personName,
} from '@/lib/treasury';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

const STATUSES: CashDepositStatus[] = ['PENDING', 'CONFIRMED', 'REJECTED'];
const ALL = 'all';

const DEPOSIT_SORT = {
  sentAt: (d: CashDeposit) => d.sentAt,
  from: (d: CashDeposit) => d.fromAccount.name,
  to: (d: CashDeposit) => d.toAccount.name,
  amount: (d: CashDeposit) => money(d.amount).toNumber(),
  received: (d: CashDeposit) => money(d.receivedAmount).toNumber(),
  difference: (d: CashDeposit) => money(d.difference).toNumber(),
  sentBy: (d: CashDeposit) => personName(d.sentBy),
  status: (d: CashDeposit) => CASH_DEPOSIT_STATUS_LABELS[d.status],
  decidedBy: (d: CashDeposit) => personName(d.decidedBy),
};

export default function CashDepositsPage() {
  const canConfirm = usePermission('treasury:move');
  const [status, setStatus] = useState<string>('PENDING');
  const query = useQuery({
    queryKey: ['cash-deposits', status],
    queryFn: () => treasuryApi.cashDeposits(status === ALL ? undefined : (status as CashDepositStatus)),
  });
  const deposits = query.data ?? [];
  const { sorted, sort, toggle } = useTableSort(deposits, DEPOSIT_SORT);
  const pagination = usePagination(sorted);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Depósitos de caja</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          El efectivo que cada caja manda a otra cuenta al cerrar. Entra a esa cuenta recién cuando alguien confirma lo
          que llegó.
        </p>
      </div>

      <Card className="grid gap-4 p-4 md:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label>Estado</Label>
          <Select value={status} onValueChange={(v) => setStatus(v ?? ALL)}>
            <SelectTrigger className="w-full" aria-label="Estado">
              <span className="flex-1 truncate text-left text-sm">
                {status === ALL ? 'Todos' : CASH_DEPOSIT_STATUS_LABELS[status as CashDepositStatus]}
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos</SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {CASH_DEPOSIT_STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {query.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-muted/30" />
          ))}
        </div>
      ) : query.error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(query.error, 'No se pudieron cargar los depósitos')}
        </div>
      ) : deposits.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          {status === 'PENDING' ? 'No hay depósitos por confirmar.' : 'No hay depósitos con este estado.'}
        </p>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Enviado" sortKey="sentAt" sort={sort} onSort={toggle} />
                  <SortableHeader label="Caja" sortKey="from" sort={sort} onSort={toggle} />
                  <SortableHeader label="Cuenta de destino" sortKey="to" sort={sort} onSort={toggle} />
                  <SortableHeader label="Monto enviado" sortKey="amount" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Llegó" sortKey="received" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Diferencia" sortKey="difference" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Envió" sortKey="sentBy" sort={sort} onSort={toggle} />
                  <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
                  <SortableHeader label="Resolvió" sortKey="decidedBy" sort={sort} onSort={toggle} />
                  <th className="px-4 py-3 text-right">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((d) => {
                  const gap = d.difference ? money(d.difference) : null;
                  return (
                    <tr key={d.id} className="transition-colors hover:bg-muted/20">
                      <td className="px-4 py-3 text-muted-foreground">{formatDateTime(d.sentAt)}</td>
                      <td className="px-4 py-3 font-medium">
                        <Link href={`${CASH_PATH}/sessions/${d.sessionId}`} className="text-foreground hover:text-primary hover:underline">
                          {d.fromAccount.name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{d.toAccount.name}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatAmount(d.amount, d.currency)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {d.receivedAmount ? formatAmount(d.receivedAmount, d.currency) : '—'}
                      </td>
                      <td className={`px-4 py-3 text-right tabular-nums ${gap && !gap.isZero() ? 'text-destructive' : ''}`}>
                        {gap ? formatAmount(gap, d.currency) : '—'}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{personName(d.sentBy)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{CASH_DEPOSIT_STATUS_LABELS[d.status]}</td>
                      <td className="px-4 py-3 text-muted-foreground">{d.decidedBy ? personName(d.decidedBy) : '—'}</td>
                      <td className="px-4 py-3 text-right">
                        {d.status === 'PENDING' && canConfirm && (
                          <Link href={`${DEPOSITS_PATH}/${d.id}`} className="text-sm font-medium text-primary hover:underline">
                            Confirmar
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="depósitos" className="border-t border-border px-4 py-3" />
        </Card>
      )}
    </div>
  );
}
