'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PasswordEmailNotice } from '@/components/password-email-notice';
import { PermissionPicker } from '@/components/settings/permission-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ACCESS_STATUS_LABEL, DOCUMENT_LABEL, employeeName, fullName } from '@/lib/access-requests';
import { offeredRoles, roleKeys } from '@/lib/account-policy';
import { accessRequestsApi, type AccessRequest } from '@/lib/api/access-requests';
import { apiErrorMessage } from '@/lib/api/api-error';
import { rolesApi } from '@/lib/api/roles';
import { useHeldPermissions } from '@/lib/permissions';

const SECTION = 'rounded-xl border border-border bg-card p-6';
const TITLE = 'mb-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground/60';

// Fecha sin hora: se muestra tal cual se cargó, sin pasarla por la zona horaria.
const formatDay = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('es-PY', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Asuncion',
  });

function Datum({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-foreground">{value || '—'}</dd>
    </div>
  );
}

function Summary({ request }: { request: AccessRequest }) {
  const { employee } = request;
  return (
    <section className={SECTION}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-foreground">{employeeName(request)}</h2>
        <Badge variant={request.status === 'REJECTED' ? 'destructive' : 'outline'}>
          {ACCESS_STATUS_LABEL[request.status]}
        </Badge>
      </div>
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Datum label="Puesto" value={employee?.position} />
        <Datum label="Área" value={employee?.area} />
        <Datum label="Sucursal" value={employee?.branch} />
        <Datum label="Fecha de ingreso" value={employee && formatDay(employee.hireDate)} />
        <Datum label="Código" value={employee?.employeeCode} />
        <Datum
          label="Documento"
          value={employee && `${DOCUMENT_LABEL[employee.documentType]} ${employee.documentNumber}`}
        />
        <Datum label="Correo personal" value={employee?.personalEmail} />
        {request.email && <Datum label="Correo de la cuenta" value={request.email} />}
        <Datum label="Pidió" value={`${fullName(request.requestedBy)} · ${formatDateTime(request.createdAt)}`} />
        {request.resolvedBy && request.resolvedAt && (
          <Datum
            label="Resolvió"
            value={`${fullName(request.resolvedBy)} · ${formatDateTime(request.resolvedAt)}`}
          />
        )}
      </dl>
      {request.note && (
        <p className="mt-4 rounded-lg bg-muted/30 px-4 py-3 text-sm text-foreground">
          <span className="block text-xs text-muted-foreground">Nota de RRHH</span>
          {request.note}
        </p>
      )}
      {request.rejectionReason && (
        <p className="mt-4 rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <span className="block text-xs">Motivo del rechazo</span>
          {request.rejectionReason}
        </p>
      )}
    </section>
  );
}

