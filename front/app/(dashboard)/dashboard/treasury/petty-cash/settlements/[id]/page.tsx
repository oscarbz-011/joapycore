'use client';

import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi } from '@/lib/api/petty-cash';
import { useAuth } from '@/lib/auth-context';
import { usePermission } from '@/lib/permissions';
import { SETTLEMENT_STATUS_LABELS, fundPath, reviewSummary, type ReviewDecision } from '@/lib/petty-cash';
import { PETTY_CASH_PATH, formatAmount, formatDateTime, personName } from '@/lib/treasury';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ErrorNotice, ExpensesTable, LoadingRows, PageHeader } from '@/components/treasury/petty-cash/petty-cash-ui';

export default function PettyCashSettlementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canApprove = usePermission('treasury:petty-cash:approve');
  const [decisions, setDecisions] = useState<Record<string, ReviewDecision | undefined>>({});
  const [fromAccountId, setFromAccountId] = useState('');
  const [note, setNote] = useState('');

  const settlement = useQuery({ queryKey: ['petty-cash-settlement', id], queryFn: () => pettyCashApi.settlement(id) });
  const fundId = settlement.data?.fund.id;
  const fund = useQuery({
    queryKey: ['petty-cash-fund', fundId],
    queryFn: () => pettyCashApi.fund(fundId ?? ''),
    enabled: !!fundId,
  });
  const reviewing = !!settlement.data && settlement.data.status === 'SUBMITTED' && canApprove && settlement.data.submittedBy?.id !== user?.id;
  const sources = useQuery({
    queryKey: ['petty-cash-sources', fundId],
    queryFn: () => pettyCashApi.sources(fundId ?? ''),
    enabled: !!fundId && reviewing,
  });

  const review = useMutation({
    mutationFn: () =>
      pettyCashApi.reviewSettlement(id, {
        decisions: (settlement.data?.expenses ?? []).map((e) => ({
          expenseId: e.id,
          accept: decisions[e.id]?.accept ?? false,
          note: decisions[e.id]?.note.trim() || undefined,
        })),
        fromAccountId: fromAccountId || undefined,
        note: note.trim() || undefined,
      }),
    onSuccess: async () => {
      await Promise.all(
        [
          ['petty-cash-settlement', id],
          ['petty-cash-settlements', fundId],
          ['petty-cash-fund', fundId],
          ['petty-cash-expenses', fundId],
          ['petty-cash-funds'],
          ['treasury-accounts'],
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
  });

  const back = fundId ? fundPath(fundId) : PETTY_CASH_PATH;
  if (settlement.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Rendición" backHref={back} />
        <LoadingRows />
      </div>
    );
  }
  if (settlement.error || !settlement.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Rendición" backHref={back} />
        <ErrorNotice>{apiErrorMessage(settlement.error, 'No se pudo cargar la rendición')}</ErrorNotice>
      </div>
    );
  }

  const s = settlement.data;
  const currency = fund.data?.currency ?? 'PYG';
  const summary = reviewSummary(s.expenses, decisions, fromAccountId);
  const source = (sources.data ?? []).find((a) => a.id === fromAccountId) ?? null;
  const decide = (expenseId: string, accept: boolean) =>
    setDecisions((d) => ({ ...d, [expenseId]: { accept, note: d[expenseId]?.note ?? '' } }));
  const acceptAll = () =>
    setDecisions(Object.fromEntries(s.expenses.map((e) => [e.id, { accept: true, note: '' }])));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Rendición ${s.number} · ${s.fund.name}`}
        description={`Presentada el ${formatDateTime(s.submittedAt)} por ${personName(s.submittedBy)} · ${SETTLEMENT_STATUS_LABELS[s.status]}`}
        backHref={back}
      />

      <Card className="grid gap-4 p-6 sm:grid-cols-3">
        <Total label="Total rendido" value={formatAmount(s.total, currency)} />
        <Total label="Repuesto" value={s.acceptedTotal ? formatAmount(s.acceptedTotal, currency) : reviewing ? formatAmount(summary.accepted, currency) : '—'} />
        <Total label="Rechazado" value={s.refusedTotal ? formatAmount(s.refusedTotal, currency) : reviewing ? formatAmount(summary.refused, currency) : '—'} />
        {s.status === 'REVIEWED' && (
          <p className="text-sm text-muted-foreground sm:col-span-3">
            Revisó {personName(s.reviewedBy)} el {formatDateTime(s.reviewedAt)}.{s.reviewNote ? ` ${s.reviewNote}` : ''} Lo rechazado lo
            devuelve el responsable a la caja.
          </p>
        )}
        {s.status === 'SUBMITTED' && !reviewing && (
          <p className="text-sm text-muted-foreground sm:col-span-3">
            {s.submittedBy?.id === user?.id && canApprove
              ? 'La revisa otra persona que apruebe la caja chica, no quien la presentó.'
              : 'Espera la revisión de quien aprueba la caja chica.'}
          </p>
        )}
      </Card>

      {reviewing ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!summary.problem) review.mutate();
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">Comprobantes</h2>
            <Button type="button" size="sm" variant="outline" onClick={acceptAll}>
              Aceptar todos
            </Button>
          </div>
          <ExpensesTable
            expenses={s.expenses}
            currency={currency}
            actionLabel="Decisión"
            action={(e) => {
              const d = decisions[e.id];
              return (
                <div className="flex min-w-56 flex-col items-end gap-2">
                  <div className="flex gap-1" role="group" aria-label={`Decisión sobre ${e.description}`}>
                    <Button type="button" size="sm" variant={d?.accept === true ? 'default' : 'outline'} aria-pressed={d?.accept === true} onClick={() => decide(e.id, true)}>
                      Aceptar
                    </Button>
                    <Button type="button" size="sm" variant={d?.accept === false ? 'destructive' : 'outline'} aria-pressed={d?.accept === false} onClick={() => decide(e.id, false)}>
                      Rechazar
                    </Button>
                  </div>
                  {d?.accept === false && (
                    <Input
                      aria-label="Motivo del rechazo"
                      placeholder="Motivo *"
                      value={d.note}
                      maxLength={300}
                      onChange={(ev) => setDecisions((all) => ({ ...all, [e.id]: { accept: false, note: ev.target.value } }))}
                    />
                  )}
                </div>
              );
            }}
          />
          <Card className="grid gap-4 p-6 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="settlement-source">Se repone desde {summary.accepted.gt(0) && '*'}</Label>
              <Select value={fromAccountId} onValueChange={(v) => setFromAccountId(v ?? '')}>
                <SelectTrigger id="settlement-source" className="w-full" aria-label="Cuenta de origen" disabled={sources.isLoading}>
                  <span className="flex-1 truncate text-left text-sm">{source?.name ?? 'Elegir cuenta'}</span>
                </SelectTrigger>
                <SelectContent>
                  {(sources.data ?? []).map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                      {a.branch ? ` · ${a.branch.name}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Sale {formatAmount(summary.accepted, currency)} de esta cuenta y vuelve a la caja chica.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settlement-note">Observación</Label>
              <Textarea id="settlement-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </Card>
          {(review.error || (summary.problem && Object.keys(decisions).length > 0)) && (
            <ErrorNotice>{review.error ? apiErrorMessage(review.error, 'No se pudo revisar la rendición') : summary.problem}</ErrorNotice>
          )}
          <div className="flex justify-end">
            <Button type="submit" disabled={review.isPending || summary.problem !== null}>
              {review.isPending ? 'Guardando...' : 'Cerrar la revisión'}
            </Button>
          </div>
        </form>
      ) : (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Comprobantes</h2>
          <ExpensesTable expenses={s.expenses} currency={currency} />
        </section>
      )}
    </div>
  );
}

function Total({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
}
