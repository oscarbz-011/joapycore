'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type CashSession, type CashSessionStatus } from '@/lib/api/treasury';
import { money } from '@/lib/money';
import { CASH_PATH, CASH_SESSION_STATUS_LABELS, formatAmount, formatDateTime, personName } from '@/lib/treasury';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

const STATUSES: CashSessionStatus[] = ['OPEN', 'CLOSED', 'DISCREPANCY'];
const ALL = 'all';

const SESSION_SORT = {
  register: (s: CashSession) => s.account.name,
  openedAt: (s: CashSession) => s.openedAt,
  openedBy: (s: CashSession) => personName(s.openedBy),
  closedAt: (s: CashSession) => s.closedAt ?? '',
  expected: (s: CashSession) => money(s.closingExpected).toNumber(),
  declared: (s: CashSession) => money(s.closingDeclared).toNumber(),
  difference: (s: CashSession) => money(s.difference).toNumber(),
  status: (s: CashSession) => CASH_SESSION_STATUS_LABELS[s.status],
};

export default function CashHistoryPage() {
  const router = useRouter();
  const [accountId, setAccountId] = useState(ALL);
  const [status, setStatus] = useState(ALL);

  const registersQuery = useQuery({ queryKey: ['cash-registers'], queryFn: treasuryApi.cashRegisters });
  const sessionsQuery = useQuery({
    queryKey: ['cash-sessions', accountId, status],
    queryFn: () =>
      treasuryApi.cashSessions({
        accountId: accountId === ALL ? undefined : accountId,
        status: status === ALL ? undefined : (status as CashSessionStatus),
      }),
  });
  const registers = registersQuery.data ?? [];
  const sessions = sessionsQuery.data ?? [];
  const { sorted, sort, toggle } = useTableSort(sessions, SESSION_SORT);
  const pagination = usePagination(sorted);
  const registerName = registers.find((r) => r.id === accountId)?.name;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => router.push(CASH_PATH)} aria-label="Volver">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Historial de cajas</h1>
          <p className="mt-1 text-sm text-muted-foreground">Cada apertura y cierre, con lo esperado, lo contado y la diferencia.</p>
        </div>
      </div>

      <Card className="grid gap-4 p-4 md:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label>Caja</Label>
          <Select value={accountId} onValueChange={(v) => setAccountId(v ?? ALL)}>
            <SelectTrigger className="w-full" aria-label="Caja">
              <span className="flex-1 truncate text-left text-sm">{accountId === ALL ? 'Todas' : (registerName ?? 'Caja')}</span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas</SelectItem>
              {registers.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Estado</Label>
          <Select value={status} onValueChange={(v) => setStatus(v ?? ALL)}>
            <SelectTrigger className="w-full" aria-label="Estado">
              <span className="flex-1 truncate text-left text-sm">
                {status === ALL ? 'Todos' : CASH_SESSION_STATUS_LABELS[status as CashSessionStatus]}
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos</SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {CASH_SESSION_STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {sessionsQuery.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-muted/30" />
          ))}
        </div>
      ) : sessionsQuery.error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(sessionsQuery.error, 'No se pudo cargar el historial')}
        </div>
      ) : sessions.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">No hay sesiones de caja con estos filtros.</p>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Caja" sortKey="register" sort={sort} onSort={toggle} />
                  <SortableHeader label="Apertura" sortKey="openedAt" sort={sort} onSort={toggle} />
                  <SortableHeader label="Responsable" sortKey="openedBy" sort={sort} onSort={toggle} />
                  <SortableHeader label="Cierre" sortKey="closedAt" sort={sort} onSort={toggle} />
                  <SortableHeader label="Esperado" sortKey="expected" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Contado" sortKey="declared" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Diferencia" sortKey="difference" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((s) => {
                  const currency = s.account.currency;
                  const gap = s.difference ? money(s.difference) : null;
                  return (
                    <tr key={s.id} className="transition-colors hover:bg-muted/20">
                      <td className="px-4 py-3 font-medium">
                        <Link href={`${CASH_PATH}/sessions/${s.id}`} className="text-foreground hover:text-primary hover:underline">
                          {s.account.name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDateTime(s.openedAt)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{personName(s.openedBy)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDateTime(s.closedAt)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {s.closingExpected ? formatAmount(s.closingExpected, currency) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {s.closingDeclared ? formatAmount(s.closingDeclared, currency) : '—'}
                      </td>
                      <td className={`px-4 py-3 text-right tabular-nums ${gap && !gap.isZero() ? 'text-destructive' : ''}`}>
                        {gap ? formatAmount(gap, currency) : '—'}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{CASH_SESSION_STATUS_LABELS[s.status]}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="sesiones" className="border-t border-border px-4 py-3" />
        </Card>
      )}
    </div>
  );
}
