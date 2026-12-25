'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, HandCoins, Pencil, Plus, Receipt } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi, type PettyCashCount, type PettyCashSettlement } from '@/lib/api/petty-cash';
import { useAuth } from '@/lib/auth-context';
import { money } from '@/lib/money';
import { usePermission } from '@/lib/permissions';
import { SETTLEMENT_STATUS_LABELS, fundPath, fundPositionLines, settlementPath, toReplenish } from '@/lib/petty-cash';
import { PETTY_CASH_PATH, formatAmount, formatDateTime, personName } from '@/lib/treasury';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  AdvancesTable,
  EmptyNotice,
  ErrorNotice,
  ExpensesTable,
  LoadingRows,
  PageHeader,
} from '@/components/treasury/petty-cash/petty-cash-ui';

export default function PettyCashFundPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canManage = usePermission('treasury:manage');
  const canApprove = usePermission('treasury:petty-cash:approve');
  const [tab, setTab] = useState('expenses');

  const fund = useQuery({ queryKey: ['petty-cash-fund', id], queryFn: () => pettyCashApi.fund(id) });
  const expenses = useQuery({ queryKey: ['petty-cash-expenses', id], queryFn: () => pettyCashApi.expenses(id) });
  const advances = useQuery({ queryKey: ['petty-cash-advances', id], queryFn: () => pettyCashApi.advances(id) });
  const settlements = useQuery({
    queryKey: ['petty-cash-settlements', id],
    queryFn: () => pettyCashApi.settlements({ fundId: id }),
  });
  const counts = useQuery({ queryKey: ['petty-cash-counts', id], queryFn: () => pettyCashApi.counts(id) });

  const refresh = () =>
    Promise.all(
      [
        ['petty-cash-fund', id],
        ['petty-cash-expenses', id],
        ['petty-cash-settlements', id],
        ['petty-cash-funds'],
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  const submit = useMutation({
    mutationFn: () => pettyCashApi.submitSettlement(id),
    onSuccess: async (settlement) => {
      await refresh();
      router.push(settlementPath(settlement.id));
    },
  });
  const giveBack = useMutation({
    mutationFn: (expenseId: string) => pettyCashApi.returnExpense(expenseId),
    onSuccess: refresh,
  });

  if (fund.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Caja chica" backHref={PETTY_CASH_PATH} />
        <LoadingRows />
      </div>
    );
  }
  if (fund.error || !fund.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Caja chica" backHref={PETTY_CASH_PATH} />
        <ErrorNotice>{apiErrorMessage(fund.error, 'No se pudo cargar la caja chica')}</ErrorNotice>
      </div>
    );
  }

  const f = fund.data;
  const isCustodian = user?.id === f.custodian.id;
  const canOperate = f.isActive && (isCustodian || canApprove);
  const open = (settlements.data ?? []).find((s) => s.status === 'SUBMITTED') ?? null;
  const gap = money(f.gap);

  return (
    <div className="space-y-6">
      <PageHeader
        title={f.name}
        description={`${f.branch?.name ?? 'Todas las sucursales'} · Responsable: ${personName(f.custodian)}${
          f.expenseCap ? ` · Tope por gasto: ${formatAmount(f.expenseCap, f.currency)}` : ''
        }`}
        backHref={PETTY_CASH_PATH}
        actions={
          <>
            {canManage && (
              <Button variant="outline" onClick={() => router.push(`${fundPath(id)}/edit`)}>
                <Pencil size={15} /> Editar
              </Button>
            )}
            {canOperate && (
              <>
                <Button variant="outline" onClick={() => router.push(`${fundPath(id)}/count`)}>
                  <ClipboardCheck size={15} /> Arqueo
                </Button>
                <Button variant="outline" onClick={() => router.push(`${fundPath(id)}/advances/new`)}>
                  <HandCoins size={15} /> Nuevo vale
                </Button>
                <Button variant="outline" onClick={() => router.push(`${fundPath(id)}/expenses/new`)}>
                  <Plus size={15} /> Nuevo gasto
                </Button>
                {open ? (
                  <Button onClick={() => router.push(settlementPath(open.id))}>
                    <Receipt size={15} /> Rendición {open.number} por revisar
                  </Button>
                ) : (
                  <Button disabled={submit.isPending || money(f.recorded).isZero()} onClick={() => submit.mutate()}>
                    <Receipt size={15} /> {submit.isPending ? 'Presentando...' : 'Rendir gastos'}
                  </Button>
                )}
              </>
            )}
          </>
        }
      />

      {!f.isActive && <ErrorNotice>Esta caja chica está dada de baja.</ErrorNotice>}
      {(submit.error || giveBack.error) && (
        <ErrorNotice>{apiErrorMessage(submit.error ?? giveBack.error, 'No se pudo completar la acción')}</ErrorNotice>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold text-foreground">Dónde está el fondo</h2>
          <dl className="space-y-2 text-sm">
            {fundPositionLines(f).map((line) => (
              <div key={line.label} className={`flex justify-between gap-4 ${line.strong ? 'border-t border-border pt-2 font-semibold' : ''}`}>
                <dt className="text-muted-foreground">{line.label}</dt>
                <dd className="tabular-nums text-foreground">{formatAmount(line.value, f.currency)}</dd>
              </div>
            ))}
            {!gap.isZero() && (
              <div className="flex justify-between gap-4 text-destructive">
                <dt>{gap.isPositive() ? 'Sobra' : 'Falta'} para cuadrar</dt>
                <dd className="tabular-nums">{formatAmount(gap.abs(), f.currency)}</dd>
              </div>
            )}
          </dl>
        </Card>
        <Card className="space-y-3 p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Efectivo</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{formatAmount(f.balance, f.currency)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Para volver al fondo fijo</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{formatAmount(toReplenish(f), f.currency)}</p>
          </div>
          {f.pendingApprovalCount > 0 && (
            <p className="text-sm text-muted-foreground">
              {f.pendingApprovalCount === 1 ? '1 gasto espera' : `${f.pendingApprovalCount} gastos esperan`} aprobación (
              {formatAmount(f.pendingApproval, f.currency)}).
              {canApprove && (
                <>
                  {' '}
                  <Link href={`${PETTY_CASH_PATH}/approvals`} className="font-medium text-primary hover:underline">
                    Revisar
                  </Link>
                </>
              )}
            </p>
          )}
        </Card>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
        <TabsList>
          <TabsTrigger value="expenses">Gastos</TabsTrigger>
          <TabsTrigger value="advances">Vales{f.openAdvances > 0 ? ` (${f.openAdvances})` : ''}</TabsTrigger>
          <TabsTrigger value="settlements">Rendiciones</TabsTrigger>
          <TabsTrigger value="counts">Arqueos</TabsTrigger>
        </TabsList>
        <TabsContent value="expenses" className="mt-4">
          {expenses.isLoading ? (
            <LoadingRows />
          ) : expenses.error ? (
            <ErrorNotice>{apiErrorMessage(expenses.error, 'No se pudieron cargar los gastos')}</ErrorNotice>
          ) : (
            <ExpensesTable
              expenses={expenses.data ?? []}
              currency={f.currency}
              actionLabel="Devolución"
              action={(e) =>
                e.status === 'REFUSED' && canOperate ? (
                  <Button size="sm" variant="outline" disabled={giveBack.isPending} onClick={() => giveBack.mutate(e.id)}>
                    Devuelto a la caja
                  </Button>
                ) : null
              }
            />
          )}
        </TabsContent>
        <TabsContent value="advances" className="mt-4">
          {advances.isLoading ? (
            <LoadingRows />
          ) : advances.error ? (
            <ErrorNotice>{apiErrorMessage(advances.error, 'No se pudieron cargar los vales')}</ErrorNotice>
          ) : (
            <AdvancesTable advances={advances.data ?? []} currency={f.currency} />
          )}
        </TabsContent>
        <TabsContent value="settlements" className="mt-4">
          {settlements.isLoading ? (
            <LoadingRows />
          ) : settlements.error ? (
            <ErrorNotice>{apiErrorMessage(settlements.error, 'No se pudieron cargar las rendiciones')}</ErrorNotice>
          ) : (
            <SettlementsTable settlements={settlements.data ?? []} currency={f.currency} />
          )}
        </TabsContent>
        <TabsContent value="counts" className="mt-4">
          {counts.isLoading ? (
            <LoadingRows />
          ) : counts.error ? (
            <ErrorNotice>{apiErrorMessage(counts.error, 'No se pudieron cargar los arqueos')}</ErrorNotice>
          ) : (
            <CountsTable counts={counts.data ?? []} currency={f.currency} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

const SETTLEMENT_SORT = {
  number: (s: PettyCashSettlement) => s.number,
  submittedAt: (s: PettyCashSettlement) => s.submittedAt,
  submittedBy: (s: PettyCashSettlement) => personName(s.submittedBy),
  total: (s: PettyCashSettlement) => money(s.total).toNumber(),
  accepted: (s: PettyCashSettlement) => money(s.acceptedTotal).toNumber(),
  refused: (s: PettyCashSettlement) => money(s.refusedTotal).toNumber(),
  status: (s: PettyCashSettlement) => SETTLEMENT_STATUS_LABELS[s.status],
  reviewedBy: (s: PettyCashSettlement) => personName(s.reviewedBy),
};

function SettlementsTable({ settlements, currency }: Readonly<{ settlements: PettyCashSettlement[]; currency: string }>) {
  const { sorted, sort, toggle } = useTableSort(settlements, SETTLEMENT_SORT);
  const pagination = usePagination(sorted);
  if (settlements.length === 0) return <EmptyNotice>Todavía no se rindió nada.</EmptyNotice>;
  return (
    <Card className="overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <tr>
              <SortableHeader label="N.º" sortKey="number" sort={sort} onSort={toggle} />
              <SortableHeader label="Presentada" sortKey="submittedAt" sort={sort} onSort={toggle} />
              <SortableHeader label="Presentó" sortKey="submittedBy" sort={sort} onSort={toggle} />
              <SortableHeader label="Total" sortKey="total" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Repuesto" sortKey="accepted" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Rechazado" sortKey="refused" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
              <SortableHeader label="Revisó" sortKey="reviewedBy" sort={sort} onSort={toggle} />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pagination.items.map((s) => (
              <tr key={s.id} className="transition-colors hover:bg-muted/20">
                <td className="px-4 py-3 font-medium">
                  <Link href={settlementPath(s.id)} className="text-foreground hover:text-primary hover:underline">
                    {s.number}
                  </Link>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDateTime(s.submittedAt)}</td>
                <td className="px-4 py-3 text-muted-foreground">{personName(s.submittedBy)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatAmount(s.total, currency)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{s.acceptedTotal ? formatAmount(s.acceptedTotal, currency) : '—'}</td>
                <td className="px-4 py-3 text-right tabular-nums">{s.refusedTotal ? formatAmount(s.refusedTotal, currency) : '—'}</td>
                <td className="px-4 py-3 text-muted-foreground">{SETTLEMENT_STATUS_LABELS[s.status]}</td>
                <td className="px-4 py-3 text-muted-foreground">{s.reviewedBy ? personName(s.reviewedBy) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TablePagination {...pagination.controls} label="rendiciones" className="border-t border-border px-4 py-3" />
    </Card>
  );
}

const COUNT_SORT = {
  countedAt: (c: PettyCashCount) => c.countedAt,
  countedBy: (c: PettyCashCount) => personName(c.countedBy),
  expected: (c: PettyCashCount) => money(c.expected).toNumber(),
  counted: (c: PettyCashCount) => money(c.counted).toNumber(),
  difference: (c: PettyCashCount) => money(c.difference).toNumber(),
  note: (c: PettyCashCount) => c.note ?? '',
};

function CountsTable({ counts, currency }: Readonly<{ counts: PettyCashCount[]; currency: string }>) {
  const { sorted, sort, toggle } = useTableSort(counts, COUNT_SORT);
  const pagination = usePagination(sorted);
  if (counts.length === 0) return <EmptyNotice>Todavía no se hizo ningún arqueo.</EmptyNotice>;
  return (
    <Card className="overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <tr>
              <SortableHeader label="Fecha" sortKey="countedAt" sort={sort} onSort={toggle} />
              <SortableHeader label="Contó" sortKey="countedBy" sort={sort} onSort={toggle} />
              <SortableHeader label="Esperado" sortKey="expected" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Contado" sortKey="counted" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Diferencia" sortKey="difference" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Observación" sortKey="note" sort={sort} onSort={toggle} />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pagination.items.map((c) => {
              const diff = money(c.difference);
              return (
                <tr key={c.id} className="transition-colors hover:bg-muted/20">
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDateTime(c.countedAt)}</td>
                  <td className="px-4 py-3 text-muted-foreground">{personName(c.countedBy)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatAmount(c.expected, currency)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatAmount(c.counted, currency)}</td>
                  <td className={`px-4 py-3 text-right tabular-nums ${diff.isZero() ? 'text-muted-foreground' : 'text-destructive'}`}>
                    {diff.isZero() ? 'Coincide' : `${diff.isPositive() ? 'Sobrante' : 'Faltante'} ${formatAmount(diff.abs(), currency)}`}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{c.note ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <TablePagination {...pagination.controls} label="arqueos" className="border-t border-border px-4 py-3" />
    </Card>
  );
}
