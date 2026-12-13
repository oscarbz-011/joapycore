'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { branchesApi } from '@/lib/api/branches';
import { treasuryApi, type AccountDefault, type CurrencyInfo, type TreasurySettings } from '@/lib/api/treasury';
import { formatDatePY, todayISODate } from '@/lib/date';
import { money } from '@/lib/money';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type PaymentMethod } from '@/lib/payment-methods';
import {
  AMOUNT_INPUT_CLASS,
  TREASURY_PATH,
  addableCurrencies,
  defaultAccountOptions,
  foreignCurrencies,
  formatAmount,
  searchCurrencies,
} from '@/lib/treasury';
import { usePermission } from '@/lib/permissions';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { NumericInput } from '@/components/numeric-input';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
          Las monedas con las que trabaja la empresa, su cotización y en qué cuenta entra cada cobro según el medio de pago.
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
  const [query, setQuery] = useState('');
  const [rate, setRate] = useState(0);
  const { frequent } = addableCurrencies(settings);
  const results = searchCurrencies(settings, query);
  const chosen = settings.currencies.find((c) => c.code === code);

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
      className="space-y-4 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        onError('');
        add.mutate();
      }}
    >
      <p className="text-sm font-medium text-foreground">Agregar moneda</p>

      {frequent.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">De la región</p>
          <div role="group" aria-label="Monedas de la región" className="flex flex-wrap gap-2">
            {frequent.map((c) => (
              <Button
                key={c.code}
                type="button"
                size="sm"
                variant={c.code === code ? 'default' : 'outline'}
                aria-pressed={c.code === code}
                onClick={() => setCode(c.code)}
              >
                {c.name} ({c.code})
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="currency-search">Otra moneda</Label>
        <Input
          id="currency-search"
          type="search"
          autoComplete="off"
          placeholder="Buscar por nombre o código, por ejemplo yen o GBP"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query.trim() !== '' &&
          (results.length === 0 ? (
            <p className="text-sm text-muted-foreground">Ninguna moneda coincide con «{query.trim()}».</p>
          ) : (
            <ul aria-label="Monedas encontradas" className="divide-y divide-border rounded-lg border border-border">
              {results.map((c) => (
                <li key={c.code}>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto w-full justify-between rounded-none px-3 py-2 font-normal"
                    onClick={() => {
                      setCode(c.code);
                      setQuery('');
                    }}
                  >
                    <span>{c.name}</span>
                    <span className="font-mono text-muted-foreground">{c.code}</span>
                  </Button>
                </li>
              ))}
            </ul>
          ))}
      </div>

      {chosen ? (
        <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="new-currency-rate">
              Cotización de hoy de {chosen.name} ({baseSymbol} por {chosen.symbol} 1)
            </Label>
            <NumericInput
              id="new-currency-rate"
              className={AMOUNT_INPUT_CLASS}
              value={rate}
              decimals={4}
              onChange={setRate}
            />
          </div>
          <Button type="submit" disabled={rate <= 0 || add.isPending}>
            {add.isPending ? 'Agregando…' : `Agregar ${chosen.code}`}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Elegí una moneda de la región o buscá otra.</p>
      )}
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
                  {selectedAccount?.name ?? (options.length === 0 ? `Sin cuentas en ${baseCurrency}` : 'Elegir cuenta')}
                </span>
              </SelectTrigger>
              <SelectContent>
                {options.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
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
