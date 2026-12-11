'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Pencil, ReceiptText, SlidersHorizontal } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type TreasuryMovement } from '@/lib/api/treasury';
import { formatDatePY, todayISODate } from '@/lib/date';
import { money } from '@/lib/money';
import {
  ACCOUNT_TYPE_LABELS,
  SOURCE_LABELS,
  TREASURY_PATH,
  formatAmount,
  movementConcept,
  movementTotals,
} from '@/lib/treasury';
import { usePermission } from '@/lib/permissions';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';

const MOVEMENT_SORT = {
  date: (m: TreasuryMovement) => `${m.valueDate}|${m.createdAt}`,
  concept: (m: TreasuryMovement) => movementConcept(m),
  source: (m: TreasuryMovement) => SOURCE_LABELS[m.sourceType],
  reference: (m: TreasuryMovement) => m.reference ?? '',
  inflow: (m: TreasuryMovement) => (m.direction === 'IN' ? money(m.amount).toNumber() : 0),
  outflow: (m: TreasuryMovement) => (m.direction === 'OUT' ? money(m.amount).toNumber() : 0),
};

const newestFirst = (a: TreasuryMovement, b: TreasuryMovement) =>
  b.valueDate.localeCompare(a.valueDate) || b.createdAt.localeCompare(a.createdAt);

export default function TreasuryAccountPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const canManage = usePermission('treasury:manage');
  const canMove = usePermission('treasury:move');
  const today = todayISODate();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);

  const accountQuery = useQuery({ queryKey: ['treasury-account', id], queryFn: () => treasuryApi.getAccount(id) });
  const movementsQuery = useQuery({
    queryKey: ['treasury-movements', id, from, to],
    queryFn: () => treasuryApi.listMovements(id, { from: from || undefined, to: to || undefined }),
  });
  const movements = movementsQuery.data ?? [];
  const { sorted, sort, toggle } = useTableSort(movements, MOVEMENT_SORT, newestFirst);
  const pagination = usePagination(sorted);
  const account = accountQuery.data;
  const totals = movementTotals(movements);

  if (accountQuery.isLoading) {
    return <div className="h-40 animate-pulse rounded-lg bg-muted/30" />;
  }
  if (accountQuery.error || !account) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        {apiErrorMessage(accountQuery.error, 'No se pudo cargar la cuenta')}
      </div>
    );
  }

  const currency = account.currency;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => router.push(TREASURY_PATH)} aria-label="Volver">
            <ArrowLeft size={18} />
          </Button>
          <div>
            <h1 className="text-2xl font-semibold text-foreground">{account.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {ACCOUNT_TYPE_LABELS[account.type]} · {account.branch?.name ?? 'Todas las sucursales'} · {currency}
              {!account.isActive && ' · Inactiva'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canMove && account.isActive && (
            <Button variant="outline" onClick={() => router.push(`${TREASURY_PATH}/adjustment?account=${id}`)}>
              <SlidersHorizontal size={15} /> Ajustar saldo
            </Button>
          )}
          {canManage && (
            <Button variant="outline" onClick={() => router.push(`${TREASURY_PATH}/accounts/${id}/edit`)}>
              <Pencil size={15} /> Editar
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Saldo actual</p>
          <p className={`mt-1 text-lg font-semibold tabular-nums ${money(account.balance).isNegative() ? 'text-destructive' : 'text-foreground'}`}>
            {formatAmount(account.balance, currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Entradas del período</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{formatAmount(totals.inflow, currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Salidas del período</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{formatAmount(totals.outflow, currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Neto del período</p>
          <p className={`mt-1 text-lg font-semibold tabular-nums ${totals.net.isNegative() ? 'text-destructive' : 'text-foreground'}`}>
            {formatAmount(totals.net, currency)}
          </p>
        </Card>
      </div>

      {account.type === 'BANK' && (account.bankName || account.accountNumber) && (
        <p className="text-sm text-muted-foreground">
          {account.bankName}
          {account.accountNumber && ` · Cuenta ${account.accountNumber}`}
        </p>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="movements-from">Desde</Label>
          <DatePicker id="movements-from" value={from} onChange={setFrom} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="movements-to">Hasta</Label>
          <DatePicker id="movements-to" value={to} onChange={setTo} />
        </div>
      </div>

      {movementsQuery.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-muted/30" />
          ))}
        </div>
      ) : movementsQuery.error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(movementsQuery.error, 'No se pudieron cargar los movimientos')}
        </div>
      ) : movements.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <ReceiptText size={32} className="mb-3 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">No hay movimientos entre esas fechas.</p>
        </div>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Fecha" sortKey="date" sort={sort} onSort={toggle} />
                  <SortableHeader label="Concepto" sortKey="concept" sort={sort} onSort={toggle} />
                  <SortableHeader label="Origen" sortKey="source" sort={sort} onSort={toggle} />
                  <SortableHeader label="Referencia" sortKey="reference" sort={sort} onSort={toggle} />
                  <SortableHeader label="Entrada" sortKey="inflow" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Salida" sortKey="outflow" sort={sort} onSort={toggle} align="right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((m) => (
                  <tr key={m.id} className="transition-colors hover:bg-muted/20">
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDatePY(m.valueDate)}</td>
                    <td className="px-4 py-3 text-foreground">{movementConcept(m)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{SOURCE_LABELS[m.sourceType]}</td>
                    <td className="px-4 py-3 text-muted-foreground">{m.reference ?? '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">
                      {m.direction === 'IN' ? formatAmount(m.amount, currency) : ''}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">
                      {m.direction === 'OUT' ? formatAmount(m.amount, currency) : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="movimientos" className="border-t border-border px-4 py-3" />
        </Card>
      )}
    </div>
  );
}
