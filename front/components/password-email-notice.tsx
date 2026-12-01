'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { deliveryMessage } from '@/lib/account-policy';
import { apiErrorMessage } from '@/lib/api/api-error';
import { usersApi, type PasswordDelivery } from '@/lib/api/users';

interface Props {
  userId: string;
  email: string;
  delivery?: PasswordDelivery;
  /** Lo que quedó sin hacer, p. ej. un rol que no se pudo asignar. */
  warning?: string;
}

/** Qué pasó con el correo que lleva la contraseña temporal, y cómo reenviarlo. */
export function PasswordEmailNotice({ userId, email, delivery, warning }: Props) {
  const queryClient = useQueryClient();
  const resend = useMutation({
    mutationFn: () => usersApi.resetPassword(userId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['users'] }),
  });
  const message = deliveryMessage(resend.data?.emailDelivery ?? delivery, email);

  return (
    <div className="space-y-2 text-left" role="status">
      <p
        className={`flex items-start gap-2 text-sm ${message.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive'}`}
      >
        {message.ok ? (
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden />
        ) : (
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />
        )}
        {message.text}
      </p>
      {resend.isError && (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(resend.error, 'No se pudo reenviar')}
        </p>
      )}
      {!message.ok && (
        <Button type="button" variant="outline" size="sm" disabled={resend.isPending} onClick={() => resend.mutate()}>
          {resend.isPending ? 'Reenviando…' : 'Reenviar contraseña'}
        </Button>
      )}
      {warning && (
        <p className="flex items-start gap-2 text-sm text-destructive">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />
          {warning}
        </p>
      )}
    </div>
  );
}
