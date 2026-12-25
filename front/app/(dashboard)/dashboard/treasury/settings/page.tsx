'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { branchesApi } from '@/lib/api/branches';
import {
  treasuryApi,
  type AccountDefault,
  type CashOutflowMode,
  type CurrencyInfo,
  type TreasurySettings,
} from '@/lib/api/treasury';
import { formatDatePY, todayISODate } from '@/lib/date';
import { money } from '@/lib/money';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type PaymentMethod } from '@/lib/payment-methods';
import {
  AMOUNT_INPUT_CLASS,
  CASH_OUTFLOW_MODE_LABELS,
  TREASURY_PATH,
  currencyOptionGroups,
  defaultAccountOptions,
  foreignCurrencies,
  formatAmount,
  accountLabel,
} from '@/lib/treasury';
import { usePermission } from '@/lib/permissions';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { NumericInput } from '@/components/numeric-input';
import { PettyCashSettingsCard } from '@/components/treasury/petty-cash/petty-cash-settings-card';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

const SECTION_LABEL = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground/60';
const ALL_BRANCHES = 'all';

const DEFAULT_SORT = {
  method: (d: AccountDefault) => PAYMENT_METHOD_LABELS[d.paymentMethod],
  branch: (d: AccountDefault) => d.branch?.name ?? '',
  account: (d: AccountDefault) => d.account.name,
};

export default function TreasurySettingsPage() {
  const settingsQuery = useQuery({ queryKey: ['treasury-settings'], queryFn: treasuryApi.getSettings });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Configuración de Tesorería</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Las monedas con las que trabaja la empresa, su cotización, en qué cuenta entra cada cobro según el medio de pago y
          cómo se usan las cajas.
        </p>
      </div>

      {settingsQuery.isLoading ? (
        <div className="h-40 animate-pulse rounded-lg bg-muted/30" />
      ) : settingsQuery.error || !settingsQuery.data ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(settingsQuery.error, 'No se pudo cargar la configuración')}
        </div>
      ) : (
        <>
          <CurrenciesCard settings={settingsQuery.data} />
          <DefaultsCard baseCurrency={settingsQuery.data.baseCurrency} />
          <CashCard />
          <PettyCashSettingsCard />
        </>
      )}
    </div>
  );
}

type ForeignRow = CurrencyInfo & { rate: string | null; since: string | null };

const CURRENCY_SORT = {
  name: (c: ForeignRow) => c.name,
  code: (c: ForeignRow) => c.code,
  rate: (c: ForeignRow) => (c.rate === null ? -1 : money(c.rate).toNumber()),
  since: (c: ForeignRow) => c.since ?? '',
};

