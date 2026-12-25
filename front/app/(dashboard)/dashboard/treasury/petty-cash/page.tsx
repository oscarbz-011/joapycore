'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Plus, Wallet } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi, type PettyCashFund } from '@/lib/api/petty-cash';
import { money } from '@/lib/money';
import { usePermission } from '@/lib/permissions';
import { fundPath } from '@/lib/petty-cash';
import { PETTY_CASH_PATH, TREASURY_PATH, formatAmount, personName } from '@/lib/treasury';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  AdvancesTable,
  ErrorNotice,
  LoadingRows,
  PageHeader,
} from '@/components/treasury/petty-cash/petty-cash-ui';

const FUND_SORT = {
  name: (f: PettyCashFund) => f.name,
  branch: (f: PettyCashFund) => f.branch?.name ?? '',
  custodian: (f: PettyCashFund) => personName(f.custodian),
  fixed: (f: PettyCashFund) => money(f.fixedAmount).toNumber(),
  balance: (f: PettyCashFund) => money(f.balance).toNumber(),
  unreimbursed: (f: PettyCashFund) => money(f.unreimbursed).toNumber(),
  advances: (f: PettyCashFund) => money(f.advancesOutstanding).toNumber(),
  pending: (f: PettyCashFund) => f.pendingApprovalCount,
  status: (f: PettyCashFund) => (f.isActive ? 1 : 0),
};

export default function PettyCashPage() {
  const router = useRouter();
  const canManage = usePermission('treasury:manage');
  const canApprove = usePermission('treasury:petty-cash:approve');
  const canRead = usePermission('treasury:read');
  const settings = useQuery({ queryKey: ['petty-cash-settings'], queryFn: pettyCashApi.settings });
  const funds = useQuery({ queryKey: ['petty-cash-funds'], queryFn: pettyCashApi.funds });
  const approvals = useQuery({
    queryKey: ['petty-cash-approvals'],
    queryFn: pettyCashApi.approvals,
    enabled: canApprove,
  });
  const advances = useQuery({
    queryKey: ['petty-cash-open-advances'],
    queryFn: pettyCashApi.openAdvances,
    enabled: canApprove || canRead,
  });

  const rows = funds.data ?? [];
  const { sorted, sort, toggle } = useTableSort(rows, FUND_SORT);
  const pagination = usePagination(sorted);
  const enabled = settings.data?.enabled ?? false;
  const pendingCount = approvals.data?.length ?? 0;
  const overdue = (advances.data ?? []).filter((a) => a.overdue);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Caja chica"
        description="Fondos fijos para gastos menores: cada gasto lleva su comprobante y se repone al rendirlo."
        actions={
          <>
            {canApprove && (
              <Button variant="outline" onClick={() => router.push(`${PETTY_CASH_PATH}/approvals`)}>
                Por aprobar{pendingCount > 0 ? ` (${pendingCount})` : ''}
              </Button>
            )}
            {canManage && enabled && (
              <Button onClick={() => router.push(`${PETTY_CASH_PATH}/new`)}>
                <Plus size={15} /> Nueva caja chica
              </Button>
            )}
          </>
        }
      />

      {settings.data && !enabled && (
        <Card className="p-4 text-sm text-muted-foreground">
          La caja chica no está activada en esta empresa.
          {canManage && (
            <>
              {' '}
              <Link href={`${TREASURY_PATH}/settings`} className="font-medium text-primary hover:underline">
                Activala en Tesorería → Configuración
              </Link>
              .
            </>
          )}
        </Card>
      )}

      {overdue.length > 0 && (
        <ErrorNotice>
          {overdue.length === 1 ? 'Hay 1 vale vencido' : `Hay ${overdue.length} vales vencidos`} sin rendir. Quien lo
          recibió no puede llevarse otro hasta rendirlo.
        </ErrorNotice>
      )}

      {funds.isLoading ? (
        <LoadingRows />
      ) : funds.error ? (
        <ErrorNotice>{apiErrorMessage(funds.error, 'No se pudieron cargar las cajas chicas')}</ErrorNotice>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Wallet size={32} className="mb-3 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">
            {canManage ? 'Todavía no hay cajas chicas.' : 'No tenés ninguna caja chica a tu cargo.'}
          </p>
        </div>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Caja chica" sortKey="name" sort={sort} onSort={toggle} />
                  <SortableHeader label="Sucursal" sortKey="branch" sort={sort} onSort={toggle} />
                  <SortableHeader label="Responsable" sortKey="custodian" sort={sort} onSort={toggle} />
                  <SortableHeader label="Fondo fijo" sortKey="fixed" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Efectivo" sortKey="balance" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Sin reponer" sortKey="unreimbursed" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="En vales" sortKey="advances" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Por aprobar" sortKey="pending" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((f) => (
                  <tr key={f.id} className="transition-colors hover:bg-muted/20">
                    <td className="px-4 py-3 font-medium">
                      <Link href={fundPath(f.id)} className="text-foreground hover:text-primary hover:underline">
                        {f.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{f.branch?.name ?? 'Todas'}</td>
                    <td className="px-4 py-3 text-muted-foreground">{personName(f.custodian)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatAmount(f.fixedAmount, f.currency)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatAmount(f.balance, f.currency)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatAmount(f.unreimbursed, f.currency)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatAmount(f.advancesOutstanding, f.currency)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{f.pendingApprovalCount}</td>
                    <td className="px-4 py-3 text-muted-foreground">{f.isActive ? 'Activa' : 'Dada de baja'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="cajas chicas" className="border-t border-border px-4 py-3" />
        </Card>
      )}

      {(advances.data?.length ?? 0) > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Vales abiertos</h2>
          <AdvancesTable advances={advances.data ?? []} currency={rows[0]?.currency ?? 'PYG'} showFund />
        </section>
      )}
    </div>
  );
}