export function AccessRequestDetail({ request, onDone }: { request: AccessRequest; onDone: () => void }) {
  const queryClient = useQueryClient();
  const held = useHeldPermissions();
  const [email, setEmail] = useState('');
  const [roleIds, setRoleIds] = useState<Set<string>>(new Set());
  const [permissions, setPermissions] = useState<Set<string>>(new Set());
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');

  const pending = request.status === 'PENDING';
  const { data: allRoles = [], isLoading: loadingRoles } = useQuery({
    queryKey: ['roles'],
    queryFn: rolesApi.list,
    enabled: pending,
  });
  const roles = offeredRoles(allRoles, held);
  const rolePermissions = roles.filter((r) => roleIds.has(r.id)).flatMap(roleKeys);
  // Lo que ya da el rol no hace falta darlo aparte.
  const extras = [...permissions].filter((key) => !rolePermissions.includes(key));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['access-requests'] });
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['hr-employees'] });
    void queryClient.invalidateQueries({ queryKey: ['hr-employee'] });
  };

  const approve = useMutation({
    mutationFn: () =>
      accessRequestsApi.approve(request.id, {
        email: email.trim(),
        roleIds: [...roleIds],
        permissions: extras,
      }),
    onSuccess: refresh,
  });
  const reject = useMutation({
    mutationFn: () => accessRequestsApi.reject(request.id, reason.trim()),
    onSuccess: () => {
      refresh();
      onDone();
    },
  });

  const toggleIn = (set: (fn: (prev: Set<string>) => Set<string>) => void) => (key: string) =>
    set((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  if (approve.data) {
    return (
      <section className={`${SECTION} space-y-4`}>
        <h2 className="text-lg font-semibold text-foreground">{employeeName(request)} ya tiene acceso</h2>
        <PasswordEmailNotice
          userId={approve.data.userId}
          email={approve.data.email}
          delivery={approve.data.emailDelivery}
        />
        <Button onClick={onDone}>Volver a solicitudes</Button>
      </section>
    );
  }

  const personalEmail = request.employee?.personalEmail;
  const busy = approve.isPending || reject.isPending;
  const failure = approve.error ?? reject.error;

  return (
    <div className="space-y-4">
      <Summary request={request} />

      {pending && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            approve.mutate();
          }}
        >
          <section className={SECTION}>
            <h3 className={TITLE}>Cuenta</h3>
            <div className="max-w-md space-y-1.5">
              <Label htmlFor="access-email">
                Correo de la cuenta <span className="text-destructive">*</span>
              </Label>
              <Input
                id="access-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="empleado@empresa.com"
              />
              <p className="text-xs text-muted-foreground">
                Con este correo ingresa, y ahí le llega la contraseña temporal. El usuario se genera con su nombre.
              </p>
              {personalEmail && email.trim() !== personalEmail && (
                <Button type="button" variant="outline" size="sm" onClick={() => setEmail(personalEmail)}>
                  Usar el correo personal
                </Button>
              )}
            </div>
          </section>

          <section className={SECTION}>
            <h3 className={TITLE}>Roles</h3>
            {loadingRoles ? (
              <p className="text-sm text-muted-foreground">Cargando roles…</p>
            ) : roles.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay roles que puedas asignar.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {roles.map((role) => (
                  <label key={role.id} className="flex cursor-pointer items-center gap-2.5">
                    <Checkbox
                      checked={roleIds.has(role.id)}
                      onCheckedChange={() => toggleIn(setRoleIds)(role.id)}
                    />
                    <span className="text-sm text-foreground">{role.name}</span>
                  </label>
                ))}
              </div>
            )}
          </section>

          <section className={SECTION}>
            <h3 className={TITLE}>Permisos adicionales</h3>
            <PermissionPicker
              rolePermissions={rolePermissions}
              selected={permissions}
              onToggle={toggleIn(setPermissions)}
              held={held}
            />
          </section>

          {failure && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {apiErrorMessage(failure, 'No se pudo resolver la solicitud')}
            </p>
          )}

          {rejecting ? (
            <section className={`${SECTION} space-y-3`}>
              <Label htmlFor="access-reason">Motivo del rechazo</Label>
              <Textarea
                id="access-reason"
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
                placeholder="RRHH lo va a ver en el legajo"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" disabled={busy} onClick={() => setRejecting(false)}>
                  Volver
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy || !reason.trim()}
                  onClick={() => reject.mutate()}
                >
                  {reject.isPending ? 'Rechazando…' : 'Confirmar rechazo'}
                </Button>
              </div>
            </section>
          ) : (
            <div className="flex items-center justify-end gap-2">
              {roleIds.size + extras.length === 0 && (
                <p className="mr-auto text-sm text-muted-foreground">Elegí al menos un rol o un permiso.</p>
              )}
              <Button type="button" variant="outline" disabled={busy} onClick={() => setRejecting(true)}>
                Rechazar
              </Button>
              <Button type="submit" disabled={busy || roleIds.size + extras.length === 0}>
                {approve.isPending ? 'Creando cuenta…' : 'Crear cuenta y dar acceso'}
              </Button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
