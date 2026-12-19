'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi } from '@/lib/api/treasury';
import { CASH_PATH, formatAmount } from '@/lib/treasury';
import { CashCountForm } from '@/components/treasury/cash/cash-count-form';
import { Button } from '@/components/ui/button';

export default function CloseCashSessionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = () => router.push(`${CASH_PATH}/sessions/${id}`);
  const [error, setError] = useState('');

  const { data: session, isLoading, error: loadError } = useQuery({
    queryKey: ['cash-session', id],
    queryFn: () => treasuryApi.cashSession(id),
  });

  const close = useMutation({
    mutationFn: (count: { declared: number; note?: string }) => treasuryApi.closeCashSession(id, count),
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
            {session
              ? `${session.account.name}: entraron ${formatAmount(session.totalIn, session.account.currency)} y salieron ${formatAmount(session.totalOut, session.account.currency)}. `
              : ''}
            Contá el efectivo; si no coincide con lo esperado, explicá la diferencia.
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
          expected={session.expected}
          currency={session.account.currency}
          expectedLabel="Esperado en la caja"
          submitLabel="Cerrar caja"
          pendingLabel="Cerrando…"
          isPending={close.isPending}
          error={error}
          onCancel={back}
          onSubmit={(count) => {
            setError('');
            close.mutate(count);
          }}
        />
      )}
    </div>
  );
}
