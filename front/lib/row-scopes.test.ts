import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS } from './permissions';
import { ROW_SCOPES, readPermissions, withNarrowerScopes } from './row-scopes';

describe('row scopes', () => {
  it('only names permissions of the catalog', () => {
    const catalog = new Set(ALL_PERMISSIONS.map((p) => p.key));
    const keys = ROW_SCOPES.flatMap((r) => [r.all, r.branch, r.own]).filter(Boolean);
    expect(keys.filter((key) => !catalog.has(key as string))).toEqual([]);
  });

  it('opens a screen with the read of everything or any narrower one', () => {
    expect(readPermissions('sales:read')).toEqual([
      'sales:read',
      'sales:read:branch',
      'sales:read:own',
    ]);
    expect(readPermissions('customers:read')).toEqual(['customers:read']);
  });

  it('treats seeing everything as seeing the branches and one own records', () => {
    expect([...withNarrowerScopes(['sales:read'])].sort()).toEqual([
      'sales:read',
      'sales:read:branch',
      'sales:read:own',
    ]);
    expect(withNarrowerScopes(['sales:read:branch']).has('sales:read:own')).toBe(true);
    expect(withNarrowerScopes(['sales:read:own']).has('sales:read:branch')).toBe(false);
  });
});
