'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { branchesApi } from '@/lib/api/branches';
import type { EmploymentPeriod } from '@/lib/api/hr';
import { formatDatePY } from '@/lib/date';
import { CONTRACT_LABELS, PERIOD_SORT } from '@/lib/employment';
import { money } from '@/lib/money';
import { usePagination } from '@/lib/use-pagination';
import { useTableSort } from '@/lib/use-table-sort';

const formatPYG = (value: string) =>
  new Intl.NumberFormat('es-PY', { style: 'currency', currency: 'PYG', maximumFractionDigits: 0 }).format(
    money(value).toNumber(),
  );

/** Cada alta del empleado hasta su baja: el historial de un mismo legajo. */
export function EmploymentHistory({ periods }: Readonly<{ periods: EmploymentPeriod[] }>) {
  const { data: branches = [] } = useQuery({ queryKey: ['branches'], queryFn: branchesApi.listBranches });
  const branchName = useMemo(() => {
    const names = new Map(branches.map((b) => [b.id, b.name]));
    return (id: string | null) => (id && names.get(id)) || '—';
  }, [branches]);
  const accessors = useMemo(
    () => ({ ...PERIOD_SORT, branch: (p: EmploymentPeriod) => branchName(p.branchId) }),
    [branchName],
  );
  const { sorted, sort, toggle } = useTableSort(periods, accessors);
  const pagination = usePagination(sorted);

  return (
    <section className="rounded-xl border border-border bg-card" aria-labelledby="employment-history">
      <div className="px-6 pt-5 pb-3">
        <h2 id="employment-history" className="text-sm font-semibold text-foreground">
          Historial de empleo
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Cada ingreso con su baja. La antigüedad cuenta desde el último ingreso.
        </p>
      </div>
      {periods.length === 0 ? (
        <p className="px-6 pb-5 text-sm text-muted-foreground">Sin períodos registrados.</p>
      ) : (
        <div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-y border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Ingreso" sortKey="hireDate" sort={sort} onSort={toggle} />
                  <SortableHeader label="Baja" sortKey="terminationDate" sort={sort} onSort={toggle} />
                  <SortableHeader label="Cargo" sortKey="position" sort={sort} onSort={toggle} />
                  <SortableHeader label="Área" sortKey="area" sort={sort} onSort={toggle} />
                  <SortableHeader label="Sucursal" sortKey="branch" sort={sort} onSort={toggle} />
                  <SortableHeader label="Contrato" sortKey="contract" sort={sort} onSort={toggle} />
                  <SortableHeader label="Salario" sortKey="salary" sort={sort} onSort={toggle} align="right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((period) => (
                  <tr key={period.id}>
                    <td className="px-4 py-3 text-foreground">{formatDatePY(period.hireDate)}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {period.terminationDate ? formatDatePY(period.terminationDate) : 'En curso'}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{period.position?.name ?? '—'}</td>
                    <td className="px-4 py-3 text-muted-foreground">{period.area?.name ?? '—'}</td>
                    <td className="px-4 py-3 text-muted-foreground">{branchName(period.branchId)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{CONTRACT_LABELS[period.contractType]}</td>
                    <td className="px-4 py-3 text-right font-mono text-muted-foreground">{formatPYG(period.baseSalary)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="períodos" className="border-t border-border px-4 py-3" />
        </div>
      )}
    </section>
  );
}
