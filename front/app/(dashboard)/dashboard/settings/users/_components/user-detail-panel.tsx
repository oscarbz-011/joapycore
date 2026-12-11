'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, X } from 'lucide-react';
import { usersApi, type UserResponse } from '../../../../../../lib/api/users';
import { rolesApi } from '../../../../../../lib/api/roles';
import { branchesApi } from '@/lib/api/branches';
import { PermissionPicker } from '@/components/settings/permission-picker';
import { useHeldPermissions, usePermission } from '@/lib/permissions';
import { canGrant, offeredRoles, roleKeys } from '@/lib/account-policy';
import { apiErrorMessage } from '@/lib/api/api-error';
import { PasswordEmailNotice } from '@/components/password-email-notice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { UserStatusBadge } from './user-status-badge';
import { VisibleBranchesSection } from './visible-branches-section';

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

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const hasChanges =
    JSON.stringify([...selected].sort()) !==
    JSON.stringify([...extraPermissions].sort());

  return (
    <div className="space-y-1">
      <PermissionPicker
        rolePermissions={rolePermissions}
        selected={selected}
        onToggle={toggle}
        held={held}
        current={extraPermissions}
      />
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
  const canReadBranches = usePermission('branches:read');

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

  const showBranches = editable && canUpdate && canReadBranches;
  const { data: branches = [], isLoading: branchesLoading } = useQuery({
    queryKey: ['branches'],
    queryFn: branchesApi.listBranches,
    enabled: showBranches,
  });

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

  const [newEmail, setNewEmail] = useState(user.email);
  const correctEmailMutation = useMutation({
    mutationFn: () => usersApi.correctEmail(user.id, newEmail.trim()),
    onSuccess: invalidate,
  });

  const sent = correctEmailMutation.data ?? resetPasswordMutation.data;
  // El correo mal escrito se corrige hasta el primer ingreso; después es de la persona.
  const neverUsed = !effectiveUser.lastLoginAt;

  const assignRolesMutation = useMutation({
    mutationFn: (roleIds: string[]) => usersApi.assignRoles(user.id, roleIds),
    onSuccess: invalidate,
  });

  const setPermissionsMutation = useMutation({
    mutationFn: (permissions: string[]) =>
      usersApi.setExtraPermissions(user.id, permissions),
    onSuccess: invalidate,
  });

  const setBranchesMutation = useMutation({
    mutationFn: (branchIds: string[]) => usersApi.setVisibleBranches(user.id, branchIds),
    onSuccess: invalidate,
  });

  const failure = [
    setBranchesMutation,
    deactivateMutation,
    reactivateMutation,
    resetPasswordMutation,
    correctEmailMutation,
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
              <p className="text-xs text-muted-foreground">{effectiveUser.email}</p>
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

              {sent ? (
                <div className="mt-2">
                  <PasswordEmailNotice
                    userId={user.id}
                    email={effectiveUser.email}
                    delivery={sent.emailDelivery}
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
                      ? 'Enviale una nueva para que pueda ingresar.'
                      : 'Está en el correo que recibió.'}
                  </p>
                </div>
              ) : null}

              <p className="mt-3 text-xs text-muted-foreground">
                Envía una contraseña temporal a {effectiveUser.email}. Vence en 24 horas, hay que cambiarla al ingresar
                y la anterior deja de servir.
              </p>
              <button
                type="button"
                onClick={() => {
                  correctEmailMutation.reset();
                  resetPasswordMutation.mutate();
                }}
                disabled={resetPasswordMutation.isPending}
                className="mt-2 rounded-lg border border-border bg-card px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted/20 disabled:opacity-50"
              >
                {resetPasswordMutation.isPending ? 'Enviando...' : 'Enviar nueva contraseña'}
              </button>
            </div>
          )}

          {/* Correo */}
          {editable && canUpdate && neverUsed && (
            <form
              className="space-y-2 border-b border-border px-6 py-4"
              onSubmit={(e) => {
                e.preventDefault();
                correctEmailMutation.mutate();
              }}
            >
              <Label htmlFor="user-email">Correo</Label>
              <Input
                id="user-email"
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Todavía no ingresó, así que podés corregirlo. Se le envía una contraseña nueva a esa dirección.
              </p>
              {newEmail.trim() !== effectiveUser.email && (
                <Button type="submit" size="sm" disabled={correctEmailMutation.isPending}>
                  {correctEmailMutation.isPending ? 'Guardando…' : 'Corregir y enviar contraseña'}
                </Button>
              )}
            </form>
          )}

          {showBranches && userDetail && (
            <VisibleBranchesSection
              key={userDetail.visibleBranchIds.join()}
              branches={branches}
              isLoading={branchesLoading}
              ownBranchId={userDetail.branchId}
              visibleBranchIds={userDetail.visibleBranchIds}
              onSave={(ids) => setBranchesMutation.mutate(ids)}
              saving={setBranchesMutation.isPending}
            />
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
