'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { treasuryApi } from '@/lib/api/treasury';
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from '@/lib/payment-methods';
import { usePermission } from '@/lib/permissions';
import { ACCOUNT_TYPE_LABELS, TREASURY_PATH, payableAccountState } from '@/lib/treasury';
import { useActiveModules } from '@/lib/use-active-modules';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

/**
 * Cuenta de Tesorería de un cobro o pago. Sin el módulo activo no hay nada
 * que elegir: `financialAccountId` queda undefined y `blocked` en false.
 */
export function useTreasuryAccount(paymentMethod: PaymentMethod | null | undefined, branchId?: string | null) {
  const { hasModule } = useActiveModules();
  const active = hasModule('treasury');
  const key = `${paymentMethod ?? ''}|${branchId ?? ''}`;
  const [chosen, setChosen] = useState<{ key: string; id: string } | null>(null);

  const query = useQuery({
    queryKey: ['treasury-payable', paymentMethod, branchId ?? null],
    queryFn: () => treasuryApi.payableAccounts({ paymentMethod: paymentMethod!, branchId }),
    enabled: active && !!paymentMethod,
  });
  const state = payableAccountState(query.data, branchId, chosen?.key === key ? chosen.id : null);

  return {
    active,
    paymentMethod: paymentMethod ?? null,
    isLoading: active && query.isLoading,
    error: query.error,
    ...state,
    choose: (id: string) => setChosen({ key, id }),
    financialAccountId: active ? (state.selected ?? undefined) : undefined,
    blocked: active && (query.isLoading || state.missing),
  };
}

export type TreasuryAccountChoice = ReturnType<typeof useTreasuryAccount>;

export function TreasuryAccountField({
  account,
  direction = 'IN',
  id = 'treasury-account',
}: Readonly<{ account: TreasuryAccountChoice; direction?: 'IN' | 'OUT'; id?: string }>) {
  const canConfigure = usePermission('treasury:manage');
  if (!account.active) return null;
  const label = direction === 'IN' ? 'Entra en la cuenta' : 'Sale de la cuenta';
  const current = account.options.find((a) => a.id === account.selected);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label} *</Label>
      {account.isLoading ? (
        <div className="h-9 animate-pulse rounded-lg bg-muted/30" />
      ) : account.error ? (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(account.error, 'No se pudieron cargar las cuentas de Tesorería')}
        </p>
      ) : account.options.length === 0 ? (
        <p role="alert" className="text-sm text-destructive">
          No hay cuentas de Tesorería activas para registrar este movimiento.{' '}
          {canConfigure && (
            <Link href={`${TREASURY_PATH}/accounts/new`} className="font-medium underline">
              Crear una cuenta
            </Link>
          )}
        </p>
      ) : (
        <>
          <Select value={account.selected ?? ''} onValueChange={(v) => v && account.choose(v)}>
            <SelectTrigger id={id} className="w-full" aria-label={label}>
              <span className="flex-1 truncate text-left text-sm">{current?.name ?? 'Elegir cuenta'}</span>
            </SelectTrigger>
            <SelectContent>
              {account.options.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name} · {ACCOUNT_TYPE_LABELS[a.type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {account.missing && (
            <p className="text-xs text-destructive">
              {account.paymentMethod
                ? `${PAYMENT_METHOD_LABELS[account.paymentMethod]} no tiene cuenta por defecto.`
                : 'Este medio de pago no tiene cuenta por defecto.'}{' '}
              Elegí una
              {canConfigure && (
                <>
                  {' '}o configurala en{' '}
                  <Link href={`${TREASURY_PATH}/settings`} className="font-medium underline">
                    Tesorería → Configuración
                  </Link>
                </>
              )}
              .
            </p>
          )}
        </>
      )}
    </div>
  );
}
