'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type FinancialAccount } from '@/lib/api/treasury';
import { todayISODate } from '@/lib/date';
import {
  AMOUNT_INPUT_CLASS,
  TREASURY_PATH,
  currencyDecimals,
  formatAmount,
  isCrossCurrency,
  proposedToAmount,
  transferProblem,
  type TransferForm,
  accountLabel,
} from '@/lib/treasury';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

function accountOption(a: FinancialAccount) {
  return `${accountLabel(a)} · ${formatAmount(a.balance, a.currency)}`;
}

function useRate(currency: string | undefined, base: string | undefined, date: string) {
  const needed = !!currency && !!base && currency !== base && !!date;
  const query = useQuery({
    queryKey: ['treasury-rate', currency, date],
    queryFn: () => treasuryApi.effectiveRate(currency!, date),
    enabled: needed,
  });
  if (!currency || !base) return { rate: null, loading: false };
  if (currency === base) return { rate: '1', loading: false };
  return { rate: query.data?.rate ?? null, loading: query.isLoading };
}

export default function TreasuryTransferPage() {
  return (
    <Suspense fallback={null}>
      <TransferScreen />
    </Suspense>
  );
}

function TransferScreen() {
  const router = useRouter();
  const presetFrom = useSearchParams().get('from');
  const queryClient = useQueryClient();
  const back = () => router.push(TREASURY_PATH);
  const [form, setForm] = useState<TransferForm>({
    fromAccountId: presetFrom,
    toAccountId: null,
    amount: 0,
    toAmount: 0,
    date: todayISODate(),
  });
  const [toAmountTouched, setToAmountTouched] = useState(false);
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  const accountsQuery = useQuery({ queryKey: ['treasury-accounts'], queryFn: treasuryApi.listAccounts });
  const settingsQuery = useQuery({ queryKey: ['treasury-settings'], queryFn: treasuryApi.getSettings });
  const accounts = (accountsQuery.data ?? []).filter((a) => a.isActive);
  const from = accounts.find((a) => a.id === form.fromAccountId);
  const to = accounts.find((a) => a.id === form.toAccountId);
  const base = settingsQuery.data?.baseCurrency;
  const cross = isCrossCurrency(form, accounts);

  const fromRate = useRate(from?.currency, base, form.date);
  const toRate = useRate(to?.currency, base, form.date);
  const proposed = cross && to ? proposedToAmount(form.amount, fromRate.rate, toRate.rate, to.currency) : null;
  const toAmount = toAmountTouched ? form.toAmount : (proposed?.toNumber() ?? 0);
  const missingRate = cross && !fromRate.loading && !toRate.loading && (fromRate.rate === null || toRate.rate === null);

  function set<K extends keyof TransferForm>(key: K, value: TransferForm[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  const transfer = useMutation({
    mutationFn: () =>
      treasuryApi.transfer({
        fromAccountId: form.fromAccountId!,
        toAccountId: form.toAccountId!,
        amount: form.amount,
        toAmount: cross && toAmountTouched ? form.toAmount : undefined,
        date: form.date,
        reference: reference.trim() || undefined,
        description: description.trim() || undefined,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['treasury-accounts'] });
      await queryClient.invalidateQueries({ queryKey: ['treasury-account'] });
      await queryClient.invalidateQueries({ queryKey: ['treasury-movements'] });
      back();
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo hacer la transferencia')),
  });

  const problem =
    transferProblem(form, accounts) ??
    (cross && toAmount <= 0
      ? missingRate
        ? 'Falta la cotización de esa fecha: cargala en Cotizaciones o escribí cuánto entra'
        : 'Indicá cuánto entra en la cuenta de destino'
      : null);

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back} aria-label="Volver">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Transferir entre cuentas</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Depósitos de caja al banco, retiros para la caja chica o cambio de moneda.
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
          transfer.mutate();
        }}
      >
        <Card className="space-y-4 p-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Sale de *</Label>
              <Select value={form.fromAccountId ?? ''} onValueChange={(v) => set('fromAccountId', v || null)}>
                <SelectTrigger className="w-full" aria-label="Cuenta de origen" disabled={accountsQuery.isLoading}>
                  <span className="flex-1 truncate text-left text-sm">{from ? accountOption(from) : 'Elegir cuenta'}</span>
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {accountOption(a)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Entra en *</Label>
              <Select value={form.toAccountId ?? ''} onValueChange={(v) => set('toAccountId', v || null)}>
                <SelectTrigger className="w-full" aria-label="Cuenta de destino" disabled={accountsQuery.isLoading}>
                  <span className="flex-1 truncate text-left text-sm">{to ? accountOption(to) : 'Elegir cuenta'}</span>
                </SelectTrigger>
                <SelectContent>
                  {accounts
                    .filter((a) => a.id !== form.fromAccountId)
                    .map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {accountOption(a)}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="transfer-amount">Monto que sale {from && `(${from.currency})`} *</Label>
              <NumericInput
                id="transfer-amount"
                className={AMOUNT_INPUT_CLASS}
                value={form.amount}
                decimals={currencyDecimals(from?.currency ?? '')}
                onChange={(v) => set('amount', v)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="transfer-date">Fecha *</Label>
              <DatePicker id="transfer-date" value={form.date} onChange={(v) => set('date', v)} />
            </div>
            {cross && to && (
              <div className="space-y-1.5">
                <Label htmlFor="transfer-to-amount">Monto que entra ({to.currency}) *</Label>
                <NumericInput
                  id="transfer-to-amount"
                  className={AMOUNT_INPUT_CLASS}
                  value={toAmount}
                  decimals={currencyDecimals(to.currency)}
                  onChange={(v) => {
                    setToAmountTouched(true);
                    set('toAmount', v);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  {missingRate ? (
                    <>
                      No hay cotización cargada para esa fecha.{' '}
                      <Link href={`${TREASURY_PATH}/rates`} className="text-primary hover:underline">
                        Cargarla
                      </Link>
                    </>
                  ) : (
                    'Calculado con las cotizaciones del día. Si el banco aplicó otra, escribí lo que entró.'
                  )}
                </p>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="transfer-reference">Referencia</Label>
              <Input
                id="transfer-reference"
                value={reference}
                maxLength={120}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Número de boleta de depósito"
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="transfer-description">Concepto</Label>
              <Input
                id="transfer-description"
                value={description}
                maxLength={300}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Depósito de la recaudación del día"
              />
            </div>
          </div>

          {(error || (problem && form.fromAccountId && form.toAccountId)) && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error || problem}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={back}>
              Cancelar
            </Button>
            <Button type="submit" disabled={transfer.isPending || problem !== null}>
              {transfer.isPending ? 'Transfiriendo…' : 'Transferir'}
            </Button>
          </div>
        </Card>
      </form>
    </div>
  );
}
