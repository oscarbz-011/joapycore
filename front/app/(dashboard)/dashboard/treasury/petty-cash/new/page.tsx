'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { branchesApi } from '@/lib/api/branches';
import { pettyCashApi } from '@/lib/api/petty-cash';
import { treasuryApi } from '@/lib/api/treasury';
import { money } from '@/lib/money';
import { fundPath } from '@/lib/petty-cash';
import { AMOUNT_INPUT_CLASS, PETTY_CASH_PATH, currencyDecimals, formatAmount, personName } from '@/lib/treasury';
import { SearchSelect } from '@/app/(dashboard)/dashboard/components/search-select';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { ErrorNotice, PageHeader } from '@/components/treasury/petty-cash/petty-cash-ui';

const ALL_BRANCHES = 'all';

export default function NewPettyCashPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState(ALL_BRANCHES);
  const [custodianId, setCustodianId] = useState('');
  const [fixedAmount, setFixedAmount] = useState<number | null>(null);
  const [expenseCap, setExpenseCap] = useState<number | null>(null);
  const [fromAccountId, setFromAccountId] = useState('');

  const settings = useQuery({ queryKey: ['treasury-settings'], queryFn: treasuryApi.getSettings });
  const branches = useQuery({ queryKey: ['branches'], queryFn: branchesApi.listBranches });
  const people = useQuery({ queryKey: ['petty-cash-people'], queryFn: pettyCashApi.people });
  const accounts = useQuery({ queryKey: ['treasury-accounts'], queryFn: treasuryApi.listAccounts });

  const base = settings.data?.baseCurrency ?? 'PYG';
  const sources = (accounts.data ?? []).filter((a) => a.isActive && a.type !== 'PETTY_CASH' && a.currency === base);
  const source = sources.find((a) => a.id === fromAccountId) ?? null;
  const branch = (branches.data ?? []).find((b) => b.id === branchId) ?? null;

  const problem =
    (!name.trim() && 'Poné un nombre') ||
    (!custodianId && 'Elegí el responsable') ||
    (!fixedAmount && 'Indicá el fondo fijo') ||
    (expenseCap !== null && fixedAmount !== null && expenseCap > fixedAmount && 'El tope por gasto no puede superar el fondo fijo') ||
    (!source && 'Elegí de qué cuenta sale el fondo') ||
    (source?.type === 'CASH' && fixedAmount !== null && money(source.balance).lt(fixedAmount)
      ? `En ${source.name} hay ${formatAmount(source.balance, base)}`
      : null) ||
    null;

  const create = useMutation({
    mutationFn: () =>
      pettyCashApi.createFund({
        name: name.trim(),
        branchId: branchId === ALL_BRANCHES ? undefined : branchId,
        custodianId,
        fixedAmount: fixedAmount ?? 0,
        expenseCap: expenseCap ?? undefined,
        fromAccountId,
      }),
    onSuccess: async (fund) => {
      await Promise.all(
        [['petty-cash-funds'], ['treasury-accounts']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      router.push(fundPath(fund.id));
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nueva caja chica"
        description="El fondo fijo sale de otra cuenta y queda a cargo de una persona, que rinde los gastos para reponerlo."
        backHref={PETTY_CASH_PATH}
      />
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem) create.mutate();
        }}
      >
        <Card className="grid gap-4 p-6 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="fund-name">Nombre *</Label>
            <Input id="fund-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Caja chica administración" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fund-branch">Sucursal</Label>
            <Select value={branchId} onValueChange={(v) => setBranchId(v || ALL_BRANCHES)}>
              <SelectTrigger id="fund-branch" className="w-full" aria-label="Sucursal">
                <span className="flex-1 truncate text-left text-sm">{branch?.name ?? 'Todas las sucursales'}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_BRANCHES}>Todas las sucursales</SelectItem>
                {(branches.data ?? []).map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label>Responsable *</Label>
            <SearchSelect
              items={people.data ?? []}
              value={custodianId}
              onChange={(id) => setCustodianId(id)}
              getKey={(p) => p.id}
              getLabel={(p) => personName(p)}
              placeholder="Buscar usuario..."
              ariaLabel="Responsable"
            />
            <p className="text-xs text-muted-foreground">Solo el responsable registra gastos y vales y presenta la rendición.</p>
          </div>
        </Card>

        <Card className="grid gap-4 p-6 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="fund-fixed">Fondo fijo ({base}) *</Label>
            <NumericInput id="fund-fixed" className={AMOUNT_INPUT_CLASS} value={fixedAmount ?? 0} decimals={currencyDecimals(base)} onChange={setFixedAmount} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fund-cap">Tope por gasto ({base})</Label>
            <NumericInput id="fund-cap" className={AMOUNT_INPUT_CLASS} value={expenseCap ?? 0} decimals={currencyDecimals(base)} onChange={setExpenseCap} />
            <p className="text-xs text-muted-foreground">Lo que lo supere espera aprobación. Vacío: sin tope.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fund-source">Sale de *</Label>
            <Select value={fromAccountId} onValueChange={(v) => setFromAccountId(v ?? '')}>
              <SelectTrigger id="fund-source" className="w-full" aria-label="Cuenta de origen" disabled={accounts.isLoading}>
                <span className="flex-1 truncate text-left text-sm">
                  {source ? `${source.name} · ${formatAmount(source.balance, base)}` : 'Elegir cuenta'}
                </span>
              </SelectTrigger>
              <SelectContent>
                {sources.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name} · {formatAmount(a.balance, base)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Card>

        {(create.error || (problem && (name || custodianId || fixedAmount))) && (
          <ErrorNotice>{create.error ? apiErrorMessage(create.error, 'No se pudo crear la caja chica') : problem}</ErrorNotice>
        )}

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={() => router.push(PETTY_CASH_PATH)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={create.isPending || problem !== null}>
            {create.isPending ? 'Creando...' : 'Crear caja chica'}
          </Button>
        </div>
      </form>
    </div>
  );
}
