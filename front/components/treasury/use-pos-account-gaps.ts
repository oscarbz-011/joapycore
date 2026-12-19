'use client';

import { useQueries } from '@tanstack/react-query';
import { treasuryApi } from '@/lib/api/treasury';
import type { PaymentMethod } from '@/lib/payment-methods';
import { posMethodsToCheck, posMethodsWithoutAccount } from '@/lib/treasury';
import { useActiveModules } from '@/lib/use-active-modules';

/** Medios de pago de la venta que Tesorería rechazaría por no tener cuenta por defecto en la sucursal. */
export function usePosAccountGaps(
  lines: ReadonlyArray<{ method: PaymentMethod; amount: number }>,
  terminal: { branchId: string; financialAccountId?: string | null },
): PaymentMethod[] {
  const { hasModule } = useActiveModules();
  const active = hasModule('treasury');
  const methods = active ? posMethodsToCheck(lines, terminal.financialAccountId) : [];
  const results = useQueries({
    queries: methods.map((paymentMethod) => ({
      queryKey: ['treasury-payable', paymentMethod, terminal.branchId],
      queryFn: () => treasuryApi.payableAccounts({ paymentMethod, branchId: terminal.branchId }),
    })),
  });
  return posMethodsWithoutAccount(
    methods,
    results.map((r) => r.data),
    terminal.branchId,
  );
}
