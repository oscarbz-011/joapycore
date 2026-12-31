'use client';

import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi, type PettyCashFund } from '@/lib/api/petty-cash';
import { money } from '@/lib/money';
import { fundPath } from '@/lib/petty-cash';
import { AMOUNT_INPUT_CLASS, currencyDecimals, personName } from '@/lib/treasury';
import { SearchSelect } from '@/app/(dashboard)/dashboard/components/search-select';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { ErrorNotice, LoadingRows, PageHeader } from '@/components/treasury/petty-cash/petty-cash-ui';

export default function EditPettyCashPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const back = fundPath(id);
  const fund = useQuery({ queryKey: ['petty-cash-fund', id], queryFn: () => pettyCashApi.fund(id) });

  if (fund.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Editar caja chica" backHref={back} />
        <LoadingRows />
      </div>
    );
  }
  if (fund.error || !fund.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Editar caja chica" backHref={back} />
        <ErrorNotice>{apiErrorMessage(fund.error, 'No se pudo cargar la caja chica')}</ErrorNotice>
      </div>
    );
  }
  return <EditForm fund={fund.data} />;
}

function EditForm({ fund }: Readonly<{ fund: PettyCashFund }>) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = fundPath(fund.id);
  const [custodianId, setCustodianId] = useState(fund.custodian.id);
  const [expenseCap, setExpenseCap] = useState<number | null>(fund.expenseCap === null ? null : money(fund.expenseCap).toNumber());
  const people = useQuery({ queryKey: ['petty-cash-people'], queryFn: pettyCashApi.people });

  const problem =
    (!custodianId && 'Elegí el responsable') ||
    (expenseCap !== null && money(expenseCap).gt(fund.fixedAmount) && 'El tope por gasto no puede superar el fondo fijo') ||
    null;
  const save = useMutation({
    mutationFn: () => pettyCashApi.updateFund(fund.id, { custodianId, expenseCap: expenseCap ?? null }),
    onSuccess: async () => {
      await Promise.all(
        [['petty-cash-fund', fund.id], ['petty-cash-funds']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      router.push(back);
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Editar · ${fund.name}`}
        description="El fondo fijo no cambia desde acá: el saldo de la caja chica solo se mueve con gastos, vales, rendiciones y arqueos."
        backHref={back}
      />
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem) save.mutate();
        }}
      >
        <Card className="grid gap-4 p-6 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Responsable *</Label>
            <SearchSelect
              items={people.data ?? []}
              value={custodianId}
              onChange={(pid) => setCustodianId(pid)}
              getKey={(p) => p.id}
              getLabel={(p) => personName(p)}
              placeholder="Buscar usuario..."
              ariaLabel="Responsable"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fund-cap">Tope por gasto ({fund.currency})</Label>
            <NumericInput id="fund-cap" className={AMOUNT_INPUT_CLASS} value={expenseCap ?? 0} decimals={currencyDecimals(fund.currency)} onChange={setExpenseCap} />
            <p className="text-xs text-muted-foreground">Vacío: sin tope.</p>
          </div>
        </Card>
        {(save.error || problem) && (
          <ErrorNotice>{save.error ? apiErrorMessage(save.error, 'No se pudieron guardar los cambios') : problem}</ErrorNotice>
        )}
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={() => router.push(back)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={save.isPending || problem !== null}>
            {save.isPending ? 'Guardando...' : 'Guardar cambios'}
          </Button>
        </div>
      </form>
    </div>
  );
}
