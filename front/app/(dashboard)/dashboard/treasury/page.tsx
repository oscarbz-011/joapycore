'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, Landmark, Plus, SlidersHorizontal } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type FinancialAccount } from '@/lib/api/treasury';
import { money } from '@/lib/money';
import { ACCOUNT_TYPE_LABELS, TREASURY_PATH, balancesByCurrency, formatAmount } from '@/lib/treasury';
import { usePermission } from '@/lib/permissions';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const ACCOUNT_SORT = {
  name: (a: FinancialAccount) => a.name,
  type: (a: FinancialAccount) => ACCOUNT_TYPE_LABELS[a.type],
  branch: (a: FinancialAccount) => a.branch?.name ?? '',
  currency: (a: FinancialAccount) => a.currency,
  balance: (a: FinancialAccount) => money(a.balance).toNumber(),
  status: (a: FinancialAccount) => (a.isActive ? 1 : 0),
};

export default function TreasuryAccountsPage() {
  const router = useRouter();
  const canManage = usePermission('treasury:manage');
  const canMove = usePermission('treasury:move');
  const { data: accounts = [], isLoading, error } = useQuery({
    queryKey: ['treasury-accounts'],
    queryFn: treasuryApi.listAccounts,
  });

  const { sorted, sort, toggle } = useTableSort(accounts, ACCOUNT_SORT);
  const pagination = usePagination(sorted);
  const totals = balancesByCurrency(accounts);
  const activeCount = accounts.filter((a) => a.isActive).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Cuentas de tesorería</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Cajas, bancos y demás lugares donde está la plata de la empresa, con su saldo al día.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canMove && activeCount >= 2 && (
            <Button variant="outline" onClick={() => router.push(`${TREASURY_PATH}/transfer`)}>
              <ArrowLeftRight size={15} /> Transferir
            </Button>
          )}
          {canMove && activeCount > 0 && (
            <Button variant="outline" onClick={() => router.push(`${TREASURY_PATH}/adjustment`)}>
              <SlidersHorizontal size={15} /> Ajustar saldo
            </Button>
          )}
          {canManage && (
            <Button onClick={() => router.push(`${TREASURY_PATH}/accounts/new`)}>
              <Plus size={15} /> Nueva cuenta
            </Button>
          )}
        </div>
      </div>

      {totals.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {totals.map((t) => (
            <Card key={t.currency} className="p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Total en {t.currency}</p>
              <p className={`mt-1 text-lg font-semibold tabular-nums ${t.balance.isNegative() ? 'text-destructive' : 'text-foreground'}`}>
                {formatAmount(t.balance, t.currency)}
              </p>
            </Card>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-muted/30" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(error, 'No se pudieron cargar las cuentas')}
        </div>
      ) : accounts.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Landmark size={32} className="mb-3 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">
            Todavía no hay cuentas. Mientras no las haya, los cobros y pagos no se pueden registrar.
          </p>
          {canManage && (
            <Link href={`${TREASURY_PATH}/accounts/new`} className="mt-3 text-sm font-medium text-primary hover:underline">
              Crear la primera
            </Link>
          )}
        </div>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Cuenta" sortKey="name" sort={sort} onSort={toggle} />
                  <SortableHeader label="Tipo" sortKey="type" sort={sort} onSort={toggle} />
                  <SortableHeader label="Sucursal" sortKey="branch" sort={sort} onSort={toggle} />
                  <SortableHeader label="Moneda" sortKey="currency" sort={sort} onSort={toggle} />
                  <SortableHeader label="Saldo" sortKey="balance" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((a) => (
                  <tr key={a.id} className="transition-colors hover:bg-muted/20">
                    <td className="px-4 py-3 font-medium">
                      <Link href={`${TREASURY_PATH}/accounts/${a.id}`} className="text-foreground hover:text-primary hover:underline">
                        {a.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{ACCOUNT_TYPE_LABELS[a.type]}</td>
                    <td className="px-4 py-3 text-muted-foreground">{a.branch?.name ?? 'Todas'}</td>
                    <td className="px-4 py-3 text-muted-foreground">{a.currency}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${money(a.balance).isNegative() ? 'text-destructive' : 'text-foreground'}`}>
                      {formatAmount(a.balance, a.currency)}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{a.isActive ? 'Activa' : 'Inactiva'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="cuentas" className="border-t border-border px-4 py-3" />
        </Card>
      )}
    </div>
  );
}
