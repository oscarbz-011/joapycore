'use client';

import Link from 'next/link';
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from '@/lib/payment-methods';
import { usePermission } from '@/lib/permissions';
import { TREASURY_PATH } from '@/lib/treasury';

export function PosAccountGapsNotice({ methods }: Readonly<{ methods: readonly PaymentMethod[] }>) {
  const canConfigure = usePermission('treasury:manage');
  if (methods.length === 0) return null;
  const names = methods.map((m) => PAYMENT_METHOD_LABELS[m]).join(', ');
  const one = methods.length === 1;

  return (
    <div
      role="alert"
      className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
    >
      {names} {one ? 'no tiene' : 'no tienen'} cuenta de Tesorería por defecto en esta sucursal, así que no se puede
      cobrar {one ? 'con ese medio' : 'con esos medios'}.{' '}
      {canConfigure ? (
        <Link href={`${TREASURY_PATH}/settings`} className="font-medium underline">
          Configurala en Tesorería → Configuración
        </Link>
      ) : (
        'Pedile a un administrador que la configure.'
      )}
    </div>
  );
}