function CurrenciesCard({ settings }: Readonly<{ settings: TreasurySettings }>) {
  const queryClient = useQueryClient();
  const canManage = usePermission('treasury:manage');
  const today = todayISODate();
  const [error, setError] = useState('');
  const base = settings.currencies.find((c) => c.code === settings.baseCurrency);
  const baseLabel = base ? `${base.name} (${base.code})` : settings.baseCurrency;
  const baseSymbol = base?.symbol ?? settings.baseCurrency;

  const foreign = foreignCurrencies(settings);
  const rateQueries = useQueries({
    queries: foreign.map((c) => ({
      queryKey: ['treasury-rate', c.code, today],
      queryFn: () => treasuryApi.effectiveRate(c.code, today),
    })),
  });
  const rows: ForeignRow[] = foreign.map((c, i) => {
    const rate = rateQueries[i]?.data ?? null;
    return { ...c, rate: rate?.rate ?? null, since: rate?.date ?? null };
  });
  const { sorted, sort, toggle } = useTableSort(rows, CURRENCY_SORT);

  const refreshRates = async () => {
    await queryClient.invalidateQueries({ queryKey: ['treasury-rate'] });
    await queryClient.invalidateQueries({ queryKey: ['treasury-rates'] });
  };
  const remove = useMutation({
    mutationFn: (code: string) => treasuryApi.updateSettings(settings.enabledCurrencies.filter((c) => c !== code)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['treasury-settings'] }),
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo quitar la moneda')),
  });

  return (
    <Card className="divide-y divide-border p-0">
      <section className="space-y-1 p-6">
        <p className={SECTION_LABEL}>Monedas</p>
        <p className="text-sm text-muted-foreground">
          La moneda base de la empresa es {baseLabel}. La cotización dice cuántos {baseSymbol} vale una unidad de cada
          moneda; se carga una por día y, si un día no se cargó, se usa la última anterior.
        </p>
      </section>

      {canManage && (
        <AddCurrencyForm
          settings={settings}
          today={today}
          baseSymbol={baseSymbol}
          onAdded={refreshRates}
          onError={setError}
        />
      )}

      <section className="space-y-3 p-6">
        {error && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Solo se trabaja en {baseLabel}. Agregá una moneda para abrir cuentas en esa moneda y transferir entre ellas.
          </p>
        ) : (
          <div className="-mx-6 overflow-x-auto border-y border-border">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Moneda" sortKey="name" sort={sort} onSort={toggle} />
                  <SortableHeader label="Código" sortKey="code" sort={sort} onSort={toggle} />
                  <SortableHeader label="Cotización vigente" sortKey="rate" sort={sort} onSort={toggle} align="right" />
                  <SortableHeader label="Desde" sortKey="since" sort={sort} onSort={toggle} />
                  {canManage && <th className="px-4 py-3 text-left">Cotización de hoy</th>}
                  {canManage && (
                    <th className="px-4 py-3">
                      <span className="sr-only">Acciones</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sorted.map((row) => (
                  <tr key={row.code} className="transition-colors hover:bg-muted/20">
                    <td className="px-4 py-3">{row.name}</td>
                    <td className="px-4 py-3 font-mono">{row.code}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {row.rate === null ? (
                        <span className="text-destructive">Sin cotización</span>
                      ) : (
                        formatAmount(row.rate, settings.baseCurrency)
                      )}
                    </td>
                    <td className="px-4 py-3">{row.since ? formatDatePY(row.since) : '—'}</td>
                    {canManage && (
                      <td className="px-4 py-3">
                        <TodayRateForm
                          currency={row}
                          today={today}
                          onSaved={refreshRates}
                          onError={setError}
                        />
                      </td>
                    )}
                    {canManage && (
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          aria-label={`Quitar ${row.name}`}
                          disabled={remove.isPending}
                          onClick={() => {
                            setError('');
                            remove.mutate(row.code);
                          }}
                        >
                          <Trash2 size={15} />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Para quitar una moneda, primero desactivá sus cuentas. El historial está en{' '}
          <Link href={`${TREASURY_PATH}/rates`} className="text-primary hover:underline">
            Cotizaciones
          </Link>
          .
        </p>
      </section>
    </Card>
  );
}

function AddCurrencyForm({
  settings,
  today,
  baseSymbol,
  onAdded,
  onError,
}: Readonly<{
  settings: TreasurySettings;
  today: string;
  baseSymbol: string;
  onAdded: () => Promise<void>;
  onError: (message: string) => void;
}>) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [rate, setRate] = useState(0);

  const add = useMutation({
    mutationFn: async () => {
      await treasuryApi.updateSettings([...settings.enabledCurrencies, code]);
      await treasuryApi.upsertRate({ currency: code, date: today, rate });
    },
    onSuccess: async () => {
      setCode('');
      setRate(0);
      await onAdded();
    },
    onError: (err) => onError(apiErrorMessage(err, 'No se pudo agregar la moneda')),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['treasury-settings'] }),
  });

  return (
    <form
      className="grid gap-4 p-6 md:grid-cols-[2fr_1fr_auto] md:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        onError('');
        add.mutate();
      }}
    >
      <div className="space-y-1.5">
        <Label>Agregar moneda</Label>
        <SearchableSelect
          aria-label="Moneda a agregar"
          groups={currencyOptionGroups(settings)}
          value={code}
          onValueChange={setCode}
          placeholder="Elegí una moneda"
          searchPlaceholder="Buscar por nombre o código"
          emptyText="Ninguna moneda coincide con la búsqueda."
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="new-currency-rate">Cotización de hoy ({baseSymbol})</Label>
        <NumericInput
          id="new-currency-rate"
          className={AMOUNT_INPUT_CLASS}
          value={rate}
          decimals={4}
          onChange={setRate}
        />
      </div>
      <Button type="submit" disabled={!code || rate <= 0 || add.isPending}>
        {add.isPending ? 'Agregando…' : 'Agregar'}
      </Button>
    </form>
  );
}

function TodayRateForm({
  currency,
  today,
  onSaved,
  onError,
}: Readonly<{
  currency: CurrencyInfo;
  today: string;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}>) {
  const [rate, setRate] = useState(0);
  const save = useMutation({
    mutationFn: () => treasuryApi.upsertRate({ currency: currency.code, date: today, rate }),
    onSuccess: async () => {
      setRate(0);
      await onSaved();
    },
    onError: (err) => onError(apiErrorMessage(err, `No se pudo guardar la cotización de ${currency.code}`)),
  });

  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onError('');
        save.mutate();
      }}
    >
      <NumericInput
        aria-label={`Cotización de hoy de ${currency.name}`}
        className={`${AMOUNT_INPUT_CLASS} w-32`}
        value={rate}
        decimals={4}
        onChange={setRate}
      />
      <Button type="submit" size="sm" variant="outline" disabled={rate <= 0 || save.isPending}>
        {save.isPending ? 'Guardando…' : 'Guardar'}
      </Button>
    </form>
  );
}

