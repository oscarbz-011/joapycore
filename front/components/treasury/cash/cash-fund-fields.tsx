'use client';

import { useQuery } from '@tanstack/react-query';
import type Decimal from 'decimal.js';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi, type CashCounterpart } from '@/lib/api/treasury';
import { money } from '@/lib/money';
import { AMOUNT_INPUT_CLASS, accountLabel, currencyDecimals, formatAmount } from '@/lib/treasury';
import type { FundForm } from '@/lib/cash-count';
import { NumericInput } from '@/components/numeric-input';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

const OTHER = 'other';

export function useCashCounterparts(accountId: string | null | undefined) {
  return useQuery({
    queryKey: ['cash-counterparts', accountId],
    queryFn: () => treasuryApi.cashCounterparts(accountId!),
    enabled: !!accountId,
  });
}

function CounterpartSelect({
  id,
  label,
  accounts,
  value,
  onChange,
  extraOption,
}: Readonly<{
  id: string;
  label: string;
  accounts: CashCounterpart[];
  value: string | null;
  onChange: (value: string) => void;
  extraOption?: string;
}>) {
  const chosen = accounts.find((a) => a.id === value);
  const shown = value === OTHER ? extraOption : chosen ? accountLabel(chosen) : null;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label} *</Label>
      <Select value={value ?? ''} onValueChange={(v) => v && onChange(v)}>
        <SelectTrigger id={id} className="w-full" aria-label={label}>
          <span className="flex-1 truncate text-left text-sm">{shown ?? 'Elegir'}</span>
        </SelectTrigger>
        <SelectContent>
          {accounts.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {accountLabel(a)}
            </SelectItem>
          ))}
          {extraOption && <SelectItem value={OTHER}>{extraOption}</SelectItem>}
        </SelectContent>
      </Select>
    </div>
  );
}

/** El fondo que se agrega al abrir: de otra cuenta de Tesorería o de otro origen. */
export function CashFundFields({
  accountId,
  currency,
  value,
  onChange,
}: Readonly<{
  accountId: string;
  currency: string;
  value: FundForm;
  onChange: (next: FundForm) => void;
}>) {
  const counterparts = useCashCounterparts(accountId);
  const set = (patch: Partial<FundForm>) => onChange({ ...value, ...patch });

  return (
    <Card className="space-y-4 p-6">
      <h3 className="text-sm font-semibold text-foreground">Fondo inicial</h3>
      <div className="flex items-center gap-2">
        <Checkbox
          id="fund-enabled"
          checked={value.enabled}
          onCheckedChange={(checked) => set({ enabled: checked === true })}
        />
        <Label htmlFor="fund-enabled">Agregar fondo</Label>
      </div>

      {value.enabled && (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="fund-amount">Monto ({currency}) *</Label>
            <NumericInput
              id="fund-amount"
              className={AMOUNT_INPUT_CLASS}
              value={value.amount}
              decimals={currencyDecimals(currency)}
              onChange={(amount) => set({ amount })}
            />
          </div>
          {counterparts.error ? (
            <p role="alert" className="text-xs text-destructive">
              {apiErrorMessage(counterparts.error, 'No se pudieron cargar las cuentas')}
            </p>
          ) : (
            <CounterpartSelect
              id="fund-source"
              label="Sale de"
              accounts={counterparts.data ?? []}
              value={value.source === 'OTHER' ? OTHER : value.fromAccountId}
              extraOption="Otro origen"
              onChange={(v) =>
                v === OTHER ? set({ source: 'OTHER', fromAccountId: null }) : set({ source: 'ACCOUNT', fromAccountId: v })
              }
            />
          )}
          {value.source === 'OTHER' && (
            <div className="space-y-1.5">
              <Label htmlFor="fund-origin">¿De dónde viene? *</Label>
              <Input
                id="fund-origin"
                maxLength={200}
                value={value.origin}
                placeholder="Ej. aporte del dueño"
                onChange={(e) => set({ origin: e.target.value })}
              />
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/** Al cerrar: cuánto queda de cambio para la próxima apertura y adónde va el resto. */
export function CashDepositFields({
  accountId,
  currency,
  counted,
  keep,
  depositAccountId,
  onChange,
}: Readonly<{
  accountId: string;
  currency: string;
  counted: Decimal.Value;
  keep: number;
  depositAccountId: string | null;
  onChange: (next: { keep: number; depositAccountId: string | null }) => void;
}>) {
  const counterparts = useCashCounterparts(accountId);
  const rest = money(counted).minus(keep);

  return (
    <Card className="space-y-4 p-6">
      <h3 className="text-sm font-semibold text-foreground">Después del arqueo</h3>
      <div className="space-y-1.5">
        <Label htmlFor="cash-keep">Queda en la caja para la próxima apertura ({currency})</Label>
        <NumericInput
          id="cash-keep"
          className={AMOUNT_INPUT_CLASS}
          value={keep}
          decimals={currencyDecimals(currency)}
          onChange={(v) => onChange({ keep: v, depositAccountId })}
        />
      </div>
      <p className="text-sm text-foreground">
        A depositar: <span className="font-semibold tabular-nums">{formatAmount(rest.gt(0) ? rest : 0, currency)}</span>
      </p>
      {rest.gt(0) &&
        (counterparts.error ? (
          <p role="alert" className="text-xs text-destructive">
            {apiErrorMessage(counterparts.error, 'No se pudieron cargar las cuentas')}
          </p>
        ) : (
          <CounterpartSelect
            id="cash-deposit"
            label="Se deposita en"
            accounts={counterparts.data ?? []}
            value={depositAccountId}
            onChange={(v) => onChange({ keep, depositAccountId: v })}
          />
        ))}
      {rest.gt(0) && (
        <p className="text-xs text-muted-foreground">
          Sale de la caja al cerrar y entra a esa cuenta cuando alguien de Tesorería confirma que llegó.
        </p>
      )}
    </Card>
  );
}
