'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { pettyCashApi, type PettyCashAdvance, type PettyCashExpense } from '@/lib/api/petty-cash';
import { formatDatePY } from '@/lib/date';
import { money } from '@/lib/money';
import {
  ADVANCE_STATUS_LABELS,
  EXPENSE_STATUS_LABELS,
  RECEIPT_TYPE_LABELS,
  advancePath,
} from '@/lib/petty-cash';
import { formatAmount, formatDateTime, personName } from '@/lib/treasury';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export function PageHeader({
  title,
  description,
  backHref,
  actions,
}: Readonly<{ title: string; description?: ReactNode; backHref?: string; actions?: ReactNode }>) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-start gap-3">
        {backHref && (
          <Button
            variant="ghost"
            size="icon"
            className="mt-0.5 h-8 w-8"
            onClick={() => router.push(backHref)}
            aria-label="Volver"
          >
            <ArrowLeft size={18} />
          </Button>
        )}
        <div>
          <h1 className="text-xl font-semibold text-foreground">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function ErrorNotice({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
      {children}
    </div>
  );
}

export function LoadingRows({ rows = 3 }: Readonly<{ rows?: number }>) {
  return (
    <div className="space-y-2" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-lg bg-muted/30" />
      ))}
    </div>
  );
}

export function EmptyNotice({ children }: Readonly<{ children: ReactNode }>) {
  return <p className="py-10 text-center text-sm text-muted-foreground">{children}</p>;
}

