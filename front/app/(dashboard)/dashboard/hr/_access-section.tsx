'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { employeeAccess } from '@/lib/access-requests';
import { ACCESS_REQUESTS_PATH, RESOLVE_ACCESS_PERMISSIONS } from '@/lib/api/access-requests';
import { apiErrorMessage } from '@/lib/api/api-error';
import { hrApi, type Employee } from '@/lib/api/hr';
import { useHeldPermissions } from '@/lib/permissions';

export function useCanResolveAccess() {
  const held = useHeldPermissions();
  return RESOLVE_ACCESS_PERMISSIONS.every((p) => held.includes(p));
}

/** Correo y nota del pedido, para el alta y para quien ya trabaja. */
export function AccessFields({
  email,
  note,
  onEmail,
  onNote,
}: {
  email: string;
  note: string;
  onEmail: (value: string) => void;
  onNote: (value: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="access-email">
          Correo <span className="text-destructive">*</span>
        </Label>
        <Input
          id="access-email"
          type="email"
          required
          value={email}
          onChange={(e) => onEmail(e.target.value)}
          placeholder="empleado@empresa.com"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="access-note">Nota para el administrador</Label>
        <Textarea
          id="access-note"
          value={note}
          maxLength={500}
          onChange={(e) => onNote(e.target.value)}
          placeholder="Ej: reemplaza a una persona que se fue, entra el lunes"
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Un administrador recibe la solicitud, crea la cuenta y elige qué puede hacer según el puesto. La contraseña le
        llega al empleado por correo.
      </p>
    </div>
  );
}

/** El acceso de un empleado ya cargado: su estado y lo que RRHH puede hacer. */
export function AccessSection({ employee }: { employee: Employee }) {
  const queryClient = useQueryClient();
  const canResolve = useCanResolveAccess();
  const access = employeeAccess(employee);
  const [asking, setAsking] = useState(false);
  const [email, setEmail] = useState(access.kind === 'rejected' ? access.request.email : '');
  const [note, setNote] = useState('');

  const onSuccess = () => {
    setAsking(false);
    void queryClient.invalidateQueries({ queryKey: ['hr-employee', employee.id] });
    void queryClient.invalidateQueries({ queryKey: ['hr-employees'] });
    void queryClient.invalidateQueries({ queryKey: ['access-requests'] });
  };
  const request = useMutation({
    mutationFn: () =>
      hrApi.requestAccess(employee.id, { email: email.trim(), note: note.trim() || undefined }),
    onSuccess,
  });
  const cancel = useMutation({ mutationFn: () => hrApi.cancelAccessRequest(employee.id), onSuccess });
  const failure = request.error ?? cancel.error;
  const canAsk = employee.isActive && (access.kind === 'none' || access.kind === 'rejected');

  return (
    <section className="rounded-xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/60">
            Acceso al sistema
          </h2>
          <p className="mt-1 text-sm font-medium text-foreground">{access.label}</p>
          {access.kind === 'granted' && <p className="text-sm text-muted-foreground">{access.email}</p>}
          {access.kind === 'pending' && (
            <p className="text-sm text-muted-foreground">
              Un administrador tiene que crear la cuenta de {access.request.email}.
            </p>
          )}
          {access.kind === 'rejected' && (
            <p className="text-sm text-destructive">Motivo: {access.request.rejectionReason}</p>
          )}
        </div>
        <div className="flex gap-2">
          {access.kind === 'pending' && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate()}
              >
                {cancel.isPending ? 'Cancelando…' : 'Cancelar solicitud'}
              </Button>
              {canResolve && (
                <Link
                  href={`${ACCESS_REQUESTS_PATH}/${access.request.id}`}
                  className="inline-flex h-9 items-center rounded-3xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Resolver ahora
                </Link>
              )}
            </>
          )}
          {canAsk && !asking && (
            <Button type="button" variant="outline" onClick={() => setAsking(true)}>
              {access.kind === 'rejected' ? 'Volver a solicitar' : 'Solicitar acceso'}
            </Button>
          )}
        </div>
      </div>

      {failure && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {apiErrorMessage(failure, 'No se pudo guardar')}
        </p>
      )}

      {canAsk && asking && (
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            request.mutate();
          }}
        >
          <AccessFields email={email} note={note} onEmail={setEmail} onNote={setNote} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={request.isPending} onClick={() => setAsking(false)}>
              Volver
            </Button>
            <Button type="submit" disabled={request.isPending}>
              {request.isPending ? 'Enviando…' : 'Enviar solicitud'}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
