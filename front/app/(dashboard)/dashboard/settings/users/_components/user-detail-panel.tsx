'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, X, ChevronDown, ChevronRight } from 'lucide-react';
import { usersApi, type UserResponse } from '../../../../../../lib/api/users';
import { rolesApi } from '../../../../../../lib/api/roles';
import { PERMISSION_GROUPS, useHeldPermissions, usePermission } from '@/lib/permissions';
import { canGrant, offeredRoles, roleKeys } from '@/lib/account-policy';
import { apiErrorMessage } from '@/lib/api/api-error';
import { TempPasswordNotice } from '@/components/temp-password-notice';
import { UserStatusBadge } from './user-status-badge';

interface Props {
  user: UserResponse;
  currentUserId?: string;
  onClose: () => void;
}

function PermissionsAccordion({
  rolePermissions,
  extraPermissions,
  held,
  onSave,
  saving,
}: {
  rolePermissions: string[];
  extraPermissions: string[];
  held: string[];
  onSave: (keys: string[]) => void;
  saving: boolean;
}) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(extraPermissions));
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) { next.delete(key); } else { next.add(key); }
      return next;
    });

  const toggleGroup = (module: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(module)) { next.delete(module); } else { next.add(module); }
      return next;
    });

  const hasChanges =
    JSON.stringify([...selected].sort()) !==
    JSON.stringify([...extraPermissions].sort());

  return (
    <div className="space-y-1">
      {PERMISSION_GROUPS.map((group) => {
        const isOpen = openGroups.has(group.module);
        const groupExtras = group.permissions.filter((p) => selected.has(p.key));
        return (
          <div key={group.module} className="rounded-lg border border-border">
            <button
              type="button"
              onClick={() => toggleGroup(group.module)}
              className="flex w-full items-center justify-between px-3 py-2 text-left"
            >
              <span className="text-sm font-medium text-muted-foreground">{group.label}</span>
              <div className="flex items-center gap-2">
                {groupExtras.length > 0 && (
                  <span className="rounded-full bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground">
                    +{groupExtras.length}
                  </span>
                )}
                {isOpen ? (
                  <ChevronDown size={14} className="text-muted-foreground/60" />
                ) : (
                  <ChevronRight size={14} className="text-muted-foreground/60" />
                )}
              </div>
            </button>
            {isOpen && (
              <div className="border-t border-border px-3 py-2 space-y-1.5">
                {group.permissions.map((perm) => {
                  const fromRole = rolePermissions.includes(perm.key);
                  const isExtra = selected.has(perm.key);
                  const blocked =
                    !fromRole && !extraPermissions.includes(perm.key) && !canGrant(held, [perm.key]);
                  return (
                    <label
                      key={perm.key}
                      className={`flex items-center gap-2.5 ${fromRole || blocked ? 'opacity-60' : 'cursor-pointer'}`}
                    >
                      <input
                        type="checkbox"
                        checked={fromRole || isExtra}
                        disabled={fromRole || blocked}
                        onChange={() => toggle(perm.key)}
                        className="h-4 w-4 rounded border-border accent-primary"
                      />
                      <span className="flex-1 text-sm text-muted-foreground">{perm.label}</span>
                      {fromRole && (
                        <span className="text-xs text-muted-foreground/60">via rol</span>
                      )}
                      {blocked && (
                        <span className="text-xs text-muted-foreground/60">no lo tenés</span>
                      )}
                      {!fromRole && isExtra && (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400">extra</span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {hasChanges && (
        <button
          onClick={() => onSave([...selected])}
          disabled={saving}
          className="mt-2 w-full rounded-lg bg-primary py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? 'Guardando...' : 'Guardar permisos extra'}
        </button>
      )}
    </div>
  );
}

export function UserDetailPanel({ user, currentUserId, onClose }: Props) {
  const queryClient = useQueryClient();
  const [openedAt] = useState(() => new Date());
  const isSelf = user.id === currentUserId;
  const isOwner = user.roles.some((r) => r.isSystem);
  const held = useHeldPermissions();
  const canUpdate = usePermission('users:update');
  const canDeactivate = usePermission('users:deactivate');
  const canManageRoles = usePermission('roles:manage');

  const { data: userDetail } = useQuery({
    queryKey: ['users', user.id],
    queryFn: () => usersApi.getById(user.id),
  });

  const effectiveUser = userDetail ?? user;

  const { data: roles = [] } = useQuery({
    queryKey: ['roles'],
    queryFn: rolesApi.list,
    enabled: canManageRoles,
  });

  const currentRoleIds = effectiveUser.roles.map((r) => r.id);
  const assignableRoles = offeredRoles(roles, held, currentRoleIds).filter((r) => !r.isSystem);
  const [selectedRoleIds, setSelectedRoleIds] = useState<Set<string>>(
    () => new Set(user.roles.map((r) => r.id)),
  );

  const rolePermissions = roles
    .filter((r) => selectedRoleIds.has(r.id))
    .flatMap(roleKeys);

  // Con algún permiso que uno no tiene, la cuenta queda fuera de su alcance.
  const targetKeys = [
    ...roles.filter((r) => currentRoleIds.includes(r.id)).flatMap(roleKeys),
    ...effectiveUser.extraPermissions,
  ];
  const outOfReach = !isSelf && (isOwner || !canGrant(held, targetKeys));
  const editable = !isSelf && !outOfReach;

  const tempPasswordExpired =
    !!effectiveUser.tempPasswordExpiresAt &&
    new Date(effectiveUser.tempPasswordExpiresAt) < openedAt;

  const rolesChanged =
    JSON.stringify([...selectedRoleIds].sort()) !==
    JSON.stringify(user.roles.map((r) => r.id).sort());

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['users'] }),
      queryClient.invalidateQueries({ queryKey: ['users', user.id] }),
    ]);

  const deactivateMutation = useMutation({
    mutationFn: () => usersApi.deactivate(user.id),
    onSuccess: invalidate,
  });

  const reactivateMutation = useMutation({
    mutationFn: () => usersApi.reactivate(user.id),
    onSuccess: invalidate,
  });

  const resetPasswordMutation = useMutation({
    mutationFn: () => usersApi.resetPassword(user.id),
    onSuccess: invalidate,
  });

  const issued = resetPasswordMutation.data;

  const assignRolesMutation = useMutation({
    mutationFn: (roleIds: string[]) => usersApi.assignRoles(user.id, roleIds),
    onSuccess: invalidate,
  });

  const setPermissionsMutation = useMutation({
    mutationFn: (permissions: string[]) =>
      usersApi.setExtraPermissions(user.id, permissions),
    onSuccess: invalidate,
  });

  const failure = [
    deactivateMutation,
    reactivateMutation,
    resetPasswordMutation,
    assignRolesMutation,
    setPermissionsMutation,
  ].find((mutation) => mutation.isError)?.error;

  const toggleRole = (id: string) =>
    setSelectedRoleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <aside className="relative z-50 flex h-full w-full max-w-md flex-col bg-card shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted/30 text-sm font-semibold text-muted-foreground">
              {user.firstName[0]}
              {user.lastName[0]}
            </div>
            <div>
              <p className="font-semibold text-foreground">
                {user.firstName} {user.lastName}
              </p>
              <p className="text-xs text-muted-foreground">{user.email}</p>
              {user.username && (
                <p className="text-xs text-muted-foreground/60">@{user.username}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-muted-foreground/60 hover:bg-muted/20"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {failure && (
            <p
              role="alert"
              className="flex items-start gap-2 border-b border-border bg-destructive/10 px-6 py-3 text-sm text-destructive"
            >
              <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />
              {apiErrorMessage(failure, 'No se pudo guardar el cambio')}
            </p>
          )}
          {outOfReach && (
            <p className="border-b border-border bg-muted/30 px-6 py-3 text-xs text-muted-foreground">
              {isOwner
                ? 'La cuenta del Owner solo la modifica el Owner, desde su perfil.'
                : 'Este usuario tiene permisos que vos no tenés, así que no podés modificar su cuenta.'}
            </p>
          )}
          {/* Estado */}
          <div className="border-b border-border px-6 py-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-muted-foreground">Estado</p>
                <div className="mt-1">
                  <UserStatusBadge status={user.status} />
                </div>
              </div>
              {editable && canDeactivate && (
                <div className="flex flex-col items-end gap-2">
                  {user.status === 'ACTIVE' ? (
                    <button
                      type="button"
                      onClick={() => deactivateMutation.mutate()}
                      disabled={deactivateMutation.isPending}
                      className="rounded-lg border border-destructive/30 px-3 py-1.5 text-sm text-destructive hover:bg-destructive/10 disabled:opacity-50"
                    >
                      Desactivar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => reactivateMutation.mutate()}
                      disabled={reactivateMutation.isPending}
                      className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm text-emerald-600 hover:bg-emerald-50 dark:border-emerald-800/30 dark:text-emerald-400 dark:hover:bg-emerald-950/30 disabled:opacity-50"
                    >
                      Reactivar
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Contraseña */}
          {editable && canUpdate && (
            <div className="border-b border-border px-6 py-4">
              <p className="text-sm font-semibold text-foreground">Contraseña</p>

              {issued ? (
                <div className="mt-2">
                  <TempPasswordNotice
                    password={issued.tempPassword}
                    email={user.email}
                    delivery={issued.emailDelivery}
                  />
                </div>
              ) : effectiveUser.mustChangePassword ? (
                <div className="mt-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    {tempPasswordExpired
                      ? 'Contraseña temporal vencida'
                      : 'Todavía no cambió su contraseña temporal'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground/60">
                    {tempPasswordExpired
                      ? 'Generá una nueva para que el usuario pueda acceder.'
                      : 'Se mostró una sola vez, al generarla.'}
                  </p>
                </div>
              ) : null}

              <p className="mt-3 text-xs text-muted-foreground">
                {effectiveUser.mustChangePassword
                  ? 'Podés generar una contraseña nueva si el usuario perdió el acceso.'
                  : 'Genera una contraseña temporal que el usuario deberá cambiar al ingresar. Válida por 24 horas.'}{' '}
                Se muestra una vez y se envía a {user.email}.
              </p>
              <button
                type="button"
                onClick={() => resetPasswordMutation.mutate()}
                disabled={resetPasswordMutation.isPending}
                className="mt-2 rounded-lg border border-border bg-card px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted/20 disabled:opacity-50"
              >
                {resetPasswordMutation.isPending ? 'Generando...' : 'Generar nueva contraseña'}
              </button>
            </div>
          )}

          {/* Roles */}
          {editable && canUpdate && canManageRoles && (
          <div className="border-b border-border px-6 py-4">
            <p className="mb-3 text-sm font-semibold text-foreground">Roles</p>
            {assignableRoles.length === 0 ? (
              <p className="text-sm text-muted-foreground/60">No hay roles que puedas asignar</p>
            ) : (
              <div className="space-y-1.5">
                {assignableRoles.map((role) => (
                  <label key={role.id} className="flex cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={selectedRoleIds.has(role.id)}
                      onChange={() => toggleRole(role.id)}
                      className="h-4 w-4 rounded border-border accent-primary"
                    />
                    <span className="text-sm text-muted-foreground">{role.name}</span>
                  </label>
                ))}
              </div>
            )}
            {rolesChanged && (
              <button
                type="button"
                onClick={() => assignRolesMutation.mutate([...selectedRoleIds])}
                disabled={assignRolesMutation.isPending}
                className="mt-3 w-full rounded-lg bg-primary py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {assignRolesMutation.isPending ? 'Guardando...' : 'Guardar roles'}
              </button>
            )}
          </div>

          )}

          {/* Permisos adicionales */}
          {editable && canManageRoles && (
          <div className="px-6 py-4">
            <p className="mb-1 text-sm font-semibold text-foreground">Permisos adicionales</p>
            <p className="mb-3 text-xs text-muted-foreground">
              Permisos extra sobre los que otorga su rol. Los permisos de rol no se pueden quitar desde aquí.
            </p>
            <PermissionsAccordion
              rolePermissions={rolePermissions}
              extraPermissions={effectiveUser.extraPermissions}
              held={held}
              onSave={(keys) => setPermissionsMutation.mutate(keys)}
              saving={setPermissionsMutation.isPending}
            />
          </div>
          )}
        </div>
      </aside>
    </div>
  );
}
