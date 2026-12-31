'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, UserCog } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type CashRegister, type Cashier } from '@/lib/api/treasury';
import { usePermission } from '@/lib/permissions';
import { CASH_PATH, formatDateTime, personName } from '@/lib/treasury';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

const SORT = {
  name: (c: Cashier) => personName(c),
  branch: (c: Cashier) => c.branch?.name ?? '',
  register: (c: Cashier) => c.assignment?.account.name ?? '',
  assignedBy: (c: Cashier) => personName(c.assignment?.assignedBy),
  assignedAt: (c: Cashier) => c.assignment?.assignedAt ?? '',
  status: (c: Cashier) => (c.openSession ? 1 : 0),
};

export default function CashiersPage() {
  const router = useRouter();
  const canAssign = usePermission('treasury:cash:assign');
  const cashiersQuery = useQuery({ queryKey: ['cashiers'], queryFn: treasuryApi.cashiers, enabled: canAssign });
  const registersQuery = useQuery({ queryKey: ['cash-registers'], queryFn: treasuryApi.cashRegisters });
  const cashiers = cashiersQuery.data ?? [];
  const { sorted, sort, toggle } = useTableSort(cashiers, SORT);
  const pagination = usePagination(sorted);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => router.push(CASH_PATH)} aria-label="Volver">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-xl font-semibold text-foreground">Cajeros</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Cada cajero abre solo la caja que tiene asignada. Una caja puede tener varios cajeros, por turnos. Para
            cambiarle la caja a alguien, primero tiene que cerrar la suya.
          </p>
        </div>
      </div>

      {!canAssign ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          No tenés permiso para asignar cajas.
        </div>
      ) : cashiersQuery.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-muted/30" />
          ))}
        </div>
      ) : cashiersQuery.error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(cashiersQuery.error, 'No se pudieron cargar los cajeros')}
        </div>
      ) : cashiers.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <UserCog size={32} className="mb-3 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">
            No hay usuarios que puedan operar una caja. Dales el permiso de caja en Usuarios → Roles.
          </p>
        </div>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Cajero" sortKey="name" sort={sort} onSort={toggle} />
                  <SortableHeader label="Sucursal" sortKey="branch" sort={sort} onSort={toggle} />
                  <SortableHeader label="Caja asignada" sortKey="register" sort={sort} onSort={toggle} />
                  <SortableHeader label="Asignada por" sortKey="assignedBy" sort={sort} onSort={toggle} />
                  <SortableHeader label="Desde" sortKey="assignedAt" sort={sort} onSort={toggle} />
                  <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
                  <th className="px-4 py-3 text-right">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((c) => (
                  <CashierRow key={c.id} cashier={c} registers={registersQuery.data ?? []} />
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="cajeros" className="border-t border-border px-4 py-3" />
        </Card>
      )}
    </div>
  );
}

function CashierRow({ cashier, registers }: { cashier: Cashier; registers: CashRegister[] }) {
  const queryClient = useQueryClient();
  const current = cashier.assignment?.account.id ?? null;
  const [picked, setPicked] = useState<string | null>(current);
  const [error, setError] = useState('');
  const locked = cashier.openSession !== null;
  const pickedName = registers.find((r) => r.id === picked)?.name ?? cashier.assignment?.account.name;

  const refresh = async () => {
    setError('');
    await queryClient.invalidateQueries({ queryKey: ['cashiers'] });
    await queryClient.invalidateQueries({ queryKey: ['cash-registers'] });
  };
  const assign = useMutation({
    mutationFn: (accountId: string) => treasuryApi.assignCashier(cashier.id, accountId),
    onSuccess: refresh,
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo asignar la caja')),
  });
  const unassign = useMutation({
    mutationFn: () => treasuryApi.unassignCashier(cashier.id),
    onSuccess: async () => {
      setPicked(null);
      await refresh();
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo quitar la caja')),
  });
  const busy = assign.isPending || unassign.isPending;

  return (
    <tr className="align-top transition-colors hover:bg-muted/20">
      <td className="px-4 py-3 font-medium text-foreground">{personName(cashier)}</td>
      <td className="px-4 py-3 text-muted-foreground">{cashier.branch?.name ?? '—'}</td>
      <td className="px-4 py-3">
        <Select value={picked ?? ''} onValueChange={(v) => setPicked(v || null)} disabled={locked || busy}>
          <SelectTrigger className="w-56" aria-label={`Caja de ${personName(cashier)}`}>
            <span className="flex-1 truncate text-left text-sm">{pickedName ?? 'Sin caja'}</span>
          </SelectTrigger>
          <SelectContent>
            {registers.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.branch ? `${r.name} · ${r.branch.name}` : r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {error && (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {error}
          </p>
        )}
      </td>
      <td className="px-4 py-3 text-muted-foreground">{personName(cashier.assignment?.assignedBy)}</td>
      <td className="px-4 py-3 text-muted-foreground">
        {cashier.assignment ? formatDateTime(cashier.assignment.assignedAt) : '—'}
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        {cashier.openSession ? `Abrió ${cashier.openSession.account.name}` : 'Sin caja abierta'}
      </td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-2">
          {current && (
            <Button size="sm" variant="outline" disabled={locked || busy} onClick={() => unassign.mutate()}>
              Quitar
            </Button>
          )}
          <Button
            size="sm"
            disabled={locked || busy || !picked || picked === current}
            onClick={() => picked && assign.mutate(picked)}
          >
            Guardar
          </Button>
        </div>
      </td>
    </tr>
  );
}