/** Abre la foto del comprobante en otra pestaña. */
export function ReceiptButton({ expenseId }: Readonly<{ expenseId: string }>) {
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const open = async () => {
    setLoading(true);
    setFailed(false);
    const tab = window.open('', '_blank');
    try {
      const blob = await pettyCashApi.receipt(expenseId);
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      tab?.close();
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };
  return (
    <Button type="button" size="sm" variant="ghost" disabled={loading} onClick={open} aria-label="Ver la foto del comprobante">
      {failed ? 'No se pudo abrir' : loading ? 'Abriendo...' : 'Ver'}
    </Button>
  );
}

const EXPENSE_SORT = {
  date: (e: PettyCashExpense) => e.date,
  category: (e: PettyCashExpense) => e.category.name,
  description: (e: PettyCashExpense) => e.description,
  supplier: (e: PettyCashExpense) => e.supplierName ?? '',
  receipt: (e: PettyCashExpense) => RECEIPT_TYPE_LABELS[e.receiptType],
  number: (e: PettyCashExpense) => e.receiptNumber ?? '',
  amount: (e: PettyCashExpense) => money(e.amount).toNumber(),
  status: (e: PettyCashExpense) => EXPENSE_STATUS_LABELS[e.status],
  createdBy: (e: PettyCashExpense) => personName(e.createdBy),
};

/** Gastos de una caja chica, un vale o una rendición; `action` agrega una columna al final. */
export function ExpensesTable({
  expenses,
  currency,
  action,
  actionLabel = 'Acción',
}: Readonly<{
  expenses: PettyCashExpense[];
  currency: string;
  action?: (expense: PettyCashExpense) => ReactNode;
  actionLabel?: string;
}>) {
  const { sorted, sort, toggle } = useTableSort(expenses, EXPENSE_SORT);
  const pagination = usePagination(sorted);
  if (expenses.length === 0) return <EmptyNotice>No hay gastos.</EmptyNotice>;
  return (
    <Card className="overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <tr>
              <SortableHeader label="Fecha" sortKey="date" sort={sort} onSort={toggle} />
              <SortableHeader label="Categoría" sortKey="category" sort={sort} onSort={toggle} />
              <SortableHeader label="Descripción" sortKey="description" sort={sort} onSort={toggle} />
              <SortableHeader label="Proveedor" sortKey="supplier" sort={sort} onSort={toggle} />
              <SortableHeader label="Comprobante" sortKey="receipt" sort={sort} onSort={toggle} />
              <SortableHeader label="Número" sortKey="number" sort={sort} onSort={toggle} />
              <SortableHeader label="Monto" sortKey="amount" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
              <SortableHeader label="Cargado por" sortKey="createdBy" sort={sort} onSort={toggle} />
              <th className="px-4 py-3 text-left">Foto</th>
              {action && <th className="px-4 py-3 text-right">{actionLabel}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pagination.items.map((e) => (
              <tr key={e.id} className="align-top transition-colors hover:bg-muted/20">
                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDatePY(e.date)}</td>
                <td className="px-4 py-3 text-muted-foreground">{e.category.name}</td>
                <td className="px-4 py-3 text-foreground">{e.description}</td>
                <td className="px-4 py-3 text-muted-foreground">{e.supplierName ?? '—'}</td>
                <td className="px-4 py-3 text-muted-foreground">{RECEIPT_TYPE_LABELS[e.receiptType]}</td>
                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{e.receiptNumber ?? '—'}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-foreground">
                  {formatAmount(e.amount, currency)}
                </td>
                <td className="px-4 py-3 text-muted-foreground">{EXPENSE_STATUS_LABELS[e.status]}</td>
                <td className="px-4 py-3 text-muted-foreground">{personName(e.createdBy)}</td>
                <td className="px-4 py-3">{e.receiptFileId ? <ReceiptButton expenseId={e.id} /> : <span className="text-muted-foreground">—</span>}</td>
                {action && <td className="px-4 py-3 text-right">{action(e)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TablePagination {...pagination.controls} label="gastos" className="border-t border-border px-4 py-3" />
    </Card>
  );
}

const ADVANCE_SORT = {
  createdAt: (a: PettyCashAdvance) => a.createdAt,
  fund: (a: PettyCashAdvance) => a.fund.name,
  recipient: (a: PettyCashAdvance) => personName(a.recipient),
  purpose: (a: PettyCashAdvance) => a.purpose,
  amount: (a: PettyCashAdvance) => money(a.amount).toNumber(),
  spent: (a: PettyCashAdvance) => money(a.spent).toNumber(),
  outstanding: (a: PettyCashAdvance) => money(a.outstanding).toNumber(),
  dueAt: (a: PettyCashAdvance) => a.dueAt,
  status: (a: PettyCashAdvance) => (a.overdue ? 'Vencido' : ADVANCE_STATUS_LABELS[a.status]),
};

export function AdvancesTable({
  advances,
  currency,
  showFund = false,
}: Readonly<{ advances: PettyCashAdvance[]; currency: string; showFund?: boolean }>) {
  const { sorted, sort, toggle } = useTableSort(advances, ADVANCE_SORT);
  const pagination = usePagination(sorted);
  if (advances.length === 0) return <EmptyNotice>No hay vales.</EmptyNotice>;
  return (
    <Card className="overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <tr>
              <SortableHeader label="Entregado" sortKey="createdAt" sort={sort} onSort={toggle} />
              {showFund && <SortableHeader label="Caja chica" sortKey="fund" sort={sort} onSort={toggle} />}
              <SortableHeader label="Recibió" sortKey="recipient" sort={sort} onSort={toggle} />
              <SortableHeader label="Para qué" sortKey="purpose" sort={sort} onSort={toggle} />
              <SortableHeader label="Monto" sortKey="amount" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Comprobado" sortKey="spent" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Falta rendir" sortKey="outstanding" sort={sort} onSort={toggle} align="right" />
              <SortableHeader label="Vence" sortKey="dueAt" sort={sort} onSort={toggle} />
              <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pagination.items.map((a) => (
              <tr key={a.id} className="transition-colors hover:bg-muted/20">
                <td className="whitespace-nowrap px-4 py-3">
                  <Link href={advancePath(a.id)} className="text-foreground hover:text-primary hover:underline">
                    {formatDateTime(a.createdAt)}
                  </Link>
                </td>
                {showFund && <td className="px-4 py-3 text-muted-foreground">{a.fund.name}</td>}
                <td className="px-4 py-3 text-muted-foreground">{personName(a.recipient)}</td>
                <td className="px-4 py-3 text-foreground">{a.purpose}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatAmount(a.amount, currency)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatAmount(a.spent, currency)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatAmount(a.outstanding, currency)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDateTime(a.dueAt)}</td>
                <td className={`px-4 py-3 ${a.overdue ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>
                  {a.overdue ? 'Vencido' : ADVANCE_STATUS_LABELS[a.status]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TablePagination {...pagination.controls} label="vales" className="border-t border-border px-4 py-3" />
    </Card>
  );
}
