'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type CashCountInput, type CashFundInput } from '@/lib/api/treasury';
import { EMPTY_FUND, fundAmount, fundPayload, fundProblem, type FundForm } from '@/lib/cash-count';
import { money } from '@/lib/money';
import { canOpenRegister, CASH_PATH, formatAmount } from '@/lib/treasury';
import { CashCountForm } from '@/components/treasury/cash/cash-count-form';
import { CashFundFields } from '@/components/treasury/cash/cash-fund-fields';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

export default function OpenCashSessionPage() {
  return (
    <Suspense fallback={null}>
      <OpenCashSession />
    </Suspense>
  );
}

function OpenCashSession() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = () => router.push(CASH_PATH);
  const [picked, setAccountId] = useState<string | null>(useSearchParams().get('account'));
  const [error, setError] = useState('');
  const [fund, setFund] = useState<FundForm>(EMPTY_FUND);

  const registersQuery = useQuery({ queryKey: ['cash-registers'], queryFn: treasuryApi.cashRegisters });
  const myRegisterQuery = useQuery({ queryKey: ['cash-register-mine'], queryFn: treasuryApi.myCashRegister });
  const myRegister = myRegisterQuery.data;
  const free = (registersQuery.data ?? []).filter((r) => !r.session && canOpenRegister(r.id, myRegister));
  const accountId = picked ?? myRegister?.account?.id ?? null;
  const register = free.find((r) => r.id === accountId);

  const open = useMutation({
    mutationFn: (dto: CashCountInput & { fund?: CashFundInput }) =>
      treasuryApi.openCashSession({ accountId: accountId!, ...dto }),
    onSuccess: async (session) => {
      await queryClient.invalidateQueries({ queryKey: ['cash-registers'] });
      await queryClient.invalidateQueries({ queryKey: ['cash-session-mine'] });
      await queryClient.invalidateQueries({ queryKey: ['treasury-payable'] });
      router.push(`${CASH_PATH}/sessions/${session.id}`);
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo abrir la caja')),
  });

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back} aria-label="Volver">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Abrir caja</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Indicá de dónde sale el fondo y contá los billetes y monedas con los que empezás.
          </p>
        </div>
      </div>

      {registersQuery.error && (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(registersQuery.error, 'No se pudieron cargar las cajas')}
        </div>
      )}

      <Card className="mb-4 p-6">
        <div className="space-y-1.5 md:w-1/2">
          <Label>Caja *</Label>
          <Select
            value={accountId ?? ''}
            onValueChange={(v) => {
              setAccountId(v || null);
              setFund(EMPTY_FUND);
            }}
          >
            <SelectTrigger className="w-full" aria-label="Caja" disabled={registersQuery.isLoading}>
              <span className="flex-1 truncate text-left text-sm">{register?.name ?? 'Elegir caja'}</span>
            </SelectTrigger>
            <SelectContent>
              {free.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name} · {formatAmount(r.balance, r.currency)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!registersQuery.isLoading && !myRegisterQuery.isLoading && free.length === 0 && (
            <p className="text-xs text-muted-foreground">
              {myRegister && !myRegister.owner && !myRegister.account
                ? 'No tenés una caja asignada: pedile a tu supervisor que te asigne una.'
                : myRegister?.owner
                  ? 'Todas las cajas están abiertas.'
                  : 'Tu caja ya está abierta.'}
            </p>
          )}
        </div>
      </Card>

      {register && (
        <CashCountForm
          key={register.id}
          currency={register.currency}
          expected={money(register.balance).plus(fundAmount(fund))}
          summary={[
            { label: 'Quedó del cierre anterior', value: register.balance },
            { label: '(+) Fondo agregado', value: fundAmount(fund) },
            { label: '(=) Debería haber', value: money(register.balance).plus(fundAmount(fund)), strong: true },
          ]}
          extraProblem={() => fundProblem(fund)}
          submitLabel="Abrir caja"
          pendingLabel="Abriendo…"
          isPending={open.isPending}
          error={error}
          onCancel={back}
          onSubmit={(count) => {
            setError('');
            open.mutate({ ...count, fund: fundPayload(fund) });
          }}
        >
          {() => (
            <CashFundFields
              accountId={register.id}
              currency={register.currency}
              value={fund}
              onChange={setFund}
            />
          )}
        </CashCountForm>
      )}
    </div>
  );
}
