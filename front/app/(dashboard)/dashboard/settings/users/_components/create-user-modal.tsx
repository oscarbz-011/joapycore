'use client';

import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { usersApi, type CreateUserPayload, type IssuedTempPassword } from '../../../../../../lib/api/users';
import { Button } from '@/components/ui/button';
import { TempPasswordNotice } from '@/components/temp-password-notice';
import { offeredRoles } from '@/lib/account-policy';
import { apiErrorMessage } from '@/lib/api/api-error';
import { useHeldPermissions, usePermission } from '@/lib/permissions';

// ── Username preview ──────────────────────────────────────────────────────────

function buildUsernamePreview(firstName: string, lastName: string): string {
  const norm = (s: string) =>
    s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  const f = norm(firstName);
  const l = norm(lastName);
  return f && l ? `${f}.${l}` : f || l || '';
}

// ── Schema ────────────────────────────────────────────────────────────────────

const schema = z.object({
  firstName: z.string().min(1, 'Requerido'),
  lastName: z.string().min(1, 'Requerido'),
  email: z.string().email('Email inválido'),
  roleIds: z.array(z.string()).optional(),
});

type FormValues = z.infer<typeof schema>;

interface Props {
  onClose: () => void;
}

const inputClass =
  'w-full rounded-lg border border-border bg-card text-foreground px-3 py-2 text-sm placeholder:text-muted-foreground/60 outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30';
const labelClass = 'mb-1.5 block text-xs font-medium text-muted-foreground';

export function CreateUserModal({ onClose }: Props) {
  const queryClient = useQueryClient();
  const overlayRef = useRef<HTMLDivElement>(null);

  const [issued, setIssued] = useState<
    (IssuedTempPassword & { email: string; warning?: string }) | null
  >(null);
  const held = useHeldPermissions();
  const canAssignRoles = usePermission('roles:manage') && held.includes('users:update');

  const { data: allRoles = [] } = useQuery({
    queryKey: ['roles'],
    queryFn: usersApi.listRoles,
    enabled: canAssignRoles,
  });
  const roles = canAssignRoles ? offeredRoles(allRoles, held) : [];

  const {
    register,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: '', lastName: '', email: '', roleIds: [] },
  });

  const firstName = watch('firstName');
  const lastName = watch('lastName');
  const usernamePreview = buildUsernamePreview(firstName, lastName);

  // La cuenta ya existe y su clave se muestra una sola vez: si el rol falla se
  // avisa, sin perder la clave.
  async function assignRoles(userId: string, roleIds?: string[]): Promise<string | undefined> {
    if (!roleIds || roleIds.length === 0) return undefined;
    try {
      await usersApi.assignRoles(userId, roleIds);
      return undefined;
    } catch (err) {
      return `La cuenta se creó, pero sin el rol elegido: ${apiErrorMessage(err, 'no se pudo asignar')}.`;
    }
  }

  // ── Mutations ───────────────────────────────────────────────────────────────

  const createUserMutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload: CreateUserPayload = {
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
      };
      const user = await usersApi.create(payload);
      return { user, warning: await assignRoles(user.id, values.roleIds) };
    },
    onSuccess: ({ user, warning }) => {
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      setIssued({
        tempPassword: user.tempPassword,
        emailDelivery: user.emailDelivery,
        email: user.email,
        warning,
      });
    },
    onError: (err) => {
      setError('root', { message: apiErrorMessage(err, 'Error al crear el usuario') });
    },
  });

  function onSubmit(values: FormValues) {
    createUserMutation.mutate(values);
  }

  useEffect(() => {
    // Con la clave a la vista solo se cierra con el botón: no se vuelve a mostrar.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !issued && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, issued]);

  // ── Temp password screen ────────────────────────────────────────────────────

  if (issued) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div className="w-full max-w-sm space-y-4 rounded-2xl bg-card p-6 shadow-xl">
          <p className="text-sm font-semibold text-foreground">Usuario creado con éxito</p>
          <TempPasswordNotice
            password={issued.tempPassword}
            email={issued.email}
            delivery={issued.emailDelivery}
            warning={issued.warning}
          />
          <Button className="w-full" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>
    );
  }

  // ── Main modal ──────────────────────────────────────────────────────────────

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => e.target === overlayRef.current && onClose()}
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="text-base font-semibold text-foreground">Nuevo usuario</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-muted-foreground/60 hover:bg-muted/20 hover:text-muted-foreground">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 px-6 py-5">

          {/* Name */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Nombre</label>
              <input {...register('firstName')} className={inputClass} placeholder="Juan" />
              {errors.firstName && <p className="mt-1 text-xs text-destructive">{errors.firstName.message}</p>}
            </div>
            <div>
              <label className={labelClass}>Apellido</label>
              <input {...register('lastName')} className={inputClass} placeholder="García" />
              {errors.lastName && <p className="mt-1 text-xs text-destructive">{errors.lastName.message}</p>}
            </div>
          </div>

          {/* Username preview */}
          {usernamePreview && (
            <div className="rounded-lg border border-border bg-muted/30 px-3 py-2">
              <p className="text-xs text-muted-foreground/60">Usuario generado automáticamente</p>
              <p className="mt-0.5 font-mono text-sm font-medium text-foreground">{usernamePreview}</p>
            </div>
          )}

          {/* Email */}
          <div>
            <label className={labelClass}>Email</label>
            <input {...register('email')} type="email" className={inputClass} placeholder="usuario@empresa.com" />
            {errors.email && <p className="mt-1 text-xs text-destructive">{errors.email.message}</p>}
          </div>

          {/* Password info */}
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <p className="text-xs text-muted-foreground">
              La contraseña temporal se genera automáticamente: se muestra una sola vez al finalizar y se envía a este
              correo. Válida por 24 horas.
            </p>
          </div>

          {/* Roles */}
          {roles.length > 0 && (
            <div>
              <label className={labelClass}>Rol (opcional)</label>
              <div className="space-y-1.5 rounded-lg border border-border p-3">
                {roles.map((role) => (
                  <label key={role.id} className="flex cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      value={role.id}
                      {...register('roleIds')}
                      className="h-4 w-4 rounded border-border accent-primary"
                    />
                    <span className="text-sm text-muted-foreground">{role.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {errors.root && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {errors.root.message}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:bg-muted/20"
            >
              Cancelar
            </button>
            <Button
              type="submit"
              disabled={isSubmitting || createUserMutation.isPending}
            >
              {isSubmitting || createUserMutation.isPending ? 'Creando...' : 'Crear usuario'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
