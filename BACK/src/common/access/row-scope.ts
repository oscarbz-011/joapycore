import type { Permission } from '../constants/permissions.constant';

/** Qué registros de la empresa ve un usuario. */
export type RowScope =
  | { kind: 'all' }
  | { kind: 'branch'; branchIds: string[] }
  | { kind: 'own'; userId: string };

/**
 * Los permisos que dan cada alcance sobre un tipo de registro. Cada módulo
 * declara los suyos en el manifiesto; el rol de cada empresa elige cuál da.
 */
export interface RowScopeRule {
  /** Para los mensajes y los tests. */
  name: string;
  all: Permission;
  branch?: Permission;
  own?: Permission;
}

export interface ScopedUser {
  sub: string;
  permissions: string[];
  branchIds?: string[];
}

export function defineRowScope(rule: RowScopeRule): RowScopeRule {
  return rule;
}

export function scopePermissions(rule: RowScopeRule): Permission[] {
  return [rule.all, rule.branch, rule.own].filter(
    (p): p is Permission => p !== undefined,
  );
}

/** El alcance más amplio que le dan sus permisos; null si no tiene ninguno. */
export function resolveRowScope(
  user: ScopedUser,
  rule: RowScopeRule,
): RowScope | null {
  const has = (p?: Permission) =>
    p !== undefined && user.permissions.includes(p);
  if (has(rule.all)) return { kind: 'all' };
  if (has(rule.branch)) {
    return { kind: 'branch', branchIds: user.branchIds ?? [] };
  }
  if (has(rule.own)) return { kind: 'own', userId: user.sub };
  return null;
}

/**
 * Campos del registro, con punto para llegar a un modelo relacionado
 * (`purchaseOrder.branchId`). Un alcance sin su campo es un error de código.
 */
export interface ScopeFields {
  branch?: string;
  owner?: string;
}

function nested(path: string, value: unknown): Record<string, unknown> {
  return path
    .split('.')
    .reduceRight<unknown>((inner, key) => ({ [key]: inner }), value) as Record<
    string,
    unknown
  >;
}

function fieldFor(
  scope: RowScope,
  fields: ScopeFields,
  key: keyof ScopeFields,
): string {
  const field = fields[key];
  if (!field) throw new Error(`Alcance ${scope.kind} sin campo ${key}`);
  return field;
}

/**
 * El filtro de Prisma del alcance. `ownerId` reemplaza al usuario cuando el
 * dueño se guarda con otro id (el legajo del repartidor, por ejemplo).
 */
export function scopeWhere<W extends object>(
  scope: RowScope,
  fields: ScopeFields,
  ownerId?: string | null,
): W {
  switch (scope.kind) {
    case 'all':
      return {} as W;
    case 'branch':
      return nested(fieldFor(scope, fields, 'branch'), {
        in: scope.branchIds,
      }) as W;
    case 'own':
      // Sin id de dueño (un usuario sin legajo) no hay nada propio.
      return nested(
        fieldFor(scope, fields, 'owner'),
        ownerId === undefined ? scope.userId : (ownerId ?? NO_OWNER),
      ) as W;
  }
}

// Ningún id real coincide: deja la consulta vacía sin romper el tipo.
const NO_OWNER = '00000000-0000-0000-0000-000000000000';

/** Si un registro ya leído entra en el alcance. */
export function scopeAllows(
  scope: RowScope,
  record: { branchId?: string | null; ownerId?: string | null },
  ownerId?: string | null,
): boolean {
  switch (scope.kind) {
    case 'all':
      return true;
    case 'branch':
      return (
        record.branchId != null && scope.branchIds.includes(record.branchId)
      );
    case 'own': {
      const owner = ownerId === undefined ? scope.userId : ownerId;
      return owner != null && record.ownerId === owner;
    }
  }
}