function DefaultsCard({ baseCurrency }: Readonly<{ baseCurrency: string }>) {
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [branchId, setBranchId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState('');

  const defaultsQuery = useQuery({ queryKey: ['treasury-defaults'], queryFn: treasuryApi.listDefaults });
  const { data: accounts = [] } = useQuery({ queryKey: ['treasury-accounts'], queryFn: treasuryApi.listAccounts });
  const { data: branches = [] } = useQuery({ queryKey: ['branches'], queryFn: branchesApi.listBranches });
  const defaults = defaultsQuery.data ?? [];
  const { sorted, sort, toggle } = useTableSort(defaults, DEFAULT_SORT);
  const pagination = usePagination(sorted);

  const options = defaultAccountOptions(accounts, baseCurrency, branchId);
  const selectedAccount = options.find((a) => a.id === accountId);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['treasury-defaults'] });
  const setDefault = useMutation({
    mutationFn: () => treasuryApi.setDefault({ paymentMethod: method, branchId: branchId ?? undefined, accountId }),
    onSuccess: async () => {
      setAccountId('');
      await refresh();
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo guardar la cuenta por defecto')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => treasuryApi.removeDefault(id),
    onSuccess: refresh,
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo quitar la cuenta por defecto')),
  });

  return (
    <Card className="divide-y divide-border p-0">
      <section className="space-y-4 p-6">
        <div>
          <p className={SECTION_LABEL}>Cuentas por defecto</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Al cobrar o pagar se propone esta cuenta y se puede cambiar. La de una sucursal tiene prioridad sobre la de
            todas. Sin ninguna cuenta disponible, el cobro no se puede registrar.
          </p>
        </div>
        <form
          className="grid gap-4 md:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            setDefault.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label>Medio de pago</Label>
            <Select value={method} onValueChange={(v) => v && setMethod(v as PaymentMethod)}>
              <SelectTrigger className="w-full" aria-label="Medio de pago">
                <span className="flex-1 truncate text-left text-sm">{PAYMENT_METHOD_LABELS[method]}</span>
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Sucursal</Label>
            <Select
              value={branchId ?? ALL_BRANCHES}
              onValueChange={(v) => {
                setBranchId(v && v !== ALL_BRANCHES ? v : null);
                setAccountId('');
              }}
            >
              <SelectTrigger className="w-full" aria-label="Sucursal">
                <span className="flex-1 truncate text-left text-sm">
                  {branches.find((b) => b.id === branchId)?.name ?? 'Todas las sucursales'}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_BRANCHES}>Todas las sucursales</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Cuenta</Label>
            <Select value={accountId} onValueChange={(v) => setAccountId(v ?? '')}>
              <SelectTrigger className="w-full" aria-label="Cuenta" disabled={options.length === 0}>
                <span className="flex-1 truncate text-left text-sm">
                  {selectedAccount ? accountLabel(selectedAccount) : options.length === 0 ? `Sin cuentas en ${baseCurrency}` : 'Elegir cuenta'}
                </span>
              </SelectTrigger>
              <SelectContent>
                {options.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {accountLabel(a)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button type="submit" className="w-full" disabled={setDefault.isPending || !selectedAccount}>
              {setDefault.isPending ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </form>
        <p className="text-xs text-muted-foreground">
          Si ya había una cuenta para ese medio de pago y sucursal, se reemplaza.
        </p>
        {error && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}
      </section>

      {defaultsQuery.isLoading ? (
        <div className="p-6">
          <div className="h-12 animate-pulse rounded-lg bg-muted/30" />
        </div>
      ) : defaultsQuery.error ? (
        <div className="p-6">
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {apiErrorMessage(defaultsQuery.error, 'No se pudieron cargar las cuentas por defecto')}
          </div>
        </div>
      ) : defaults.length === 0 ? (
        <p className="p-6 text-sm text-muted-foreground">
          Todavía no hay cuentas por defecto: cada cobro va a pedir que se elija la cuenta.
        </p>
      ) : (
        <div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Medio de pago" sortKey="method" sort={sort} onSort={toggle} />
                  <SortableHeader label="Sucursal" sortKey="branch" sort={sort} onSort={toggle} />
                  <SortableHeader label="Cuenta" sortKey="account" sort={sort} onSort={toggle} />
                  <th className="px-4 py-3">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((d) => (
                  <tr key={d.id} className="transition-colors hover:bg-muted/20">
                    <td className="px-4 py-3 text-foreground">{PAYMENT_METHOD_LABELS[d.paymentMethod]}</td>
                    <td className="px-4 py-3 text-muted-foreground">{d.branch?.name ?? 'Todas'}</td>
                    <td className="px-4 py-3 text-foreground">{d.account.name}</td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={`Quitar la cuenta por defecto de ${PAYMENT_METHOD_LABELS[d.paymentMethod]}`}
                        disabled={remove.isPending}
                        onClick={() => {
                          setError('');
                          remove.mutate(d.id);
                        }}
                      >
                        <Trash2 size={15} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="cuentas por defecto" className="border-t border-border px-4 py-3" />
        </div>
      )}
    </Card>
  );
}

const OUTFLOW_MODES: CashOutflowMode[] = ['PERMISSION', 'APPROVAL'];

function CashCard() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['cash-settings'], queryFn: treasuryApi.cashSettings });
  const save = useMutation({
    mutationFn: treasuryApi.updateCashSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(['cash-settings'], next);
      void queryClient.invalidateQueries({ queryKey: ['treasury-payable'] });
    },
  });

  return (
    <Card className="space-y-4 p-6">
      <div>
        <p className={SECTION_LABEL}>Cajas</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Una caja es una cuenta de efectivo que cada cajero abre al empezar y cierra con el arqueo.
        </p>
      </div>
      {isLoading ? (
        <div className="h-20 animate-pulse rounded-lg bg-muted/30" />
      ) : error || !data ? (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(error, 'No se pudo cargar la configuración de cajas')}
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex items-start gap-3">
            <Checkbox
              id="require-cash-session"
              checked={data.requireCashSession}
              disabled={save.isPending}
              onCheckedChange={(checked) => save.mutate({ requireCashSession: checked === true })}
            />
            <div className="space-y-1">
              <Label htmlFor="require-cash-session">Exigir caja abierta para cobrar en efectivo</Label>
              <p className="text-xs text-muted-foreground">
                El efectivo entra en la caja abierta de quien cobra. Transferencias y tarjetas no lo necesitan.
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Retiros y gastos de caja</Label>
            <Select
              value={data.cashOutflowMode}
              onValueChange={(v) => v && save.mutate({ cashOutflowMode: v as CashOutflowMode })}
            >
              <SelectTrigger className="w-full" aria-label="Retiros y gastos de caja" disabled={save.isPending}>
                <span className="flex-1 truncate text-left text-sm">{CASH_OUTFLOW_MODE_LABELS[data.cashOutflowMode]}</span>
              </SelectTrigger>
              <SelectContent>
                {OUTFLOW_MODES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {CASH_OUTFLOW_MODE_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(save.error, 'No se pudo guardar la configuración de cajas')}
        </p>
      )}
    </Card>
  );
}
