'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { branchesApi } from '@/lib/api/branches';
import { treasuryApi, type AccountDefault, type TreasurySettings } from '@/lib/api/treasury';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type PaymentMethod } from '@/lib/payment-methods';
import { defaultAccountOptions } from '@/lib/treasury';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
          Las monedas con las que trabaja la empresa y en qué cuenta entra cada cobro según el medio de pago.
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
          <CurrenciesCard key={settingsQuery.data.enabledCurrencies.join(',')} settings={settingsQuery.data} />
          <DefaultsCard baseCurrency={settingsQuery.data.baseCurrency} />
        </>
      )}
    </div>
  );
}

function CurrenciesCard({ settings }: Readonly<{ settings: TreasurySettings }>) {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState<string[]>(settings.enabledCurrencies);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const changed = [...enabled].sort().join(',') !== [...settings.enabledCurrencies].sort().join(',');

  const save = useMutation({
    mutationFn: () => treasuryApi.updateSettings(enabled),
    onSuccess: async () => {
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ['treasury-settings'] });
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudieron guardar las monedas')),
  });

  return (
    <Card className="space-y-4 p-6">
      <p className={SECTION_LABEL}>Monedas</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {settings.currencies.map((c) => {
          const isBase = c.code === settings.baseCurrency;
          const id = `currency-${c.code}`;
          return (
            <div key={c.code} className="flex items-center gap-2">
              <Checkbox
                id={id}
                checked={isBase || enabled.includes(c.code)}
                disabled={isBase}
                onCheckedChange={(checked) => {
                  setSaved(false);
                  setEnabled((list) => (checked ? [...list, c.code] : list.filter((code) => code !== c.code)));
                }}
              />
              <Label htmlFor={id}>
                {c.name} ({c.code}){isBase && ' · moneda base'}
              </Label>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        La moneda base es la de la empresa y no se puede cambiar. Para quitar una moneda, primero desactivá sus cuentas.
      </p>
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      <div className="flex items-center justify-end gap-3">
        {saved && !changed && (
          <p role="status" className="text-sm text-primary">
            Monedas guardadas
          </p>
        )}
        <Button
          disabled={save.isPending || !changed}
          onClick={() => {
            setError('');
            save.mutate();
          }}
        >
          {save.isPending ? 'Guardando…' : 'Guardar monedas'}
        </Button>
      </div>
    </Card>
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
