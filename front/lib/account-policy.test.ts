import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserDetailPanel } from '@/app/(dashboard)/dashboard/settings/users/_components/user-detail-panel';
import { TempPasswordNotice } from '@/components/temp-password-notice';
import { canGrant, canGrantRole, deliveryMessage, offeredRoles } from './account-policy';
import type { UserResponse } from './api/users';

const role = (id: string, keys: string[], isSystem = false) => ({
  id,
  name: id,
  isSystem,
  tenantId: 't1',
  rolePermissions: keys.map((key) => ({ permission: { key } })),
});

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  issued: undefined as { tempPassword: string; emailDelivery: 'SENT' } | undefined,
  roles: [] as unknown[],
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ jwtPayload: { permissions: state.permissions } }),
}));

vi.mock('./auth-context', () => ({
  useAuth: () => ({ jwtPayload: { permissions: state.permissions } }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey, enabled }: { queryKey: unknown[]; enabled?: boolean }) => ({
    data: enabled !== false && queryKey[0] === 'roles' ? state.roles : undefined,
  }),
  useQueryClient: () => ({ invalidateQueries: () => Promise.resolve() }),
  useMutation: () => ({
    isPending: false,
    isError: false,
    data: state.issued,
    mutate: () => undefined,
  }),
}));

describe('canGrant', () => {
  it('only lets someone grant what they hold', () => {
    expect(canGrant(['sales:read'], ['sales:read'])).toBe(true);
    expect(canGrant(['sales:read'], ['sales:read', 'users:read'])).toBe(false);
    expect(canGrant([], [])).toBe(true);
  });

  it('ignores keys that left the catalog', () => {
    expect(canGrant([], ['retired:permission'])).toBe(true);
  });

  it('never offers the system role', () => {
    expect(canGrantRole(['sales:read'], role('owner', [], true))).toBe(false);
  });

  it('offers the roles within reach and keeps the ones already set', () => {
    const roles = [role('seller', ['sales:read']), role('admin', ['users:read'])];

    expect(offeredRoles(roles, ['sales:read']).map((r) => r.id)).toEqual(['seller']);
    expect(offeredRoles(roles, ['sales:read'], ['admin']).map((r) => r.id)).toEqual(['seller', 'admin']);
  });
});

describe('TempPasswordNotice', () => {
  const render = (delivery?: 'SENT' | 'UNKNOWN' | 'FAILED' | 'NOT_CONFIGURED', warning?: string) =>
    renderToStaticMarkup(
      createElement(TempPasswordNotice, {
        password: 'Tmp-1',
        email: 'ana@company.com',
        delivery,
        warning,
      }),
    );

  it('shows the password and says it is the only time', () => {
    const html = render('SENT');

    expect(html).toContain('Tmp-1');
    expect(html).toContain('no se vuelve a mostrar');
    expect(html).toContain('También se envió a ana@company.com.');
  });

  it.each([
    ['UNKNOWN', 'No se pudo confirmar'],
    ['FAILED', 'No se pudo enviar'],
    ['NOT_CONFIGURED', 'no tiene un remitente configurado'],
    [undefined, 'No se pudo enviar'],
  ] as const)('tells the truth when the email did not go out: %s', (delivery, text) => {
    expect(render(delivery)).toContain(text);
    expect(deliveryMessage(delivery, 'ana@company.com').ok).toBe(false);
  });

  it('adds what was left undone', () => {
    expect(render('SENT', 'Quedó sin el rol')).toContain('Quedó sin el rol');
  });
});

describe('UserDetailPanel', () => {
  const user: UserResponse = {
    id: 'u1',
    email: 'ana@company.com',
    username: 'ana.lopez',
    firstName: 'Ana',
    lastName: 'López',
    phone: null,
    status: 'ACTIVE',
    mustChangePassword: true,
    tempPasswordExpiresAt: '2999-01-01T00:00:00.000Z',
    tenantId: 't1',
    roles: [{ id: 'seller', name: 'Vendedor', isSystem: false }],
    extraPermissions: [],
    createdAt: '2026-09-22T00:00:00.000Z',
    updatedAt: '2026-09-22T00:00:00.000Z',
  };
  const render = (props: Partial<UserResponse> = {}, currentUserId = 'me') =>
    renderToStaticMarkup(
      createElement(UserDetailPanel, {
        user: { ...user, ...props },
        currentUserId,
        onClose: () => undefined,
      }),
    );
  const actions = ['Desactivar', 'Generar nueva contraseña', 'Permisos adicionales'];

  beforeEach(() => {
    state.permissions = ['users:read', 'users:update', 'users:deactivate', 'roles:manage', 'sales:read'];
    state.roles = [role('seller', ['sales:read']), role('reports', ['reports:read'])];
    state.issued = undefined;
  });

  it('lets someone manage an account within their permissions', () => {
    const html = render();

    for (const action of actions) expect(html).toContain(action);
    expect(html).toContain('Todavía no cambió su contraseña temporal');
    expect(html).not.toContain('>reports<');
  });

  it.each([
    ['the Owner', { roles: [{ id: 'owner', name: 'Owner', isSystem: true }] }, 'solo la modifica el Owner'],
    ['someone with more permissions', { extraPermissions: ['reports:read'] }, 'permisos que vos no tenés'],
  ])('offers nothing to change on %s', (_, props, reason) => {
    const html = render(props);

    expect(html).toContain(reason);
    for (const action of actions) expect(html).not.toContain(action);
  });

  it('offers nothing to change on oneself', () => {
    const html = render({}, 'u1');

    for (const action of actions) expect(html).not.toContain(action);
  });

  it('shows the new password right after generating it', () => {
    state.issued = { tempPassword: 'Tmp-New1', emailDelivery: 'SENT' };

    expect(render()).toContain('Tmp-New1');
  });

  it('only offers each action to who has its permission', () => {
    state.permissions = ['users:read', 'sales:read'];

    const html = render();
    for (const action of actions) expect(html).not.toContain(action);
  });
});
