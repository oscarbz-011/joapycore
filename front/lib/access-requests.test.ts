import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessSection } from '@/app/(dashboard)/dashboard/hr/_access-section';
import { TerminationBanner } from '@/app/(dashboard)/dashboard/hr/_termination';
import { AccessRequestDetail } from '@/app/(dashboard)/dashboard/settings/access-requests/_detail';
import {
  accountChoices,
  approvalPayload,
  approvalProblem,
  canAskAccess,
  employeeAccess,
  type ApprovalDraft,
} from './access-requests';
import {
  ACCESS_REQUESTS_PATH,
  RESOLVE_ACCESS_PERMISSIONS,
  type AccessRequest,
  type EmployeeAccessRequest,
  type PendingAccessRequest,
} from './api/access-requests';
import type { Employee } from './api/hr';
import { checkRouteAccess } from './route-access';
import { WS_EVENT_MAP } from './ws-event-map';
import { buildNavigation } from '@/modules/navigation';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  approved: undefined as object | undefined,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ jwtPayload: { permissions: state.permissions } }),
}));
vi.mock('./auth-context', () => ({
  useAuth: () => ({ jwtPayload: { permissions: state.permissions } }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ enabled }: { enabled?: boolean }) => ({
    isLoading: false,
    data:
      enabled === false
        ? undefined
        : [
            { id: 'owner', name: 'Owner', isSystem: true, rolePermissions: [] },
            {
              id: 'seller',
              name: 'Vendedor',
              isSystem: false,
              rolePermissions: [{ permission: { key: 'sales:read' } }],
            },
            {
              id: 'manager',
              name: 'Gerente',
              isSystem: false,
              rolePermissions: [{ permission: { key: 'reports:read' } }],
            },
          ],
  }),
  useQueryClient: () => ({ invalidateQueries: () => Promise.resolve() }),
  useMutation: () => ({ isPending: false, isError: false, error: null, data: state.approved, mutate: () => undefined }),
}));

beforeEach(() => {
  state.permissions = [...RESOLVE_ACCESS_PERMISSIONS, 'sales:read'];
  state.approved = undefined;
});

const latest = (props: Partial<EmployeeAccessRequest> = {}): EmployeeAccessRequest => ({
  id: 'req-1',
  kind: 'ACCESS',
  status: 'PENDING',
  note: null,
  rejectionReason: null,
  createdAt: '2026-11-30T12:00:00.000Z',
  resolvedAt: null,
  ...props,
});

describe('employeeAccess', () => {
  const user = { email: 'ana@company.com', status: 'ACTIVE' };

  it.each([
    [{}, 'Sin acceso'],
    [{ accessRequest: latest() }, 'Solicitado'],
    [{ accessRequest: latest({ status: 'REJECTED' }) }, 'Rechazado'],
    [{ accessRequest: latest({ status: 'CANCELLED' }) }, 'Sin acceso'],
    [{ user }, 'Con acceso'],
    [{ user: { ...user, status: 'INACTIVE' } }, 'Cuenta desactivada'],
    // Tener cuenta le gana a un pedido viejo.
    [{ user, accessRequest: latest({ status: 'REJECTED' }) }, 'Con acceso'],
    // Una cuenta cerrada no le gana al pedido de reabrirla.
    [{ user: { ...user, status: 'INACTIVE' }, accessRequest: latest() }, 'Solicitado'],
    [{ user: { ...user, status: 'INACTIVE' }, accessRequest: latest({ status: 'REJECTED' }) }, 'Cuenta desactivada'],
    // Con la cuenta activa, solo una revisión pendiente cambia lo que se ve.
    [{ user, accessRequest: latest({ kind: 'REVIEW' }) }, 'Acceso en revisión'],
    [{ user, accessRequest: latest({ kind: 'REVIEW', status: 'APPROVED' }) }, 'Con acceso'],
    // El aviso de baja es para el administrador: RRHH ve la cuenta cerrada.
    [{ user: { ...user, status: 'INACTIVE' }, accessRequest: latest({ kind: 'TERMINATION' }) }, 'Cuenta desactivada'],
  ])('%o → %s', (employee, label) => {
    expect(employeeAccess(employee).label).toBe(label);
  });

  it('lets HR ask again for who works with a closed account', () => {
    const closed = employeeAccess({ user: { ...user, status: 'INACTIVE' } });

    expect(canAskAccess({ isActive: true }, closed)).toBe(true);
    expect(canAskAccess({ isActive: false }, closed)).toBe(false);
    expect(canAskAccess({ isActive: true }, employeeAccess({ user }))).toBe(false);
    expect(canAskAccess({ isActive: true }, employeeAccess({ accessRequest: latest() }))).toBe(false);
  });
});

