import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import type { Permission } from '../constants/permissions.constant';
import { resolveAccessRule } from '../guards/access-rule';
import {
  controllerRoutes,
  type ControllerRoute,
} from '../guards/controller-routes.testing';
import { MODULE_REGISTRY } from '../modules/module-registry';
import type { RowScopeRule } from './row-scope';
import { NO_ROW_SCOPE_KEY, type ScopeParam } from './scope.decorator';

const RULES = MODULE_REGISTRY.flatMap((m) => m.rowScopes ?? []);

function scopeParams(route: ControllerRoute): ScopeParam[] {
  const args = (Reflect.getMetadata(
    ROUTE_ARGS_METADATA,
    route.controller,
    route.key,
  ) ?? {}) as Record<string, { data?: unknown }>;
  return Object.values(args)
    .map((arg) => arg.data)
    .filter((data): data is ScopeParam =>
      Boolean(data && typeof data === 'object' && 'rule' in data),
    );
}

describe('alcance de filas en los endpoints', () => {
  const routes = controllerRoutes();
  const narrower = new Map<Permission, RowScopeRule>();
  for (const rule of RULES) {
    for (const p of [rule.branch, rule.own]) if (p) narrower.set(p, rule);
  }

  it('declares each narrower permission in a single rule', () => {
    const declared = RULES.flatMap((r) =>
      [r.branch, r.own].filter((p) => p !== undefined),
    );
    expect(declared.length).toBe(new Set(declared).size);
  });

  // Quien entra con "lo mío" o "mi sucursal" no puede llegar a una ruta que
  // devuelve todo.
  it('applies the scope wherever a narrower permission gets in', () => {
    const unscoped = routes.flatMap((route) => {
      const access = resolveAccessRule(route.handler, route.controller);
      if (!access || !('permissions' in access)) return [];
      if (Reflect.getMetadata(NO_ROW_SCOPE_KEY, route.handler)) return [];
      const params = scopeParams(route);
      return access.permissions
        .filter((p) => narrower.has(p))
        .filter((p) => !params.some((s) => s.rule === narrower.get(p)))
        .map((p) => `${route.name} (${p})`);
    });
    expect(unscoped).toEqual([]);
  });

  it('only scopes by rules declared in a manifest', () => {
    const undeclared = routes.flatMap((route) =>
      scopeParams(route)
        .filter((s) => !RULES.includes(s.rule))
        .map((s) => `${route.name} (${s.rule.name})`),
    );
    expect(undeclared).toEqual([]);
  });
});
