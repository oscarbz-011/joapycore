'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type CashOutflowKind } from '@/lib/api/treasury';
import { usePermission } from '@/lib/permissions';
import {
  AMOUNT_INPUT_CLASS,
  CASH_OUTFLOW_KIND_LABELS,
  CASH_PATH,
  currencyDecimals,
  formatAmount,
  outflowProblem,
} from '@/lib/treasury';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

const KINDS: CashOutflowKind[] = ['WITHDRAWAL', 'EXPENSE'];

export default function CashOutflowPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = () => router.push(`${CASH_PATH}/sessions/${id}`);
  const canApprove = usePermission('treasury:cash:approve');
  const [kind, setKind] = useState<CashOutflowKind>('WITHDRAWAL');
  const [amount, setAmount] = useState(0);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const sessionQuery = useQuery({ queryKey: ['cash-session', id], queryFn: () => treasuryApi.cashSession(id) });
  const settingsQuery = useQuery({ queryKey: ['cash-settings'], queryFn: treasuryApi.cashSettings });
  const session = sessionQuery.data;
  const currency = session?.account.currency ?? '';
  const needsApproval = settingsQuery.data?.cashOutflowMode === 'APPROVAL' && !canApprove;

  const register = useMutation({
    mutationFn: () => treasuryApi.registerCashOutflow(id, { kind, amount, reason: reason.trim() }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['cash-session', id] });
      await queryClient.invalidateQueries({ queryKey: ['cash-registers'] });
      await queryClient.invalidateQueries({ queryKey: ['cash-outflows-pending'] });
      back();
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo registrar el egreso')),
  });

  const problem = outflowProblem({ amount, reason }, session?.expected);

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back} aria-label="Volver">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Registrar egreso</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {session ? `${session.account.name} · disponible ${formatAmount(session.expected, currency)}. ` : ''}
            {needsApproval
              ? 'El efectivo sale cuando un supervisor lo aprueba.'
              : 'El efectivo sale de la caja en el momento.'}
          </p>
        </div>
      </div>

      {(sessionQuery.error || settingsQuery.error) && (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(sessionQuery.error ?? settingsQuery.error, 'No se pudo cargar la caja')}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          register.mutate();
        }}
      >
        <Card className="space-y-4 p-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Tipo *</Label>
              <Select value={kind} onValueChange={(v) => v && setKind(v as CashOutflowKind)}>
                <SelectTrigger className="w-full" aria-label="Tipo de egreso">
                  <span className="flex-1 truncate text-left text-sm">{CASH_OUTFLOW_KIND_LABELS[kind]}</span>
                </SelectTrigger>
                <SelectContent>
                  {KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {CASH_OUTFLOW_KIND_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="outflow-amount">Monto {currency && `(${currency})`} *</Label>
              <NumericInput
                id="outflow-amount"
                className={AMOUNT_INPUT_CLASS}
                value={amount}
                decimals={currencyDecimals(currency)}
                onChange={setAmount}
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="outflow-reason">Motivo *</Label>
              <Textarea
                id="outflow-reason"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={kind === 'WITHDRAWAL' ? 'Retiro para depositar en el banco' : 'Compra de artículos de limpieza'}
              />
            </div>
          </div>

          {(error || (problem && amount > 0)) && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error || problem}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={back}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!session || register.isPending || problem !== null}>
              {register.isPending ? 'Registrando…' : needsApproval ? 'Pedir aprobación' : 'Registrar egreso'}
            </Button>
          </div>
        </Card>
      </form>
    </div>
  );
}