describe('choosing the account', () => {
  const base = { previousAccount: null, colleagueRoles: [], linkableUsers: [] } as unknown as PendingAccessRequest;
  const draft = (props: Partial<ApprovalDraft>): ApprovalDraft => ({
    account: 'NEW',
    email: '',
    userId: '',
    roleIds: ['seller'],
    permissions: [],
    ...props,
  });

  it('offers to reopen the old account first, and to link only when there is one to link', () => {
    expect(accountChoices(base)).toEqual(['NEW']);
    expect(
      accountChoices({
        ...base,
        previousAccount: { id: 'u0', email: 'ana@old.com', status: 'INACTIVE' },
        linkableUsers: [{ id: 'u5', firstName: 'Ana', lastName: 'López', email: 'ana@company.com' }],
      }),
    ).toEqual(['REACTIVATE', 'NEW', 'LINK']);
  });

  it('says what is missing for each choice', () => {
    expect(approvalProblem(draft({ email: 'a@b.com' }))).toBeNull();
    expect(approvalProblem(draft({}))).toBe('Escribí el correo de la cuenta.');
    expect(approvalProblem(draft({ email: 'a@b.com', roleIds: [] }))).toBe('Elegí al menos un rol o un permiso.');
    expect(approvalProblem(draft({ account: 'REACTIVATE' }))).toBeNull();
    expect(approvalProblem(draft({ account: 'REACTIVATE', roleIds: [] }))).toBe('Elegí al menos un rol o un permiso.');
    expect(approvalProblem(draft({ account: 'LINK', roleIds: [] }))).toBe('Elegí la cuenta a vincular.');
    expect(approvalProblem(draft({ account: 'LINK', userId: 'u5', roleIds: [] }))).toBeNull();
  });

  it('sends only roles and permissions in a review', () => {
    expect(approvalPayload(draft({ account: 'REVIEW', email: 'a@b.com', userId: 'u5' }))).toEqual({
      roleIds: ['seller'],
      permissions: [],
    });
    expect(approvalProblem(draft({ account: 'REVIEW', roleIds: [] }))).toBe('Elegí al menos un rol o un permiso.');
  });

  it('sends the email only when it applies, and the account only when linking', () => {
    expect(approvalPayload(draft({ email: ' a@b.com ' }))).toEqual({
      account: 'NEW',
      email: 'a@b.com',
      roleIds: ['seller'],
      permissions: [],
    });
    expect(approvalPayload(draft({ account: 'REACTIVATE', email: '  ' }))).toEqual({
      account: 'REACTIVATE',
      roleIds: ['seller'],
      permissions: [],
    });
    expect(approvalPayload(draft({ account: 'LINK', email: 'a@b.com', userId: 'u5' }))).toEqual({
      account: 'LINK',
      userId: 'u5',
      roleIds: ['seller'],
      permissions: [],
    });
  });
});

describe('access to the inbox', () => {
  it('needs every permission that resolving takes', () => {
    expect(checkRouteAccess(ACCESS_REQUESTS_PATH, [], RESOLVE_ACCESS_PERMISSIONS).allowed).toBe(true);
    for (const missing of RESOLVE_ACCESS_PERMISSIONS) {
      const some = RESOLVE_ACCESS_PERMISSIONS.filter((p) => p !== missing);
      expect(checkRouteAccess(`${ACCESS_REQUESTS_PATH}/1`, [], some)).toEqual({
        allowed: false,
        reason: 'permission',
      });
    }
  });

  it('shows in the menu only to who can resolve', () => {
    const entries = (permissions: string[]) =>
      buildNavigation([], permissions).flatMap((group) => group.items.map((item) => item.href));

    expect(entries(RESOLVE_ACCESS_PERMISSIONS)).toContain(ACCESS_REQUESTS_PATH);
    expect(entries(['roles:manage'])).not.toContain(ACCESS_REQUESTS_PATH);
  });

  it('refreshes the inbox, its counter and the employee record', () => {
    expect(WS_EVENT_MAP['access-request.changed']).toEqual([
      ['access-requests'],
      ['hr-employees'],
      ['hr-employee'],
    ]);
  });
});

