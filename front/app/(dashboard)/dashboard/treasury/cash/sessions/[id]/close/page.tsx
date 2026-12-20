'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type CashCountInput } from '@/lib/api/treasury';
import { defaultKeep, depositProblem } from '@/lib/cash-count';
import { CASH_PATH } from '@/lib/treasury';
import { CashCountForm } from '@/components/treasury/cash/cash-count-form';
import { CashDepositFields } from '@/components/treasury/cash/cash-fund-fields';
import { Button } from '@/components/ui/button';

export default function CloseCashSessionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = () => router.push(`${CASH_PATH}/sessions/${id}`);
  const [error, setError] = useState('');
  const [keep, setKeep] = useState<number | null>(null);
  const [depositAccountId, setDepositAccountId] = useState<string | null>(null);

  const { data: session, isLoading, error: loadError } = useQuery({
    queryKey: ['cash-session', id],
    queryFn: () => treasuryApi.cashSession(id),
  });

  const close = useMutation({
    mutationFn: (dto: CashCountInput & { keep: number; depositAccountId?: string }) =>
      treasuryApi.closeCashSession(id, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['cash-session', id] });
      await queryClient.invalidateQueries({ queryKey: ['cash-session-mine'] });
      await queryClient.invalidateQueries({ queryKey: ['cash-registers'] });
      await queryClient.invalidateQueries({ queryKey: ['treasury-payable'] });
      back();
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo cerrar la caja')),
  });

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back} aria-label="Volver">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Cerrar caja</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {session ? `${session.account.name}. ` : ''}
            Contá los billetes y monedas, dejá el cambio para la próxima apertura y depositá el resto.
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="h-40 animate-pulse rounded-lg bg-muted/30" />
      ) : loadError || !session ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(loadError, 'No se encontró la sesión de caja')}
        </div>
      ) : session.status !== 'OPEN' ? (
        <p className="text-sm text-muted-foreground">Esta caja ya está cerrada.</p>
      ) : (
        <CashCountForm
          currency={session.account.currency}
          expected={session.expected}
          summary={[
            { label: 'Saldo inicial', value: session.openingDeclared },
            { label: '(+) Entradas en efectivo', value: session.totalIn },
            { label: '(−) Salidas en efectivo', value: session.totalOut },
            { label: '(=) Esperado en la caja', value: session.expected, strong: true },
          ]}
          extraProblem={(counted) => depositProblem(counted, keep ?? defaultKeep(session.openingDeclared, counted), depositAccountId)}
          submitLabel="Cerrar caja"
          pendingLabel="Cerrando…"
          isPending={close.isPending}
          error={error}
          onCancel={back}
          onSubmit={(count, counted) => {
            setError('');
            const kept = keep ?? defaultKeep(session.openingDeclared, counted);
            close.mutate({
              ...count,
              keep: kept,
              depositAccountId: counted.minus(kept).gt(0) ? (depositAccountId ?? undefined) : undefined,
            });
          }}
        >
          {(counted) => (
            <CashDepositFields
              accountId={session.account.id}
              currency={session.account.currency}
              counted={counted}
              keep={keep ?? defaultKeep(session.openingDeclared, counted)}
              depositAccountId={depositAccountId}
              onChange={(next) => {
                setKeep(next.keep);
                setDepositAccountId(next.depositAccountId);
              }}
            />
          )}
        </CashCountForm>
      )}
    </div>
  );
}
