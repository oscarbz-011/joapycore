'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi } from '@/lib/api/petty-cash';
import { useAuth } from '@/lib/auth-context';
import { fundPath } from '@/lib/petty-cash';
import { PETTY_CASH_PATH } from '@/lib/treasury';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyNotice, ErrorNotice, ExpensesTable, LoadingRows, PageHeader } from '@/components/treasury/petty-cash/petty-cash-ui';

export default function PettyCashApprovalsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const approvals = useQuery({ queryKey: ['petty-cash-approvals'], queryFn: pettyCashApi.approvals });
  const funds = useQuery({ queryKey: ['petty-cash-funds'], queryFn: pettyCashApi.funds });

  const refresh = async (fundId: string) => {
    setRejecting(null);
    setReason('');
    await Promise.all(
      [['petty-cash-approvals'], ['petty-cash-funds'], ['petty-cash-fund', fundId], ['petty-cash-expenses', fundId]].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );
  };
  const approve = useMutation({
    mutationFn: (expense: { id: string; fundId: string }) => pettyCashApi.approveExpense(expense.id),
    onSuccess: (e) => refresh(e.fundId),
  });
  const reject = useMutation({
    mutationFn: (expense: { id: string; fundId: string }) => pettyCashApi.rejectExpense(expense.id, reason.trim()),
    onSuccess: (e) => refresh(e.fundId),
  });

  const rows = approvals.data ?? [];
  const byFund = new Map((funds.data ?? []).map((f) => [f.id, f]));
  const groups = [...new Set(rows.map((e) => e.fundId))];
  const busy = approve.isPending || reject.isPending;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gastos por aprobar"
        description="Gastos sin comprobante o que superan el tope. Al aprobarlos salen de la caja chica; rechazados, no se descuentan."
        backHref={PETTY_CASH_PATH}
      />
      {(approve.error || reject.error) && (
        <ErrorNotice>{apiErrorMessage(approve.error ?? reject.error, 'No se pudo resolver el gasto')}</ErrorNotice>
      )}
      {approvals.isLoading ? (
        <LoadingRows />
      ) : approvals.error ? (
        <ErrorNotice>{apiErrorMessage(approvals.error, 'No se pudieron cargar los gastos')}</ErrorNotice>
      ) : rows.length === 0 ? (
        <EmptyNotice>No hay gastos esperando aprobación.</EmptyNotice>
      ) : (
        groups.map((fundId) => {
          const fund = byFund.get(fundId);
          return (
            <section key={fundId} className="space-y-3">
              <h2 className="text-sm font-semibold text-foreground">
                <Link href={fundPath(fundId)} className="hover:text-primary hover:underline">
                  {fund?.name ?? 'Caja chica'}
                </Link>
              </h2>
              <ExpensesTable
                expenses={rows.filter((e) => e.fundId === fundId)}
                currency={fund?.currency ?? 'PYG'}
                actionLabel="Decisión"
                action={(e) =>
                  e.createdBy?.id === user?.id ? (
                    <span className="text-xs text-muted-foreground">Lo aprueba otra persona</span>
                  ) : rejecting === e.id ? (
                    <div className="flex min-w-64 items-center gap-2">
                      <Input aria-label="Motivo del rechazo" placeholder="Motivo *" value={reason} maxLength={300} onChange={(ev) => setReason(ev.target.value)} />
                      <Button size="sm" variant="destructive" disabled={busy || !reason.trim()} onClick={() => reject.mutate(e)}>
                        Rechazar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRejecting(null)}>
                        Cancelar
                      </Button>
                    </div>
                  ) : (
                    <div className="flex justify-end gap-1">
                      <Button size="sm" disabled={busy} onClick={() => approve.mutate(e)}>
                        Aprobar
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setRejecting(e.id);
                          setReason('');
                        }}
                      >
                        Rechazar
                      </Button>
                    </div>
                  )
                }
              />
            </section>
          );
        })
      )}
    </div>
  );
}
