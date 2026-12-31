'use client';

import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi } from '@/lib/api/petty-cash';
import { money } from '@/lib/money';
import { advancePath, fundPath } from '@/lib/petty-cash';
import { AMOUNT_INPUT_CLASS, currencyDecimals, formatAmount, personName } from '@/lib/treasury';
import { SearchSelect } from '@/app/(dashboard)/dashboard/components/search-select';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ErrorNotice, LoadingRows, PageHeader } from '@/components/treasury/petty-cash/petty-cash-ui';

export default function NewPettyCashAdvancePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [recipientId, setRecipientId] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [purpose, setPurpose] = useState('');

  const fund = useQuery({ queryKey: ['petty-cash-fund', id], queryFn: () => pettyCashApi.fund(id) });
  const settings = useQuery({ queryKey: ['petty-cash-settings'], queryFn: pettyCashApi.settings });
  const people = useQuery({ queryKey: ['petty-cash-people'], queryFn: pettyCashApi.people });

  const give = useMutation({
    mutationFn: () => pettyCashApi.createAdvance(id, { recipientId, amount: amount ?? 0, purpose: purpose.trim() }),
    onSuccess: async (advance) => {
      await Promise.all(
        [['petty-cash-fund', id], ['petty-cash-advances', id], ['petty-cash-funds'], ['petty-cash-open-advances']].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      );
      router.push(advancePath(advance.id));
    },
  });

  const back = fundPath(id);
  if (fund.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Nuevo vale" backHref={back} />
        <LoadingRows />
      </div>
    );
  }
  if (fund.error || !fund.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Nuevo vale" backHref={back} />
        <ErrorNotice>{apiErrorMessage(fund.error, 'No se pudo cargar la caja chica')}</ErrorNotice>
      </div>
    );
  }

  const f = fund.data;
  const hours = settings.data?.advanceHours ?? 48;
  const problem =
    (!recipientId && 'Elegí a quién se le da') ||
    (!amount && 'Indicá el monto') ||
    (amount !== null && money(amount).gt(f.balance) && `En la caja hay ${formatAmount(f.balance, f.currency)}`) ||
    (!purpose.trim() && 'Indicá para qué es') ||
    null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Nuevo vale · ${f.name}`}
        description={`Plata que se entrega a alguien para que la rinda con comprobantes y el vuelto en ${hours} horas.`}
        backHref={back}
      />
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem) give.mutate();
        }}
      >
        <Card className="grid gap-4 p-6 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Se le da a *</Label>
            <SearchSelect
              items={people.data ?? []}
              value={recipientId}
              onChange={(pid) => setRecipientId(pid)}
              getKey={(p) => p.id}
              getLabel={(p) => personName(p)}
              placeholder="Buscar usuario..."
              ariaLabel="Se le da a"
            />
            <p className="text-xs text-muted-foreground">Quien tenga un vale vencido sin rendir no puede recibir otro.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="advance-amount">Monto ({f.currency}) *</Label>
            <NumericInput id="advance-amount" className={AMOUNT_INPUT_CLASS} value={amount ?? 0} decimals={currencyDecimals(f.currency)} onChange={setAmount} />
            <p className="text-xs text-muted-foreground">Efectivo en la caja: {formatAmount(f.balance, f.currency)}</p>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="advance-purpose">Para qué *</Label>
            <Textarea id="advance-purpose" rows={2} maxLength={300} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Compra de repuestos, viático, trámite..." />
          </div>
        </Card>

        {(give.error || (problem && (recipientId || amount || purpose))) && (
          <ErrorNotice>{give.error ? apiErrorMessage(give.error, 'No se pudo entregar el vale') : problem}</ErrorNotice>
        )}

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={() => router.push(back)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={give.isPending || problem !== null}>
            {give.isPending ? 'Entregando...' : 'Entregar vale'}
          </Button>
        </div>
      </form>
    </div>
  );
}
