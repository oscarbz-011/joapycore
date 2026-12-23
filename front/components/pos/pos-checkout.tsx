'use client';

import { useState } from 'react';
import { ArrowLeft, Delete, Plus, Trash2 } from 'lucide-react';
import { NumericInput } from '@/components/numeric-input';
import { PosAccountGapsNotice } from '@/components/treasury/pos-account-gaps-notice';
import { Button } from '@/components/ui/button';
import type { PosPaymentMethod } from '@/lib/api/pos';
import {
  eraseKey,
  formatGs,
  paymentProgress,
  pressKey,
  quickCashAmounts,
  type KeypadKey,
} from '@/lib/pos-checkout';
import { nextPosMethod } from '@/lib/pos-payment-methods';
import type { PosViewMode } from '@/lib/pos-view-mode';
import { cn } from '@/lib/utils';

export const PAYMENT_METHOD_LABELS: Record<PosPaymentMethod, string> = {
  CASH: 'Efectivo',
  QR: 'QR',
  CARD: 'Tarjeta',
  BANK_TRANSFER: 'Transferencia',
  PAGO_EXPRESS: 'Pago Express',
  AQUI_PAGO: 'Aquí Pago',
  CHECK: 'Cheque',
};

export interface PaymentLine {
  key: string;
  method: PosPaymentMethod;
  amount: number;
}

const KEYS: KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '000'];

