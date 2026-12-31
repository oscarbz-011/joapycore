'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, UserCog, Wallet } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type CashOutflow, type CashRegister } from '@/lib/api/treasury';
import { money } from '@/lib/money';
import { usePermission } from '@/lib/permissions';
import {
  canOpenRegister,
  CASH_OUTFLOW_KIND_LABELS,
  CASH_PATH,
  CASHIERS_PATH,
  cashierNames,
  DEPOSITS_PATH,
  formatAmount,
  formatDateTime,
  personName,
} from '@/lib/treasury';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const REGISTER_SORT = {
  name: (r: CashRegister) => r.name,
  branch: (r: CashRegister) => r.branch?.name ?? '',
  cashiers: (r: CashRegister) => cashierNames(r.cashiers),
  balance: (r: CashRegister) => money(r.balance).toNumber(),
  status: (r: CashRegister) => (r.session ? 1 : 0),
  openedBy: (r: CashRegister) => personName(r.session?.openedBy),
  openedAt: (r: CashRegister) => r.session?.openedAt ?? '',
};

const OUTFLOW_SORT = {
  register: (o: CashOutflow) => o.account.name,
  kind: (o: CashOutflow) => CASH_OUTFLOW_KIND_LABELS[o.kind],
  amount: (o: CashOutflow) => money(o.amount).toNumber(),
  reason: (o: CashOutflow) => o.reason,
  requestedBy: (o: CashOutflow) => personName(o.requestedBy),
  requestedAt: (o: CashOutflow) => o.requestedAt,
};

export default function CashRegistersPage() {
  const router = useRouter();
  const canOperate = usePermission('treasury:cash:operate');
  const canApprove = usePermission('treasury:cash:approve');
  const canConfirmDeposits = usePermission('treasury:move');
  const canAssign = usePermission('treasury:cash:assign');

  const registersQuery = useQuery({ queryKey: ['cash-registers'], queryFn: treasuryApi.cashRegisters });
  const mineQuery = useQuery({ queryKey: ['cash-session-mine'], queryFn: treasuryApi.myCashSession });
  const mine = mineQuery.data ?? null;
  const myRegisterQuery = useQuery({
    queryKey: ['cash-register-mine'],
    queryFn: treasuryApi.myCashRegister,
    enabled: canOperate,
  });
  const myRegister = myRegisterQuery.data;

  const registers = registersQuery.data ?? [];
  const assigned = registers.find((r) => r.id === myRegister?.account?.id) ?? null;
  const { sorted, sort, toggle } = useTableSort(registers, REGISTER_SORT);
  const pagination = usePagination(sorted);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Cajas</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Abrí tu caja para cobrar en efectivo, registrá retiros y gastos, y cerrala con el arqueo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canAssign && (
            <Button variant="outline" onClick={() => router.push(CASHIERS_PATH)}>
              <UserCog size={15} /> Cajeros
            </Button>
          )}
          <Button variant="outline" onClick={() => router.push(`${CASH_PATH}/history`)}>
            <History size={15} /> Historial
          </Button>
        </div>
      </div>

      {canConfirmDeposits && <PendingDepositsNotice />}

      {mine && (
        <Card className="flex flex-wrap items-center justify-between gap-4 border-primary/30 p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tu caja abierta</p>
            <p className="mt-1 text-base font-semibold text-foreground">{mine.account.name}</p>
            <p className="text-sm text-muted-foreground">
              Desde {formatDateTime(mine.openedAt)} · Esperado {formatAmount(mine.expected, mine.account.currency)}
            </p>
          </div>
          <Button onClick={() => router.push(`${CASH_PATH}/sessions/${mine.id}`)}>Ver mi caja</Button>
        </Card>
      )}

      {canOperate && !mine && myRegister && !myRegister.owner && !myRegister.account && (
        <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm text-foreground">
          No tenés una caja asignada. Pedile a tu supervisor que te asigne la caja en la que vas a operar.
        </div>
      )}

      {canOperate && !mine && assigned && (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tu caja</p>
            <p className="mt-1 text-base font-semibold text-foreground">{assigned.name}</p>
            <p className="text-sm text-muted-foreground">
              {assigned.session ? `La tiene abierta ${personName(assigned.session.openedBy)}` : 'Cerrada'}
            </p>
          </div>
          {!assigned.session && (
            <Button onClick={() => router.push(`${CASH_PATH}/open?account=${assigned.id}`)}>Abrir mi caja</Button>
          )}
        </Card>
      )}

      {canApprove && <PendingOutflows />}

      {registersQuery.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-muted/30" />
          ))}
        </div>
      ) : registersQuery.error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(registersQuery.error, 'No se pudieron cargar las cajas')}
        </div>
      ) : registers.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Wallet size={32} className="mb-3 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">
            No hay cajas. Una caja es una cuenta de Tesorería de tipo efectivo: creala en Tesorería → Cuentas.
          </p>
        </div>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Caja" sortKey="name" sort={sort} onSort={toggle} />
                  <SortableHeader label="Sucursal" sortKey="branch" sort={sort} onSort={toggle} />
                  <SortableHeader label="Cajeros" sortKey="cashiers" sort={sort} onSort={toggle} />
                  <SortableHeader label="Saldo" sortKey="balance" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
                  <SortableHeader label="Responsable" sortKey="openedBy" sort={sort} onSort={toggle} />
                  <SortableHeader label="Abierta desde" sortKey="openedAt" sort={sort} onSort={toggle} />
                  <th className="px-4 py-3 text-right">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-muted/20">
                    <td className="px-4 py-3 font-medium text-foreground">{r.name}</td>
                    <td className="px-4 py-3 text-muted-foreground">{r.branch?.name ?? 'Todas'}</td>
                    <td className="px-4 py-3 text-muted-foreground">{cashierNames(r.cashiers ?? [])}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">{formatAmount(r.balance, r.currency)}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {r.session ? (r.session.openedFromPos ? 'Abierta en el POS' : 'Abierta') : 'Cerrada'}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{r.session ? personName(r.session.openedBy) : '—'}</td>
                    <td className="px-4 py-3 text-muted-foreground">{r.session ? formatDateTime(r.session.openedAt) : '—'}</td>
                    <td className="px-4 py-3 text-right">
                      {r.session ? (
                        (r.session.id === mine?.id || canApprove) && (
                          <Link href={`${CASH_PATH}/sessions/${r.session.id}`} className="font-medium text-primary hover:underline">
                            Ver
                          </Link>
                        )
                      ) : (
                        canOperate &&
                        !mine &&
                        canOpenRegister(r.id, myRegister) && (
                          <Link href={`${CASH_PATH}/open?account=${r.id}`} className="font-medium text-primary hover:underline">
                            Abrir
                          </Link>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="cajas" className="border-t border-border px-4 py-3" />
        </Card>
      )}
    </div>
  );
}

