'use client';

import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi } from '@/lib/api/treasury';
import { money } from '@/lib/money';
import {
  AMOUNT_INPUT_CLASS,
  DEPOSITS_PATH,
  currencyDecimals,
  depositReceiptProblem,
  formatAmount,
  formatDateTime,
  personName,
} from '@/lib/treasury';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

export default function ConfirmCashDepositPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['cash-deposits', 'PENDING'], queryFn: () => treasuryApi.cashDeposits('PENDING') });
  const deposit = query.data?.find((d) => d.id === id) ?? null;
  const [received, setReceived] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const done = async () => {
    await Promise.all(
      [['cash-deposits'], ['treasury-accounts'], ['cash-registers'], ['cash-session']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
    router.push(DEPOSITS_PATH);
  };
  const confirm = useMutation({
    mutationFn: () =>
      treasuryApi.confirmCashDeposit(id, { receivedAmount: amount ?? undefined, note: note.trim() || undefined }),
    onSuccess: done,
  });
  const reject = useMutation({ mutationFn: () => treasuryApi.rejectCashDeposit(id, note.trim()), onSuccess: done });

  const back = () => router.push(DEPOSITS_PATH);
  const header = (
    <div className="flex items-center gap-3">
      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back} aria-label="Volver">
        <ArrowLeft size={18} />
      </Button>
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Confirmar depósito</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Contá lo que llegó. Al confirmar entra a la cuenta; si lo rechazás vuelve a la caja de la que salió.
        </p>
      </div>
    </div>
  );

  if (query.isLoading) {
    return (
      <div className="space-y-6">
        {header}
        <div className="h-48 animate-pulse rounded-lg bg-muted/30" />
      </div>
    );
  }
  if (query.error || !deposit) {
    return (
      <div className="space-y-6">
        {header}
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {query.error
            ? apiErrorMessage(query.error, 'No se pudo cargar el depósito')
            : 'Este depósito no existe o ya se resolvió.'}
        </div>
      </div>
    );
  }

  const amount = received ?? money(deposit.amount).toNumber();
  const problem = depositReceiptProblem(deposit.amount, amount, note);
  const gap = money(amount).minus(money(deposit.amount));
  const busy = confirm.isPending || reject.isPending;
  const error = confirm.error ?? reject.error;

  return (
    <div className="space-y-6">
      {header}
      <Card className="space-y-6 p-6">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">Caja</dt>
            <dd className="font-medium text-foreground">{deposit.fromAccount.name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Cuenta de destino</dt>
            <dd className="font-medium text-foreground">{deposit.toAccount.name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Monto enviado</dt>
            <dd className="font-medium tabular-nums text-foreground">{formatAmount(deposit.amount, deposit.currency)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Envió</dt>
            <dd className="text-foreground">{personName(deposit.sentBy)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Enviado</dt>
            <dd className="text-foreground">{formatDateTime(deposit.sentAt)}</dd>
          </div>
        </dl>

        <div className="grid gap-4 border-t border-border pt-6 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="deposit-received">Monto que llegó ({deposit.currency}) *</Label>
            <NumericInput
              id="deposit-received"
              className={AMOUNT_INPUT_CLASS}
              value={amount}
              decimals={currencyDecimals(deposit.currency)}
              onChange={setReceived}
            />
            {!gap.isZero() && (
              <p className="text-xs text-destructive">Diferencia: {formatAmount(gap, deposit.currency)}</p>
            )}
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="deposit-note">Observación</Label>
            <Textarea
              id="deposit-note"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Obligatoria si llegó otro monto o si lo rechazás"
            />
          </div>
        </div>

        {(error || problem) && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error ? apiErrorMessage(error, 'No se pudo resolver el depósito') : problem}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={back}>
            Cancelar
          </Button>
          <Button type="button" variant="outline" disabled={busy || !note.trim()} onClick={() => reject.mutate()}>
            Rechazar
          </Button>
          <Button type="button" disabled={busy || problem !== null} onClick={() => confirm.mutate()}>
            Confirmar
          </Button>
        </div>
      </Card>
    </div>
  );
}
