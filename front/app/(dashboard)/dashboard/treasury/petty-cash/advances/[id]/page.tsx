'use client';

import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi } from '@/lib/api/petty-cash';
import { useAuth } from '@/lib/auth-context';
import { usePermission } from '@/lib/permissions';
import { ADVANCE_STATUS_LABELS, advanceDifference, advanceSettleProblem, fundPath } from '@/lib/petty-cash';
import { AMOUNT_INPUT_CLASS, PETTY_CASH_PATH, currencyDecimals, formatAmount, formatDateTime, personName } from '@/lib/treasury';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ErrorNotice, ExpensesTable, LoadingRows, PageHeader } from '@/components/treasury/petty-cash/petty-cash-ui';

export default function PettyCashAdvancePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canApprove = usePermission('treasury:petty-cash:approve');
  const [returned, setReturned] = useState<number | null>(0);
  const [note, setNote] = useState('');

  const advance = useQuery({ queryKey: ['petty-cash-advance', id], queryFn: () => pettyCashApi.advance(id) });
  const fundId = advance.data?.fund.id;
  const fund = useQuery({
    queryKey: ['petty-cash-fund', fundId],
    queryFn: () => pettyCashApi.fund(fundId ?? ''),
    enabled: !!fundId,
  });

  const settle = useMutation({
    mutationFn: () => pettyCashApi.settleAdvance(id, { returnedAmount: returned ?? 0, note: note.trim() || undefined }),
    onSuccess: async () => {
      await Promise.all(
        [
          ['petty-cash-advance', id],
          ['petty-cash-fund', fundId],
          ['petty-cash-advances', fundId],
          ['petty-cash-expenses', fundId],
          ['petty-cash-funds'],
          ['petty-cash-open-advances'],
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
  });

  const back = fundId ? fundPath(fundId) : PETTY_CASH_PATH;
  if (advance.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Vale" backHref={back} />
        <LoadingRows />
      </div>
    );
  }
  if (advance.error || !advance.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Vale" backHref={back} />
        <ErrorNotice>{apiErrorMessage(advance.error, 'No se pudo cargar el vale')}</ErrorNotice>
      </div>
    );
  }

  const a = advance.data;
  const currency = fund.data?.currency ?? 'PYG';
  const isOpen = a.status === 'OPEN';
  const canOperate = !!fund.data && (fund.data.custodian.id === user?.id || canApprove);
  const pending = a.expenses.filter((e) => e.status === 'PENDING_APPROVAL').length;
  const diff = advanceDifference(a, returned);
  const problem = advanceSettleProblem(a, { returned, note, canApprove, pendingExpenses: pending });

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Vale: ${a.purpose}`}
        description={`${a.fund.name} · Recibió ${personName(a.recipient)} · ${a.overdue ? 'Vencido' : ADVANCE_STATUS_LABELS[a.status]}`}
        backHref={back}
        actions={
          isOpen && canOperate ? (
            <Button variant="outline" onClick={() => router.push(`${fundPath(a.fund.id)}/expenses/new?advance=${a.id}`)}>
              <Plus size={15} /> Agregar comprobante
            </Button>
          ) : undefined
        }
      />

      {a.overdue && <ErrorNotice>El vale venció el {formatDateTime(a.dueAt)} y todavía no se rindió.</ErrorNotice>}

      <Card className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
        <Info label="Entregado" value={formatAmount(a.amount, currency)} hint={formatDateTime(a.createdAt)} />
        <Info label="Comprobado" value={formatAmount(a.spent, currency)} />
        <Info label={isOpen ? 'Falta rendir' : 'Vuelto devuelto'} value={formatAmount(isOpen ? a.outstanding : (a.returnedAmount ?? 0), currency)} />
        <Info
          label={isOpen ? 'Vence' : 'Rendido'}
          value={formatDateTime(isOpen ? a.dueAt : a.settledAt)}
          hint={isOpen ? undefined : `por ${personName(a.settledBy)}`}
        />
        {!isOpen && a.difference && a.difference !== '0' && (
          <p className="text-sm text-destructive sm:col-span-2 lg:col-span-4">
            Faltaron {formatAmount(a.difference.replace('-', ''), currency)}: quedó como gasto en «Faltantes» para la próxima
            rendición.{a.settleNote ? ` Motivo: ${a.settleNote}` : ''}
          </p>
        )}
      </Card>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Comprobantes</h2>
        <ExpensesTable expenses={a.expenses} currency={currency} />
      </section>

      {isOpen && canOperate && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!problem) settle.mutate();
          }}
        >
          <Card className="grid gap-4 p-6 md:grid-cols-3">
            <h2 className="text-sm font-semibold text-foreground md:col-span-3">Rendir el vale</h2>
            <div className="space-y-1.5">
              <Label htmlFor="advance-returned">Vuelto que devolvió ({currency}) *</Label>
              <NumericInput id="advance-returned" className={AMOUNT_INPUT_CLASS} value={returned ?? 0} decimals={currencyDecimals(currency)} onChange={setReturned} />
              <p className="text-xs text-muted-foreground">Vuelve al efectivo de la caja.</p>
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-medium text-foreground">Diferencia</p>
              <p className={`pt-2 text-sm tabular-nums ${diff.isZero() ? 'text-muted-foreground' : 'text-destructive'}`} aria-live="polite">
                {returned === null ? '—' : diff.isZero() ? 'Coincide' : `${diff.isPositive() ? 'Sobran' : 'Faltan'} ${formatAmount(diff.abs(), currency)}`}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="advance-note">Observación {returned !== null && !diff.isZero() && '*'}</Label>
              <Textarea id="advance-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </Card>
          {(settle.error || (problem && returned !== null)) && (
            <ErrorNotice>{settle.error ? apiErrorMessage(settle.error, 'No se pudo rendir el vale') : problem}</ErrorNotice>
          )}
          <div className="flex justify-end">
            <Button type="submit" disabled={settle.isPending || problem !== null}>
              {settle.isPending ? 'Rindiendo...' : 'Rendir vale'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

function Info({ label, value, hint }: Readonly<{ label: string; value: string; hint?: string }>) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-base font-semibold tabular-nums text-foreground">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