function PendingDepositsNotice() {
  const { data = [] } = useQuery({
    queryKey: ['cash-deposits', 'PENDING'],
    queryFn: () => treasuryApi.cashDeposits('PENDING'),
  });
  if (data.length === 0) return null;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 border-amber-500/40 bg-amber-500/5 p-4">
      <p className="text-sm text-foreground">
        {data.length === 1 ? 'Hay 1 depósito de cierre' : `Hay ${data.length} depósitos de cierre`} esperando que
        confirmes lo que llegó.
      </p>
      <Link href={DEPOSITS_PATH} className="text-sm font-medium text-primary hover:underline">
        Ver depósitos
      </Link>
    </Card>
  );
}

function PendingOutflows() {
  const queryClient = useQueryClient();
  const { data = [], error } = useQuery({ queryKey: ['cash-outflows-pending'], queryFn: treasuryApi.pendingCashOutflows });
  const { sorted, sort, toggle } = useTableSort(data, OUTFLOW_SORT);
  const pagination = usePagination(sorted);
  const decide = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) => treasuryApi.decideCashOutflow(id, approve),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['cash-outflows-pending'] });
      await queryClient.invalidateQueries({ queryKey: ['cash-registers'] });
      await queryClient.invalidateQueries({ queryKey: ['cash-session'] });
    },
  });

  if (error) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        {apiErrorMessage(error, 'No se pudieron cargar los egresos pendientes')}
      </div>
    );
  }
  if (data.length === 0) return null;

  return (
    <Card className="overflow-hidden p-0">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">Egresos para aprobar</h2>
      </div>
      {decide.error && (
        <div role="alert" className="mx-4 mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(decide.error, 'No se pudo resolver el egreso')}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <tr>
              <SortableHeader label="Caja" sortKey="register" sort={sort} onSort={toggle} />
              <SortableHeader label="Tipo" sortKey="kind" sort={sort} onSort={toggle} />
              <SortableHeader label="Monto" sortKey="amount" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Motivo" sortKey="reason" sort={sort} onSort={toggle} />
              <SortableHeader label="Pedido por" sortKey="requestedBy" sort={sort} onSort={toggle} />
              <SortableHeader label="Fecha" sortKey="requestedAt" sort={sort} onSort={toggle} />
              <th className="px-4 py-3 text-right">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pagination.items.map((o) => (
              <tr key={o.id}>
                <td className="px-4 py-3 font-medium text-foreground">{o.account.name}</td>
                <td className="px-4 py-3 text-muted-foreground">{CASH_OUTFLOW_KIND_LABELS[o.kind]}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatAmount(o.amount, o.account.currency)}</td>
                <td className="px-4 py-3 text-muted-foreground">{o.reason}</td>
                <td className="px-4 py-3 text-muted-foreground">{personName(o.requestedBy)}</td>
                <td className="px-4 py-3 text-muted-foreground">{formatDateTime(o.requestedAt)}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ id: o.id, approve: false })}
                    >
                      Rechazar
                    </Button>
                    <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: o.id, approve: true })}>
                      Aprobar
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TablePagination {...pagination.controls} label="egresos" className="border-t border-border px-4 py-3" />
    </Card>
  );
}
