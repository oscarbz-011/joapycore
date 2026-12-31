'use client';

import { use } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi } from '@/lib/api/petty-cash';
import { fundPath } from '@/lib/petty-cash';
import { CashCountForm } from '@/components/treasury/cash/cash-count-form';
import { ErrorNotice, LoadingRows, PageHeader } from '@/components/treasury/petty-cash/petty-cash-ui';

export default function PettyCashCountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = fundPath(id);
  const fund = useQuery({ queryKey: ['petty-cash-fund', id], queryFn: () => pettyCashApi.fund(id) });

  const count = useMutation({
    mutationFn: (dto: { count: { kind: 'BILL' | 'COIN'; value: number; quantity: number }[]; note?: string }) =>
      pettyCashApi.count(id, dto),
    onSuccess: async () => {
      await Promise.all(
        [['petty-cash-fund', id], ['petty-cash-counts', id], ['petty-cash-expenses', id], ['petty-cash-funds']].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      );
      router.push(back);
    },
  });

  if (fund.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Arqueo de caja chica" backHref={back} />
        <LoadingRows />
      </div>
    );
  }
  if (fund.error || !fund.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Arqueo de caja chica" backHref={back} />
        <ErrorNotice>{apiErrorMessage(fund.error, 'No se pudo cargar la caja chica')}</ErrorNotice>
      </div>
    );
  }

  const f = fund.data;
  return (
    <div className="space-y-6">
      <PageHeader
        title={`Arqueo · ${f.name}`}
        description="Contá el efectivo. Si sobra, entra a la caja; si falta, queda como gasto en «Faltantes» para que la próxima rendición decida si se repone."
        backHref={back}
      />
      <CashCountForm
        currency={f.currency}
        expected={f.balance}
        summary={[
          { label: 'Fondo fijo', value: f.fixedAmount },
          { label: '(−) Gastos sin reponer', value: f.unreimbursed },
          { label: '(−) Vales abiertos', value: f.advancesOutstanding },
          { label: 'Efectivo esperado', value: f.balance, strong: true },
        ]}
        submitLabel="Guardar arqueo"
        pendingLabel="Guardando..."
        isPending={count.isPending}
        error={count.error ? apiErrorMessage(count.error, 'No se pudo guardar el arqueo') : ''}
        onCancel={() => router.push(back)}
        onSubmit={(input) => count.mutate({ count: input.count ?? [], note: input.note })}
      />
    </div>
  );
}
