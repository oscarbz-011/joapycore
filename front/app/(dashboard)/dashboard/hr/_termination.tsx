'use client';

import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { apiErrorMessage } from '@/lib/api/api-error';
import { hrApi, type Employee } from '@/lib/api/hr';
import { formatDatePY } from '@/lib/date';
import { canRehire, scheduledTermination } from '@/lib/employment';
import { usePermission } from '@/lib/permissions';

const BANNER = 'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3';

/** La baja del legajo: la que ya rige, para reingresarlo, o la programada, para cancelarla. */
export function TerminationBanner({ employee }: Readonly<{ employee: Employee }>) {
  const queryClient = useQueryClient();
  const canCreate = usePermission('hr:employees:create');
  const canTerminate = usePermission('hr:employees:terminate');
  const scheduled = scheduledTermination(employee);

  const cancel = useMutation({
    mutationFn: () => hrApi.cancelTermination(employee.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr-employee', employee.id] });
      void queryClient.invalidateQueries({ queryKey: ['hr-employees'] });
      void queryClient.invalidateQueries({ queryKey: ['access-requests'] });
    },
  });

  if (scheduled) {
    return (
      <div role="status" className={BANNER}>
        <div>
          <p className="text-sm text-foreground">
            Baja programada para el {formatDatePY(scheduled)}. Hasta ese día sigue trabajando
            {employee.user?.status === 'ACTIVE' ? ' y entra al sistema' : ''}.
          </p>
          {cancel.error && (
            <p role="alert" className="mt-1 text-sm text-destructive">
              {apiErrorMessage(cancel.error, 'No se pudo cancelar la baja')}
            </p>
          )}
        </div>
        {canTerminate && (
          <Button type="button" variant="outline" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {cancel.isPending ? 'Cancelando…' : 'Cancelar la baja'}
          </Button>
        )}
      </div>
    );
  }

  if (!canRehire(employee)) return null;
  return (
    <div role="status" className={BANNER}>
      <p className="text-sm text-foreground">
        Dado de baja{employee.terminationDate ? ` el ${formatDatePY(employee.terminationDate)}` : ''}.
      </p>
      {canCreate && (
        <Link
          href={`/dashboard/hr/${employee.id}/rehire`}
          className="inline-flex h-9 items-center rounded-3xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Reingresar
        </Link>
      )}
    </div>
  );
}