export function PosCheckout({
  mode,
  methods,
  itemCount,
  customerName,
  total,
  rounding,
  toPay,
  payments,
  onPayments,
  accountGaps,
  error,
  isPending,
  canConfirm,
  onConfirm,
  onBack,
}: Readonly<{
  mode: PosViewMode;
  /** Medios de pago que acepta el POS de la empresa. */
  methods: readonly PosPaymentMethod[];
  itemCount: number;
  customerName: string;
  total: number;
  rounding: number;
  toPay: number;
  payments: readonly PaymentLine[];
  onPayments: (payments: PaymentLine[]) => void;
  accountGaps: Parameters<typeof PosAccountGapsNotice>[0]['methods'];
  error: string;
  isPending: boolean;
  canConfirm: boolean;
  onConfirm: () => void;
  onBack: () => void;
}>) {
  const touch = mode === 'TOUCH';
  const [activeKey, setActiveKey] = useState(payments[0]?.key ?? '');
  const active = payments.find((p) => p.key === activeKey) ?? payments[0];
  const paid = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
  const { missing, change } = paymentProgress(toPay, paid);
  const dueForActive = Math.max(0, toPay - (paid - (active?.amount || 0)));
  const changeOutsideCash = change > 0 && !payments.some((p) => p.method === 'CASH' && p.amount > 0);

  function update(patch: Partial<PaymentLine>) {
    if (!active) return;
    onPayments(payments.map((p) => (p.key === active.key ? { ...p, ...patch } : p)));
  }

  function addPayment() {
    const key = `p-${Date.now()}`;
    onPayments([...payments, { key, method: nextPosMethod(methods, payments.map((p) => p.method)), amount: missing }]);
    setActiveKey(key);
  }

  function removePayment(key: string) {
    const rest = payments.filter((p) => p.key !== key);
    onPayments(rest);
    if (key === active?.key) setActiveKey(rest[0]?.key ?? '');
  }

  const bigButton = touch ? 'h-14 text-base' : 'h-10';

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" size={touch ? 'lg' : 'default'} onClick={onBack} disabled={isPending}>
          <ArrowLeft size={16} /> Volver al ticket
        </Button>
        <p className="text-sm text-muted-foreground">
          {itemCount} {itemCount === 1 ? 'ítem' : 'ítems'} · {customerName}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4 rounded-[14px] border border-border bg-card p-5">
          <section aria-label="Medio de pago" className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Medio de pago</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {methods.map((method) => (
                <Button
                  key={method}
                  type="button"
                  variant={active?.method === method ? 'default' : 'outline'}
                  aria-pressed={active?.method === method}
                  className={bigButton}
                  onClick={() => update({ method })}
                >
                  {PAYMENT_METHOD_LABELS[method]}
                </Button>
              ))}
            </div>
          </section>

          {active && (
            <section aria-label="Monto" className="space-y-3">
              <div className="flex items-end justify-between gap-3">
                <label htmlFor="pos-payment-amount" className="text-xs font-medium text-muted-foreground">
                  {active.method === 'CASH' ? 'Monto recibido' : `Monto en ${PAYMENT_METHOD_LABELS[active.method]}`}
                </label>
                <Button type="button" variant="secondary" size="sm" onClick={() => update({ amount: dueForActive })}>
                  Exacto {formatGs(dueForActive)}
                </Button>
              </div>
              <NumericInput
                id="pos-payment-amount"
                value={active.amount}
                onChange={(v) => update({ amount: Math.max(0, v) })}
                inputMode={touch ? 'none' : 'numeric'}
                autoFocus={!touch}
                className={cn(
                  'w-full rounded-lg border border-border bg-background px-3 text-right font-semibold text-foreground',
                  touch ? 'h-16 text-3xl' : 'h-12 text-2xl',
                )}
              />

              {active.method === 'CASH' && quickCashAmounts(dueForActive).length > 0 && (
                <div className="flex flex-wrap gap-2" aria-label="Montos rápidos">
                  {quickCashAmounts(dueForActive).map((amount) => (
                    <Button
                      key={amount}
                      type="button"
                      variant="outline"
                      className={touch ? 'h-12 flex-1 text-base' : undefined}
                      onClick={() => update({ amount })}
                    >
                      {formatGs(amount)}
                    </Button>
                  ))}
                </div>
              )}

              {touch && (
                <div className="grid grid-cols-3 gap-2" aria-label="Teclado numérico">
                  {KEYS.map((key) => (
                    <Button
                      key={key}
                      type="button"
                      variant="outline"
                      className="h-14 text-xl font-semibold"
                      onClick={() => update({ amount: pressKey(active.amount, key) })}
                    >
                      {key}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    className="col-span-2 h-14 text-base"
                    onClick={() => update({ amount: 0 })}
                  >
                    Borrar todo
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label="Borrar el último dígito"
                    className="h-14"
                    onClick={() => update({ amount: eraseKey(active.amount) })}
                  >
                    <Delete size={20} />
                  </Button>
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="space-y-4 rounded-[14px] border border-border bg-card p-5">
          <div className="space-y-1 text-sm">
            <div className="flex justify-between text-muted-foreground">
              <span>Total</span>
              <span>{formatGs(total)}</span>
            </div>
            {rounding > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>Redondeo del efectivo</span>
                <span>-{formatGs(rounding)}</span>
              </div>
            )}
            <div className="flex items-baseline justify-between pt-1">
              <span className="font-semibold text-foreground">A cobrar</span>
              <span className={cn('font-bold text-foreground', touch ? 'text-3xl' : 'text-2xl')}>
                {formatGs(toPay)}
              </span>
            </div>
          </div>

          <ul aria-label="Pagos" className="space-y-2">
            {payments.map((p) => (
              <li key={p.key} className="flex items-center gap-2">
                <Button
                  type="button"
                  variant={p.key === active?.key ? 'secondary' : 'ghost'}
                  aria-pressed={p.key === active?.key}
                  className={cn('flex-1 justify-between', touch && 'h-12')}
                  onClick={() => setActiveKey(p.key)}
                >
                  <span>{PAYMENT_METHOD_LABELS[p.method]}</span>
                  <span className="font-semibold">{formatGs(p.amount)}</span>
                </Button>
                {payments.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Quitar el pago en ${PAYMENT_METHOD_LABELS[p.method]}`}
                    onClick={() => removePayment(p.key)}
                  >
                    <Trash2 size={14} />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" className="w-full" onClick={addPayment} disabled={missing === 0}>
            <Plus size={14} /> Otro medio de pago
          </Button>

          <div
            role="status"
            className={cn(
              'rounded-lg px-3 py-3 text-center',
              missing > 0 ? 'bg-muted/40 text-foreground' : 'bg-primary/10 text-foreground',
            )}
          >
            <p className="text-xs text-muted-foreground">{missing > 0 ? 'Faltan' : 'Vuelto'}</p>
            <p className={cn('font-bold', touch ? 'text-3xl' : 'text-2xl')}>{formatGs(missing > 0 ? missing : change)}</p>
          </div>
          {changeOutsideCash && (
            <p className="text-xs text-warn">El vuelto solo se puede dar en efectivo: ajustá el monto.</p>
          )}

          <PosAccountGapsNotice methods={accountGaps} />

          {error && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <Button
            type="button"
            className={cn('w-full', touch ? 'h-16 text-lg' : 'h-12 text-base')}
            disabled={!canConfirm || changeOutsideCash || isPending}
            onClick={onConfirm}
          >
            {isPending ? 'Procesando…' : 'Cobrar y facturar'}
          </Button>
        </aside>
      </div>
    </div>
  );
}
