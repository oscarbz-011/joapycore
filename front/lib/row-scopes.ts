/** Cada lectura de todo con sus versiones acotadas: mi sucursal y lo mío. */
export const ROW_SCOPES: ReadonlyArray<{ all: string; branch?: string; own?: string }> = [
  { all: 'sales:read', branch: 'sales:read:branch', own: 'sales:read:own' },
  { all: 'collections:read', own: 'collections:read:own' },
  { all: 'logistics:read', own: 'logistics:read:own' },
  { all: 'pos:session:manage', own: 'pos:session:read:own' },
  { all: 'procurement:read', branch: 'procurement:read:branch' },
  { all: 'inventory:stock:read', branch: 'inventory:stock:read:branch' },
  { all: 'inventory:movements:read', branch: 'inventory:movements:read:branch' },
  { all: 'hr:read', branch: 'hr:read:branch' },
];

/** La lectura de todo y sus versiones acotadas: cualquiera abre la pantalla. */
export function readPermissions(all: string): string[] {
  const rule = ROW_SCOPES.find((r) => r.all === all);
  return rule ? [rule.all, rule.branch, rule.own].filter((p): p is string => !!p) : [all];
}

/** Ver todo incluye ver lo de las sucursales y lo propio. */
export function withNarrowerScopes(permissions: readonly string[]): Set<string> {
  const held = new Set(permissions);
  for (const { all, branch, own } of ROW_SCOPES) {
    if (held.has(all)) [branch, own].forEach((p) => p && held.add(p));
    if (branch && own && held.has(branch)) held.add(own);
  }
  return held;
}
