import type { TempPasswordDelivery } from './api/users';
import { ALL_PERMISSIONS } from './permissions';

const CATALOG = new Set<string>(ALL_PERMISSIONS.map((p) => p.key));

/**
 * Espejo, solo para la pantalla, de las reglas que aplica el backend: nadie
 * otorga permisos que no tiene. El Owner tiene todos en su sesión; una clave
 * que ya salió del catálogo no habilita nada y no cuenta.
 */
export function canGrant(held: readonly string[], keys: readonly string[]): boolean {
  const own = new Set(held);
  return keys.every((key) => own.has(key) || !CATALOG.has(key));
}

interface RoleLike {
  isSystem?: boolean;
  rolePermissions?: Array<{ permission: { key: string } }>;
}

export function roleKeys(role: RoleLike): string[] {
  return (role.rolePermissions ?? []).map((rp) => rp.permission.key);
}

export function canGrantRole(held: readonly string[], role: RoleLike): boolean {
  return !role.isSystem && canGrant(held, roleKeys(role));
}

/** Los roles para ofrecer: los que se pueden otorgar y los que ya están puestos. */
export function offeredRoles<T extends RoleLike & { id: string }>(
  roles: readonly T[],
  held: readonly string[],
  currentIds: readonly string[] = [],
): T[] {
  return roles.filter((role) => currentIds.includes(role.id) || canGrantRole(held, role));
}

export const ROLE_PENDING_WARNING =
  'La cuenta quedó sin el rol del cargo porque tiene permisos que vos no tenés. Pedile a quien administra usuarios que se lo asigne.';

export function deliveryMessage(
  delivery: TempPasswordDelivery | undefined,
  email: string,
): { ok: boolean; text: string } {
  switch (delivery) {
    case 'SENT':
      return { ok: true, text: `También se envió a ${email}.` };
    case 'UNKNOWN':
      return {
        ok: false,
        text: `No se pudo confirmar si el correo a ${email} salió. Copiala por si no le llega.`,
      };
    case 'NOT_CONFIGURED':
      return {
        ok: false,
        text: 'No se envió por correo porque el sistema no tiene un remitente configurado. Pasásela vos.',
      };
    default:
      return { ok: false, text: `No se pudo enviar a ${email}. Copiala y pasásela vos.` };
  }
}
