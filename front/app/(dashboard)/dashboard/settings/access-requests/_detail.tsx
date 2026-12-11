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
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  ACCESS_STATUS_LABEL,
  ACCOUNT_CHOICE_LABEL,
  APPROVE_LABEL,
  DOCUMENT_LABEL,
  JOB_FIELDS,
  KIND_LABEL,
  accountChoices,
  approvalPayload,
  approvalProblem,
  employeeName,
  type ApprovalDraft,
  fullName,
  reviewDetail,
  terminationDetail,
} from '@/lib/access-requests';
import { offeredRoles, roleKeys } from '@/lib/account-policy';
import {
  accessRequestsApi,
  type AccessRequest,
  type AccountChoice,
  type PendingAccessRequest,
} from '@/lib/api/access-requests';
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
        <Datum label="Tipo" value={KIND_LABEL[request.kind]} />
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

function ReviewChange({ request }: { request: PendingAccessRequest }) {
  const { previousAccount } = request;
  const detail = reviewDetail(request);
  return (
    <section className={SECTION}>
      <h3 className={TITLE}>Qué cambió</h3>
      {previousAccount && (
        <p className="mb-4 text-sm text-muted-foreground">
          Usa la cuenta {previousAccount.email}. Sigue con lo que puede hacer hasta que guardes la revisión.
        </p>
      )}
      {detail ? (
        <table className="w-full max-w-xl text-sm">
          <thead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 pr-4 text-left">
                Dato
              </th>
              <th scope="col" className="py-2 pr-4 text-left">
                Antes
              </th>
              <th scope="col" className="py-2 text-left">
                Ahora
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {JOB_FIELDS.map(([key, label]) => {
              const changed = detail.before[key] !== detail.after[key];
              return (
                <tr key={key} className={changed ? 'font-medium text-foreground' : 'text-muted-foreground'}>
                  <th scope="row" className="py-2 pr-4 text-left font-normal text-muted-foreground">
                    {label}
                  </th>
                  <td className="py-2 pr-4">{detail.before[key] ?? '—'}</td>
                  <td className="py-2">{detail.after[key] ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="text-sm text-muted-foreground">Sin detalle del cambio.</p>
      )}
    </section>
  );
}

// Fecha sin hora, tal cual la cargó RRHH.
const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' });

function TerminationNotice({ request, onDone }: { request: PendingAccessRequest; onDone: () => void }) {
  const queryClient = useQueryClient();
  const detail = terminationDetail(request);
  const acknowledge = useMutation({
    mutationFn: () => accessRequestsApi.acknowledge(request.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['access-requests'] });
      onDone();
    },
  });
  const applied = detail ? detail.terminationDate <= todayISO() : false;

  return (
    <section className={`${SECTION} space-y-4`}>
      <h3 className={TITLE}>Aviso de baja</h3>
      {detail ? (
        <p className="text-sm text-foreground">
          {applied
            ? `La cuenta ${detail.accountEmail} se desactivó por la baja del ${formatDay(detail.terminationDate)}.`
            : `La cuenta ${detail.accountEmail} se desactiva el ${formatDay(detail.terminationDate)}, el día de la baja. Hasta entonces sigue entrando.`}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Sin detalle de la baja.</p>
      )}
      <p className="text-xs text-muted-foreground">
        Si tenía tareas o documentos a su nombre, es el momento de reasignarlos.
      </p>
      {acknowledge.error && (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(acknowledge.error, 'No se pudo marcar como visto')}
        </p>
      )}
      {request.status === 'PENDING' && (
        <div className="flex justify-end">
          <Button type="button" disabled={acknowledge.isPending} onClick={() => acknowledge.mutate()}>
            {acknowledge.isPending ? 'Guardando…' : 'Marcar como visto'}
          </Button>
        </div>
      )}
    </section>
  );
}

function ColleagueRoles({ request }: { request: PendingAccessRequest }) {
  const roles = request.colleagueRoles ?? [];
  const position = request.employee?.position;
  if (!position) return null;
  return (
    <p className="mb-4 text-sm text-muted-foreground">
      {roles.length === 0
        ? `Nadie más con el puesto ${position} tiene acceso al sistema.`
        : `Otros con el puesto ${position} tienen: ${roles
            .map((r) => `${r.name} (${r.users})`)
            .join(', ')}. Es solo una referencia: elegí lo que corresponda.`}
    </p>
  );
}

interface AccountSectionProps {
  request: PendingAccessRequest;
  choices: AccountChoice[];
  account: AccountChoice;
  onAccount: (value: AccountChoice) => void;
  email: string;
  onEmail: (value: string) => void;
  userId: string;
  onUserId: (value: string) => void;
}

function AccountSection({
  request,
  choices,
  account,
  onAccount,
  email,
  onEmail,
  userId,
  onUserId,
}: AccountSectionProps) {
  const personalEmail = request.employee?.personalEmail;
  const previous = request.previousAccount;
  const linkable = request.linkableUsers ?? [];
  const linked = linkable.find((u) => u.id === userId);

  return (
    <section className={SECTION}>
      <h3 className={TITLE}>Cuenta</h3>
      <div className="max-w-md space-y-4">
        {choices.length > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor="access-account">Cómo darle la cuenta</Label>
            <Select value={account} onValueChange={(v) => v && onAccount(v as AccountChoice)}>
              <SelectTrigger id="access-account" className="w-full">
                <span className="flex-1 truncate text-left text-sm">{ACCOUNT_CHOICE_LABEL[account]}</span>
              </SelectTrigger>
              <SelectContent>
                {choices.map((choice) => (
                  <SelectItem key={choice} value={choice}>
                    {ACCOUNT_CHOICE_LABEL[choice]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {account === 'REACTIVATE' && previous && (
          <p className="rounded-lg bg-muted/30 px-4 py-3 text-sm text-foreground">
            Tuvo la cuenta {previous.email}, desactivada desde su baja. Vuelve a funcionar con una contraseña temporal
            nueva y solo con los roles que elijas ahora.
          </p>
        )}

        {account === 'LINK' ? (
          <div className="space-y-1.5">
            <Label htmlFor="access-user">
              Cuenta a vincular <span className="text-destructive">*</span>
            </Label>
            <Select value={userId || 'none'} onValueChange={(v) => onUserId(v && v !== 'none' ? v : '')}>
              <SelectTrigger id="access-user" className="w-full">
                <span className="flex-1 truncate text-left text-sm">
                  {linked ? `${fullName(linked)} · ${linked.email}` : '— Elegí una cuenta —'}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— Elegí una cuenta —</SelectItem>
                {linkable.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {fullName(u)} · {u.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Cuentas activas de la empresa que no tienen legajo. Conserva su contraseña y lo que ya podía hacer; se
              le suma lo que elijas abajo.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="access-email">
              Correo de la cuenta {account === 'NEW' && <span className="text-destructive">*</span>}
            </Label>
            <Input
              id="access-email"
              type="email"
              required={account === 'NEW'}
              value={email}
              onChange={(e) => onEmail(e.target.value)}
              placeholder={account === 'REACTIVATE' && previous ? previous.email : 'empleado@empresa.com'}
            />
            <p className="text-xs text-muted-foreground">
              {account === 'NEW'
                ? 'Con este correo ingresa, y ahí le llega la contraseña temporal. El usuario se genera con su nombre.'
                : 'Dejalo vacío para seguir con el mismo correo. Ahí le llega la contraseña temporal.'}
            </p>
            {personalEmail && email.trim() !== personalEmail && (
              <Button type="button" variant="outline" size="sm" onClick={() => onEmail(personalEmail)}>
                Usar el correo personal
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function AccessRequestDetail({ request, onDone }: { request: PendingAccessRequest; onDone: () => void }) {
  const queryClient = useQueryClient();
  const held = useHeldPermissions();
  const review = request.kind === 'REVIEW';
  const choices = accountChoices(request);
  const [account, setAccount] = useState<ApprovalDraft['account']>(review ? 'REVIEW' : choices[0]);
  const [email, setEmail] = useState('');
  const [userId, setUserId] = useState('');
  // En una revisión se parte de lo que la cuenta puede hacer hoy.
  const [roleIds, setRoleIds] = useState<Set<string>>(() => new Set(request.currentAccess?.roleIds));
  const [permissions, setPermissions] = useState<Set<string>>(() => new Set(request.currentAccess?.permissions));
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');

  const pending = request.status === 'PENDING' && request.kind !== 'TERMINATION';
  const { data: allRoles = [], isLoading: loadingRoles } = useQuery({
    queryKey: ['roles'],
    queryFn: rolesApi.list,
    enabled: pending,
  });
  const roles = offeredRoles(allRoles, held);
  const rolePermissions = roles.filter((r) => roleIds.has(r.id)).flatMap(roleKeys);
  // Lo que ya da el rol no hace falta darlo aparte.
  const extras = [...permissions].filter((key) => !rolePermissions.includes(key));
  const draft = { account, email, userId, roleIds: [...roleIds], permissions: extras };
  const problem = approvalProblem(draft);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['access-requests'] });
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['hr-employees'] });
    void queryClient.invalidateQueries({ queryKey: ['hr-employee'] });
  };

  const approve = useMutation({
    mutationFn: () => accessRequestsApi.approve(request.id, approvalPayload(draft)),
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

  if (request.kind === 'TERMINATION') {
    return (
      <div className="space-y-4">
        <Summary request={request} />
        <TerminationNotice request={request} onDone={onDone} />
      </div>
    );
  }

  if (approve.data) {
    return (
      <section className={`${SECTION} space-y-4`}>
        <h2 className="text-lg font-semibold text-foreground">
          {review ? `Se guardaron los permisos de ${employeeName(request)}` : `${employeeName(request)} ya tiene acceso`}
        </h2>
        {approve.data.emailDelivery ? (
          <PasswordEmailNotice
            userId={approve.data.userId}
            email={approve.data.email}
            delivery={approve.data.emailDelivery}
          />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {review
              ? `Sigue entrando con la cuenta ${approve.data.email} y su contraseña de siempre.`
              : `Se vinculó la cuenta ${approve.data.email}: entra con su contraseña de siempre.`}
          </p>
        )}
        <Button onClick={onDone}>Volver a solicitudes</Button>
      </section>
    );
  }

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
          {review ? (
            <ReviewChange request={request} />
          ) : (
          <AccountSection
            request={request}
            choices={choices}
            account={account as AccountChoice}
            onAccount={setAccount}
            email={email}
            onEmail={setEmail}
            userId={userId}
            onUserId={setUserId}
          />
          )}

          <section className={SECTION}>
            <h3 className={TITLE}>Roles</h3>
            <ColleagueRoles request={request} />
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
              <Label htmlFor="access-reason">{review ? 'Por qué se descarta' : 'Motivo del rechazo'}</Label>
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
                  {reject.isPending ? 'Guardando…' : review ? 'Confirmar descarte' : 'Confirmar rechazo'}
                </Button>
              </div>
            </section>
          ) : (
            <div className="flex items-center justify-end gap-2">
              {problem && <p className="mr-auto text-sm text-muted-foreground">{problem}</p>}
              <Button type="button" variant="outline" disabled={busy} onClick={() => setRejecting(true)}>
                {review ? 'Descartar revisión' : 'Rechazar'}
              </Button>
              <Button type="submit" disabled={busy || problem !== null}>
                {approve.isPending ? 'Guardando…' : APPROVE_LABEL[account]}
              </Button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
