'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TrendingUp } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type ExchangeRate } from '@/lib/api/treasury';
import { formatDatePY, todayISODate } from '@/lib/date';
import { money } from '@/lib/money';
import { AMOUNT_INPUT_CLASS, formatAmount } from '@/lib/treasury';
import { usePermission } from '@/lib/permissions';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { NumericInput } from '@/components/numeric-input';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

const RATE_SORT = {
  date: (r: ExchangeRate) => r.date,
  currency: (r: ExchangeRate) => r.currency,
  rate: (r: ExchangeRate) => money(r.rate).toNumber(),
};

const newestFirst = (a: ExchangeRate, b: ExchangeRate) => b.date.localeCompare(a.date) || a.currency.localeCompare(b.currency);

export default function TreasuryRatesPage() {
  const queryClient = useQueryClient();
  const canManage = usePermission('treasury:manage');
  const today = todayISODate();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [currency, setCurrency] = useState('');
  const [date, setDate] = useState(today);
  const [rate, setRate] = useState(0);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  const settingsQuery = useQuery({ queryKey: ['treasury-settings'], queryFn: treasuryApi.getSettings });
  const settings = settingsQuery.data;
  const foreign = settings
    ? settings.currencies.filter((c) => c.code !== settings.baseCurrency && settings.enabledCurrencies.includes(c.code))
    : [];
  const selected = currency || foreign[0]?.code || '';

  const ratesQuery = useQuery({
    queryKey: ['treasury-rates', from, to],
    queryFn: () => treasuryApi.listRates({ from: from || undefined, to: to || undefined }),
  });
  const rates = ratesQuery.data ?? [];
  const { sorted, sort, toggle } = useTableSort(rates, RATE_SORT, newestFirst);
  const pagination = usePagination(sorted);

  const upsert = useMutation({
    mutationFn: () => treasuryApi.upsertRate({ currency: selected, date, rate }),
    onSuccess: async (r) => {
      setSaved(`Cotización de ${r.currency} del ${formatDatePY(r.date)} guardada`);
      setRate(0);
      await queryClient.invalidateQueries({ queryKey: ['treasury-rates'] });
      await queryClient.invalidateQueries({ queryKey: ['treasury-rate'] });
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo guardar la cotización')),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Cotizaciones</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Cuánto vale cada moneda en {settings?.baseCurrency ?? 'la moneda base'}. Se carga una por día; si un día no se
          cargó, se usa la última anterior.
        </p>
      </div>

      {canManage && settings && foreign.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Solo está habilitada la moneda base. Habilitá otras monedas en Configuración para cargar sus cotizaciones.
        </p>
      )}

      {canManage && foreign.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            setSaved('');
            upsert.mutate();
          }}
        >
          <Card className="space-y-4 p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/60">Cargar cotización</p>
            <div className="grid gap-4 md:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Moneda</Label>
                <Select value={selected} onValueChange={(v) => v && setCurrency(v)}>
                  <SelectTrigger className="w-full" aria-label="Moneda">
                    <span className="flex-1 truncate text-left text-sm">
                      {foreign.find((c) => c.code === selected)?.name ?? selected}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {foreign.map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.name} ({c.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rate-date">Fecha</Label>
                <DatePicker id="rate-date" value={date} onChange={setDate} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rate-value">1 {selected} = {settings?.baseCurrency}</Label>
                <NumericInput id="rate-value" className={AMOUNT_INPUT_CLASS} value={rate} decimals={4} onChange={setRate} />
              </div>
              <div className="flex items-end">
                <Button type="submit" className="w-full" disabled={upsert.isPending || rate <= 0 || !date || !selected}>
                  {upsert.isPending ? 'Guardando…' : 'Guardar'}
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Si ya había una cotización para esa moneda y fecha, se reemplaza.</p>
            {error && (
              <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {error}
              </div>
            )}
            {saved && (
              <p role="status" className="text-sm text-primary">
                {saved}
              </p>
            )}
          </Card>
        </form>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="rates-from">Desde</Label>
          <DatePicker id="rates-from" value={from} onChange={setFrom} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rates-to">Hasta</Label>
          <DatePicker id="rates-to" value={to} onChange={setTo} />
        </div>
      </div>

      {ratesQuery.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-muted/30" />
          ))}
        </div>
      ) : ratesQuery.error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(ratesQuery.error, 'No se pudieron cargar las cotizaciones')}
        </div>
      ) : rates.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <TrendingUp size={32} className="mb-3 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">No hay cotizaciones cargadas entre esas fechas.</p>
        </div>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Fecha" sortKey="date" sort={sort} onSort={toggle} />
                  <SortableHeader label="Moneda" sortKey="currency" sort={sort} onSort={toggle} />
                  <SortableHeader label="Cotización" sortKey="rate" sort={sort} onSort={toggle} align="right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-muted/20">
                    <td className="px-4 py-3 text-muted-foreground">{formatDatePY(r.date)}</td>
                    <td className="px-4 py-3 text-foreground">{r.currency}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">
                      {settings ? formatRate(r.rate, settings.baseCurrency) : r.rate}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination {...pagination.controls} label="cotizaciones" className="border-t border-border px-4 py-3" />
        </Card>
      )}
    </div>
  );
}

function formatRate(rate: string, base: string) {
  const value = money(rate);
  // Una cotización en guaraníes puede tener decimales aunque la moneda no los tenga.
  return value.isInteger() ? formatAmount(value, base) : `${value.toFixed()} ${base}`;
}
