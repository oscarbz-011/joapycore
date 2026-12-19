'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type TreasuryDirection } from '@/lib/api/treasury';
import { todayISODate } from '@/lib/date';
import { money } from '@/lib/money';
import { AMOUNT_INPUT_CLASS, DIRECTION_LABELS, TREASURY_PATH, currencyDecimals, formatAmount, accountLabel } from '@/lib/treasury';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

const DIRECTIONS: TreasuryDirection[] = ['IN', 'OUT'];

export default function TreasuryAdjustmentPage() {
  return (
    <Suspense fallback={null}>
      <AdjustmentForm />
    </Suspense>
  );
}

function AdjustmentForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = () => router.push(TREASURY_PATH);
  const [accountId, setAccountId] = useState<string | null>(useSearchParams().get('account'));
  const [direction, setDirection] = useState<TreasuryDirection>('IN');
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(todayISODate());
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const accountsQuery = useQuery({ queryKey: ['treasury-accounts'], queryFn: treasuryApi.listAccounts });
  const accounts = (accountsQuery.data ?? []).filter((a) => a.isActive);
  const account = accounts.find((a) => a.id === accountId);

  const adjust = useMutation({
    mutationFn: () => treasuryApi.adjust({ accountId: accountId!, direction, amount, date, reason: reason.trim() }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['treasury-accounts'] });
      await queryClient.invalidateQueries({ queryKey: ['treasury-account'] });
      await queryClient.invalidateQueries({ queryKey: ['treasury-movements'] });
      back();
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo registrar el ajuste')),
  });

  const after = account
    ? money(account.balance)[direction === 'IN' ? 'plus' : 'minus'](amount)
    : null;
  const problem = !account
    ? 'Elegí la cuenta'
    : amount <= 0
      ? 'Indicá el monto del ajuste'
      : !date
        ? 'Elegí la fecha'
        : reason.trim().length < 3
          ? 'Explicá por qué se ajusta'
          : null;

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back} aria-label="Volver">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Ajustar saldo</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Para corregir diferencias de arqueo, comisiones o intereses bancarios. Queda registrado quién lo hizo y por qué.
          </p>
        </div>
      </div>

      {accountsQuery.error && (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(accountsQuery.error, 'No se pudieron cargar las cuentas')}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          adjust.mutate();
        }}
      >
        <Card className="space-y-4 p-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Cuenta *</Label>
              <Select value={accountId ?? ''} onValueChange={(v) => setAccountId(v || null)}>
                <SelectTrigger className="w-full" aria-label="Cuenta" disabled={accountsQuery.isLoading}>
                  <span className="flex-1 truncate text-left text-sm">
                    {account ? `${accountLabel(account)} · ${formatAmount(account.balance, account.currency)}` : 'Elegir cuenta'}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {accountLabel(a)} · {formatAmount(a.balance, a.currency)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Tipo *</Label>
              <Select value={direction} onValueChange={(v) => v && setDirection(v as TreasuryDirection)}>
                <SelectTrigger className="w-full" aria-label="Tipo de ajuste">
                  <span className="flex-1 truncate text-left text-sm">{DIRECTION_LABELS[direction]}</span>
                </SelectTrigger>
                <SelectContent>
                  {DIRECTIONS.map((d) => (
                    <SelectItem key={d} value={d}>
                      {DIRECTION_LABELS[d]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adjustment-amount">Monto {account && `(${account.currency})`} *</Label>
              <NumericInput
                id="adjustment-amount"
                className={AMOUNT_INPUT_CLASS}
                value={amount}
                decimals={currencyDecimals(account?.currency ?? '')}
                onChange={setAmount}
              />
              {account && after && amount > 0 && (
                <p className="text-xs text-muted-foreground">Saldo después del ajuste: {formatAmount(after, account.currency)}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adjustment-date">Fecha *</Label>
              <DatePicker id="adjustment-date" value={date} onChange={setDate} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="adjustment-reason">Motivo *</Label>
              <Textarea
                id="adjustment-reason"
                rows={3}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Faltante del arqueo del 10/12"
              />
            </div>
          </div>

          {(error || (problem && account && amount > 0)) && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error || problem}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={back}>
              Cancelar
            </Button>
            <Button type="submit" disabled={adjust.isPending || problem !== null}>
              {adjust.isPending ? 'Registrando…' : 'Registrar ajuste'}
            </Button>
          </div>
        </Card>
      </form>
    </div>
  );
}
