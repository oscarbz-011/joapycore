'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { posApi, type PosPaymentMethod } from '@/lib/api/pos';
import { usePermission } from '@/lib/permissions';
import {
  DEFAULT_POS_PAYMENT_METHODS,
  POS_PAYMENT_METHOD_ORDER,
  sortPosMethods,
  toggleMethod,
} from '@/lib/pos-payment-methods';
import { PAYMENT_METHOD_LABELS } from '@/components/pos/pos-checkout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';

const sameMethods = (a: readonly PosPaymentMethod[], b: readonly PosPaymentMethod[]) =>
  sortPosMethods(a).join() === sortPosMethods(b).join();

export function PosPaymentMethodsCard() {
  const canEdit = usePermission('pos:terminals:manage');
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['pos-settings'], queryFn: posApi.getSettings });
  const saved = data?.paymentMethods ?? DEFAULT_POS_PAYMENT_METHODS;
  const [draft, setDraft] = useState<PosPaymentMethod[] | null>(null);
  const methods = draft ?? saved;
  const dirty = draft !== null && !sameMethods(draft, saved);

  const save = useMutation({
    mutationFn: () => posApi.updateSettings({ paymentMethods: methods }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['pos-settings'] });
      setDraft(null);
    },
  });

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Medios de pago del POS</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Los que el cajero puede elegir al cobrar en cualquier caja de la empresa.
        </p>
      </div>

      {isLoading ? (
        <div className="h-24 animate-pulse rounded-lg bg-muted/30" />
      ) : error ? (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(error, 'No se pudieron cargar los medios de pago del POS')}
        </p>
      ) : (
        <fieldset disabled={!canEdit || save.isPending} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <legend className="sr-only">Medios de pago habilitados</legend>
          {POS_PAYMENT_METHOD_ORDER.map((method) => {
            const id = `pos-method-${method}`;
            return (
              <label key={method} htmlFor={id} className="flex items-center gap-2 text-sm text-foreground">
                <Checkbox
                  id={id}
                  checked={methods.includes(method)}
                  onCheckedChange={() => setDraft(toggleMethod(methods, method))}
                />
                {PAYMENT_METHOD_LABELS[method]}
              </label>
            );
          })}
        </fieldset>
      )}

      {methods.length === 0 && <p className="text-xs text-destructive">Elegí al menos un medio de pago.</p>}
      {save.isError && (
        <p role="alert" className="text-xs text-destructive">
          {apiErrorMessage(save.error, 'No se pudieron guardar los medios de pago')}
        </p>
      )}

      {canEdit && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={!dirty || save.isPending} onClick={() => setDraft(null)}>
            Descartar
          </Button>
          <Button disabled={!dirty || methods.length === 0 || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Guardando…' : 'Guardar medios de pago'}
          </Button>
        </div>
      )}
    </Card>
  );
}