describe('AccessRequestDetail', () => {
  const request: AccessRequest = {
    id: 'req-1',
    kind: 'ACCESS',
    detail: null,
    status: 'PENDING',
    email: null,
    note: 'Entra el lunes',
    rejectionReason: null,
    createdAt: '2026-11-30T12:00:00.000Z',
    resolvedAt: null,
    requestedBy: { id: 'hr-1', firstName: 'Rita', lastName: 'Gómez' },
    resolvedBy: null,
    employee: {
      id: 'emp-1',
      employeeCode: 'EMP-01-000001',
      firstName: 'Ana',
      lastName: 'López',
      documentType: 'CI',
      documentNumber: '1234567',
      personalEmail: 'ana@personal.com',
      hireDate: '2026-12-01T00:00:00.000Z',
      isActive: true,
      position: 'VENDEDOR',
      area: 'VENTAS',
      branch: 'Casa Matriz',
    },
  };
  const render = (props: Partial<PendingAccessRequest> = {}) =>
    renderToStaticMarkup(
      createElement(AccessRequestDetail, {
        request: { ...request, ...props },
        onDone: () => undefined,
      }),
    );

  it('shows who joins and in which position, with the date as it was entered', () => {
    const html = render();

    for (const text of ['Ana López', 'VENDEDOR', 'VENTAS', 'Casa Matriz', 'C.I. 1234567', '01/12/2026']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('Entra el lunes');
    expect(html).toContain('Rita Gómez');
  });

  it('offers only the roles the administrator can grant, none chosen', () => {
    const html = render();

    expect(html).toContain('Vendedor');
    expect(html).not.toContain('Gerente');
    expect(html).not.toContain('Owner');
    expect(html).not.toContain('aria-checked="true"');
    expect(html).toContain('Elegí al menos un rol o un permiso.');
  });

  it.each(['APPROVED', 'REJECTED', 'CANCELLED'] as const)('offers nothing to do once %s', (status) => {
    const html = render({ status, rejectionReason: status === 'REJECTED' ? 'Falta una firma' : null });

    expect(html).not.toContain('Crear cuenta y dar acceso');
    expect(html).not.toContain('Rechazar');
    if (status === 'REJECTED') expect(html).toContain('Falta una firma');
  });

  it('says where the password went once the account is created', () => {
    state.approved = { userId: 'u1', email: 'otra@company.com', emailDelivery: 'SENT' };

    const html = render();

    expect(html).toContain('Ana López ya tiene acceso');
    expect(html).toContain('Se envió una contraseña temporal a otra@company.com');
  });

  it('asks for the account email, offering the personal one without choosing it', () => {
    const html = render();

    expect(html).toContain('Correo de la cuenta');
    expect(html).toContain('ana@personal.com');
    expect(html).toContain('Usar el correo personal');
    expect(html).not.toContain('value="ana@personal.com"');
    const without = render({ employee: { ...request.employee!, personalEmail: null } });
    expect(without).not.toContain('Usar el correo personal');
  });

  it('proposes reopening the account the employee had, with its email', () => {
    const html = render({ previousAccount: { id: 'u0', email: 'ana@old.com', status: 'INACTIVE' } });

    expect(html).toContain('Reactivar la cuenta que tuvo');
    expect(html).toContain('Tuvo la cuenta ana@old.com');
    expect(html).toContain('placeholder="ana@old.com"');
    expect(html).toContain('Reactivar cuenta y dar acceso');
    expect(html).not.toContain('Crear cuenta y dar acceso');
  });

  it('shows what colleagues of the position have, without choosing it', () => {
    const html = render({ colleagueRoles: [{ id: 'seller', name: 'Vendedor', users: 3 }] });

    expect(html).toContain('Otros con el puesto VENDEDOR tienen: Vendedor (3)');
    expect(html).not.toContain('aria-checked="true"');
    expect(render({ colleagueRoles: [] })).toContain('Nadie más con el puesto VENDEDOR tiene acceso');
  });

  it('says nothing about a password when an existing account was linked', () => {
    state.approved = { userId: 'u5', email: 'ana@company.com', emailDelivery: null };

    const html = render();

    expect(html).toContain('Se vinculó la cuenta ana@company.com');
    expect(html).not.toContain('contraseña temporal');
  });

  it('shows a review with what changed, starting from what the account has', () => {
    const html = render({
      kind: 'REVIEW',
      detail: {
        before: { position: 'VENDEDOR', area: 'VENTAS', branch: 'Casa Matriz' },
        after: { position: 'CAJERO', area: 'VENTAS', branch: 'Casa Matriz' },
      },
      previousAccount: { id: 'u0', email: 'ana@company.com', status: 'ACTIVE' },
      currentAccess: { roleIds: ['seller'], permissions: [] },
    });

    for (const text of ['Revisión', 'Qué cambió', 'VENDEDOR', 'CAJERO', 'Usa la cuenta ana@company.com']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('Guardar permisos');
    expect(html).toContain('Descartar revisión');
    expect(html).not.toContain('Correo de la cuenta');
  });

  it('shows a termination notice to mark as seen, with nothing to grant', () => {
    const notice = (terminationDate: string) =>
      render({ kind: 'TERMINATION', detail: { terminationDate, accountEmail: 'ana@company.com' } });

    const past = notice('2020-01-31');
    expect(past).toContain('Aviso de baja');
    expect(past).toContain('La cuenta ana@company.com se desactivó por la baja del 31/01/2020');
    expect(past).toContain('Marcar como visto');
    expect(past).not.toContain('Roles');
    expect(past).not.toContain('Rechazar');
    expect(notice('2099-01-31')).toContain('se desactiva el 31/01/2099, el día de la baja');
  });

  it('survives an employee record that is gone', () => {
    expect(render({ employee: null })).toContain('Legajo eliminado');
  });
});

describe('TerminationBanner', () => {
  const render = (props: Partial<Employee>) =>
    renderToStaticMarkup(
      createElement(TerminationBanner, {
        employee: { id: 'emp-1', isActive: true, terminationDate: null, user: null, ...props } as Employee,
      }),
    );

  it('lets HR take back a termination that did not arrive', () => {
    state.permissions = ['hr:employees:terminate'];
    const user = { id: 'u', email: 'ana@company.com', status: 'ACTIVE', mustChangePassword: false };

    const html = render({ terminationDate: '2099-01-31T00:00:00.000Z', user });

    expect(html).toContain('Baja programada para el 31/01/2099');
    expect(html).toContain('y entra al sistema');
    expect(html).toContain('Cancelar la baja');
    state.permissions = [];
    expect(render({ terminationDate: '2099-01-31T00:00:00.000Z' })).not.toContain('Cancelar la baja');
  });

  it('offers rehiring who already left, and nothing for who works', () => {
    state.permissions = ['hr:employees:create'];

    expect(render({ isActive: false, terminationDate: '2020-01-31T00:00:00.000Z' })).toContain('Reingresar');
    expect(render({})).toBe('');
  });
});

describe('AccessSection', () => {
  const render = (props: Partial<Employee>) =>
    renderToStaticMarkup(
      createElement(AccessSection, {
        employee: { id: 'emp-1', isActive: true, user: null, accessRequest: null, ...props } as Employee,
      }),
    );

  it('lets HR ask for access', () => {
    expect(render({})).toContain('Solicitar acceso');
  });

  it('shows a pending request, and a shortcut only to who can resolve it', () => {
    expect(render({ accessRequest: latest() })).toContain('Resolver ahora');

    state.permissions = ['hr:read', 'hr:employees:update'];
    const html = render({ accessRequest: latest() });
    expect(html).toContain('Cancelar solicitud');
    expect(html).not.toContain('Resolver ahora');
  });

  it('shows a pending review and a shortcut only to who can resolve it', () => {
    const user = { id: 'u', email: 'ana@company.com', status: 'ACTIVE', mustChangePassword: false };
    const html = render({ user, accessRequest: latest({ kind: 'REVIEW' }) });

    expect(html).toContain('revisa sus permisos por el cambio de puesto');
    expect(html).toContain('Revisar ahora');
    expect(html).not.toContain('Cancelar solicitud');
    expect(html).not.toContain('Solicitar acceso');
  });

  it('lets HR ask again for who came back with a closed account', () => {
    const user = { id: 'u', email: 'ana@old.com', status: 'INACTIVE', mustChangePassword: false };

    expect(render({ user })).toContain('Solicitar acceso');
    expect(render({ user, accessRequest: latest() })).toContain('Tuvo la cuenta ana@old.com');
  });

  it('shows the reason of a rejection and lets HR ask again', () => {
    const html = render({ accessRequest: latest({ status: 'REJECTED', rejectionReason: 'Falta una firma' }) });

    expect(html).toContain('Falta una firma');
    expect(html).toContain('Volver a solicitar');
  });

  it.each([
    ['already has an account', { user: { id: 'u', email: 'ana@company.com', status: 'ACTIVE', mustChangePassword: false } }],
    ['left the company', { isActive: false }],
  ])('does not offer it to who %s', (_, props) => {
    expect(render(props)).not.toContain('Solicitar acceso');
  });
});
