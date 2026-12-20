'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { branchesApi } from '@/lib/api/branches';
import { treasuryApi, type FinancialAccountType } from '@/lib/api/treasury';
import { todayISODate } from '@/lib/date';
import {
  AMOUNT_INPUT_CLASS,
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_LABELS,
  TREASURY_PATH,
  accountFormProblem,
  currencyDecimals,
  usableCurrencies,
  type AccountForm,
} from '@/lib/treasury';
import { NumericInput } from '@/components/numeric-input';
import { BankField } from '@/components/treasury/bank-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

const SECTION_LABEL = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground/60';

export default function NewTreasuryAccountPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = () => router.push(TREASURY_PATH);
  const [form, setForm] = useState<AccountForm>({
    name: '',
    type: 'CASH',
    branchId: null,
    currency: '',
    bankName: '',
    accountNumber: '',
    openingBalance: 0,
    openingDate: todayISODate(),
    openingExchangeRate: 0,
  });
  const [overdrawn, setOverdrawn] = useState(false);
  const [error, setError] = useState('');

  const { data: branches = [] } = useQuery({ queryKey: ['branches'], queryFn: branchesApi.listBranches });
  const settingsQuery = useQuery({ queryKey: ['treasury-settings'], queryFn: treasuryApi.getSettings });
  const settings = settingsQuery.data;
  const currency = form.currency || settings?.baseCurrency || '';
  const foreign = !!settings && currency !== settings.baseCurrency;
  const currencies = settings ? usableCurrencies(settings) : [];

  function set<K extends keyof AccountForm>(key: K, value: AccountForm[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  const isCash = form.type === 'CASH';

  const create = useMutation({
    mutationFn: () =>
      treasuryApi.createAccount({
        name: form.name.trim(),
        type: form.type,
        branchId: form.branchId ?? undefined,
        currency,
        bankName: form.bankName.trim() || undefined,
        accountNumber: form.accountNumber.trim() || undefined,
        ...(isCash
          ? { openingDate: form.openingDate }
          : {
              openingBalance: overdrawn ? -form.openingBalance : form.openingBalance,
              openingDate: form.openingDate,
              openingExchangeRate:
                foreign && form.openingBalance !== 0 && form.openingExchangeRate > 0
                  ? form.openingExchangeRate
                  : undefined,
            }),
      }),
    onSuccess: async (account) => {
      await queryClient.invalidateQueries({ queryKey: ['treasury-accounts'] });
      router.push(`${TREASURY_PATH}/accounts/${account.id}`);
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo crear la cuenta')),
  });

  const problem = accountFormProblem(form);
  const isBank = form.type === 'BANK';

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back} aria-label="Volver">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Nueva cuenta</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            La moneda no se puede cambiar después: una cuenta en otra moneda es otra cuenta.
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          create.mutate();
        }}
      >
        <Card className="divide-y divide-border p-0">
          <section className="space-y-4 p-6">
            <p className={SECTION_LABEL}>Cuenta</p>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="account-name">Nombre *</Label>
                <Input
                  id="account-name"
                  value={form.name}
                  maxLength={120}
                  onChange={(e) => set('name', e.target.value)}
                  placeholder="Caja Casa Matriz"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Tipo *</Label>
                <Select value={form.type} onValueChange={(v) => v && set('type', v as FinancialAccountType)}>
                  <SelectTrigger className="w-full" aria-label="Tipo">
                    <span className="flex-1 truncate text-left text-sm">{ACCOUNT_TYPE_LABELS[form.type]}</span>
                  </SelectTrigger>
                  <SelectContent>
                    {ACCOUNT_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {ACCOUNT_TYPE_LABELS[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Sucursal</Label>
                <Select
                  value={form.branchId ?? 'none'}
                  onValueChange={(v) => set('branchId', v && v !== 'none' ? v : null)}
                >
                  <SelectTrigger className="w-full" aria-label="Sucursal">
                    <span className="flex-1 truncate text-left text-sm">
                      {branches.find((b) => b.id === form.branchId)?.name ?? 'Todas las sucursales'}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Todas las sucursales</SelectItem>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Una cuenta de una sucursal solo se ofrece para cobrar y pagar en esa sucursal.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label>Moneda *</Label>
                {settingsQuery.isLoading ? (
                  <div className="h-9 animate-pulse rounded-lg bg-muted/30" />
                ) : settingsQuery.error ? (
                  <p role="alert" className="text-sm text-destructive">
                    {apiErrorMessage(settingsQuery.error, 'No se pudieron cargar las monedas')}
                  </p>
                ) : (
                  <Select value={currency} onValueChange={(v) => v && set('currency', v)}>
                    <SelectTrigger className="w-full" aria-label="Moneda">
                      <span className="flex-1 truncate text-left text-sm">
                        {currencies.find((c) => c.code === currency)?.name ?? currency}
                      </span>
                    </SelectTrigger>
                    <SelectContent>
                      {currencies.map((c) => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.name} ({c.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
          </section>

          {isBank && (
            <section className="space-y-4 p-6">
              <p className={SECTION_LABEL}>Banco</p>
              <div className="grid gap-4 md:grid-cols-2">
                <BankField value={form.bankName} onChange={(v) => set('bankName', v)} />
                <div className="space-y-1.5">
                  <Label htmlFor="account-number">Número de cuenta</Label>
                  <Input
                    id="account-number"
                    value={form.accountNumber}
                    maxLength={60}
                    onChange={(e) => set('accountNumber', e.target.value)}
                  />
                </div>
              </div>
            </section>
          )}

          {isCash ? (
            <section className="p-6">
              <p className="text-sm text-muted-foreground">
                La caja se crea sin saldo: el fondo se carga al abrirla, indicando de dónde sale.
              </p>
            </section>
          ) : (
          <section className="space-y-4 p-6">
            <p className={SECTION_LABEL}>Saldo inicial</p>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="opening-balance">Saldo {currency && `(${currency})`}</Label>
                <NumericInput
                  id="opening-balance"
                  className={AMOUNT_INPUT_CLASS}
                  value={form.openingBalance}
                  decimals={currencyDecimals(currency)}
                  onChange={(v) => set('openingBalance', v)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="opening-date">Fecha del saldo *</Label>
                <DatePicker id="opening-date" value={form.openingDate} onChange={(v) => set('openingDate', v)} />
              </div>
              {foreign && form.openingBalance !== 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="opening-rate">Cotización en {settings?.baseCurrency}</Label>
                  <NumericInput
                    id="opening-rate"
                    className={AMOUNT_INPUT_CLASS}
                    value={form.openingExchangeRate}
                    decimals={4}
                    onChange={(v) => set('openingExchangeRate', v)}
                  />
                  <p className="text-xs text-muted-foreground">Vacía, se usa la cotización cargada para esa fecha.</p>
                </div>
              )}
            </div>
            {form.openingBalance !== 0 && (
              <div className="flex items-center gap-2">
                <Checkbox id="overdrawn" checked={overdrawn} onCheckedChange={(checked) => setOverdrawn(checked)} />
                <Label htmlFor="overdrawn">La cuenta arranca en rojo (saldo negativo)</Label>
              </div>
            )}
          </section>
          )}

          <section className="flex justify-end gap-2 p-6">
            <Button type="button" variant="outline" onClick={back}>
              Cancelar
            </Button>
            <Button type="submit" disabled={create.isPending || problem !== null || !currency}>
              {create.isPending ? 'Creando…' : 'Crear cuenta'}
            </Button>
          </section>

          {(error || (problem && form.name)) && (
            <div className="p-6 pt-0">
              <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {error || problem}
              </div>
            </div>
          )}
        </Card>
      </form>
    </div>
  );
}
