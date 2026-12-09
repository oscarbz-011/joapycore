import { ForbiddenException } from '@nestjs/common';
import type { JwtPayload } from '../types/jwt-payload.interface';
import {
  defineRowScope,
  resolveRowScope,
  scopeAllows,
  scopeWhere,
} from './row-scope';
import { scopeFor } from './scope.decorator';

const rule = defineRowScope({
  name: 'ventas',
  all: 'sales:read',
  branch: 'sales:read:branch',
  own: 'sales:read:own',
});

const user = (permissions: string[], branchIds = ['b1', 'b2']) =>
  ({ sub: 'u1', permissions, branchIds }) as JwtPayload;

describe('resolveRowScope', () => {
  it('gives the widest scope the permissions allow', () => {
    expect(
      resolveRowScope(user(['sales:read:own', 'sales:read']), rule),
    ).toEqual({ kind: 'all' });
    expect(
      resolveRowScope(user(['sales:read:own', 'sales:read:branch']), rule),
    ).toEqual({ kind: 'branch', branchIds: ['b1', 'b2'] });
    expect(resolveRowScope(user(['sales:read:own']), rule)).toEqual({
      kind: 'own',
      userId: 'u1',
    });
  });

  it('gives nothing without a read permission', () => {
    expect(resolveRowScope(user(['sales:create']), rule)).toBeNull();
  });

  it('sees no branch when none is assigned', () => {
    expect(resolveRowScope(user(['sales:read:branch'], []), rule)).toEqual({
      kind: 'branch',
      branchIds: [],
    });
  });
});

describe('scopeFor', () => {
  it('forbids reading without a read permission', () => {
    expect(() =>
      scopeFor(user(['sales:create']), { rule, whenNone: 'forbid' }),
    ).toThrow(ForbiddenException);
  });

  it('limits who acts without reading to what the route says', () => {
    expect(scopeFor(user([]), { rule, whenNone: 'own' })).toEqual({
      kind: 'own',
      userId: 'u1',
    });
    expect(scopeFor(user([]), { rule, whenNone: 'all' })).toEqual({
      kind: 'all',
    });
  });
});

describe('scopeWhere', () => {
  const fields = { branch: 'purchaseOrder.branchId', owner: 'sellerId' };

  it('filters nothing for all', () => {
    expect(scopeWhere({ kind: 'all' }, fields)).toEqual({});
  });

  it('filters by branch, through a relation if needed', () => {
    expect(scopeWhere({ kind: 'branch', branchIds: ['b1'] }, fields)).toEqual({
      purchaseOrder: { branchId: { in: ['b1'] } },
    });
  });

  it('filters by owner, with another id when given', () => {
    const own = { kind: 'own', userId: 'u1' } as const;
    expect(scopeWhere(own, fields)).toEqual({ sellerId: 'u1' });
    expect(scopeWhere(own, fields, 'emp-1')).toEqual({ sellerId: 'emp-1' });
  });

  it('matches nothing when the owner has no id', () => {
    const where = scopeWhere<{ sellerId: string }>(
      { kind: 'own', userId: 'u1' },
      fields,
      null,
    );
    expect(where.sellerId).not.toBe('u1');
    expect(where.sellerId).toBeTruthy();
  });

  it('fails loudly when the record has no field for the scope', () => {
    expect(() =>
      scopeWhere({ kind: 'own', userId: 'u1' }, { branch: 'branchId' }),
    ).toThrow('Alcance own sin campo owner');
  });
});

describe('scopeAllows', () => {
  it('checks a record already read', () => {
    const record = { branchId: 'b1', ownerId: 'u1' };
    expect(scopeAllows({ kind: 'all' }, record)).toBe(true);
    expect(scopeAllows({ kind: 'branch', branchIds: ['b1'] }, record)).toBe(
      true,
    );
    expect(scopeAllows({ kind: 'branch', branchIds: ['b2'] }, record)).toBe(
      false,
    );
    expect(scopeAllows({ kind: 'own', userId: 'u1' }, record)).toBe(true);
    expect(scopeAllows({ kind: 'own', userId: 'u2' }, record)).toBe(false);
  });

  it('never matches a record without branch or owner', () => {
    expect(scopeAllows({ kind: 'branch', branchIds: ['b1'] }, {})).toBe(false);
    expect(scopeAllows({ kind: 'own', userId: 'u1' }, {}, null)).toBe(false);
  });
});
