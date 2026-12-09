import { declaredRules, resolveAccessRule } from './access-rule';
import { controllerRoutes } from './controller-routes.testing';

describe('regla de acceso de cada endpoint', () => {
  const all = controllerRoutes();

  it('finds the controllers', () => {
    expect(all.length).toBeGreaterThan(300);
  });

  it('every endpoint declares who can use it', () => {
    const missing = all
      .filter((r) => !resolveAccessRule(r.handler, r.controller))
      .map((r) => r.name);
    expect(missing).toEqual([]);
  });

  it('no method or controller declares two rules at once', () => {
    const ambiguous = all.flatMap((r) => [
      ...(declaredRules(r.handler).length > 1 ? [r.name] : []),
      ...(declaredRules(r.controller).length > 1
        ? [`${r.name} (controller)`]
        : []),
    ]);
    expect([...new Set(ambiguous)]).toEqual([]);
  });
});
