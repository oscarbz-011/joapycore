import type { PasswordDelivery } from './api/users';
import { ALL_PERMISSIONS } from './permissions';
import { withNarrowerScopes } from './row-scopes';

const CATALOG = new Set<string>(ALL_PERMISSIONS.map((p) => p.key));

/**
 * Espejo, solo para la pantalla, de las reglas que aplica el backend: nadie
 * otorga permisos que no tiene. El Owner tiene todos en su sesión; una clave
 * que ya salió del catálogo no habilita nada y no cuenta. Quien ve todo puede
 * dar las versiones acotadas de lo mismo.
 */
export function canGrant(held: readonly string[], keys: readonly string[]): boolean {
  const own = withNarrowerScopes(held);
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

export function deliveryMessage(
  delivery: PasswordDelivery | undefined,
  email: string,
): { ok: boolean; text: string } {
  switch (delivery) {
    case 'SENT':
      return {
        ok: true,
        text: `Se envió una contraseña temporal a ${email}. Vence en 24 horas y hay que cambiarla al ingresar.`,
      };
    case 'UNKNOWN':
      return {
        ok: false,
        text: `No se pudo confirmar si el correo a ${email} salió. Si no le llega, reenvialo: la contraseña anterior deja de servir.`,
      };
    default:
      return { ok: false, text: `No se pudo enviar el correo a ${email}. Revisá la dirección y reenvialo.` };
  }
}
