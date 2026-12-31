/**
 * E2E contra la app completa (AppModule + la misma configuración HTTP que
 * producción) y la base de DATABASE_URL. Crea su propio tenant con un email
 * único y lo borra al terminar, así no depende de los seeds de demo.
 *
 * Correr con: pnpm test:e2e
 */
import 'dotenv/config';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PlatformEmailService } from '../src/platform-email/platform-email.service';
import { PrismaService } from '../src/prisma/prisma.service';

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

const PASSWORD = 'E2e-Password-123!';

describe('JoapyCore API (e2e)', () => {
  let app: NestExpressApplication;
  let http: App;
  let prisma: PrismaService;
  const email = `e2e-${randomUUID()}@joapycore.test`;
  let tenantId: string | undefined;
  const emails: { tenantId: string; to: string; text: string }[] = [];
  /** La clave temporal, que solo está en el último correo. */
  const emailedPassword = (to: string) => {
    const sent = emails.at(-1);
    expect(sent).toMatchObject({ tenantId, to });
    return /Contraseña temporal: (\S+)/.exec(sent?.text ?? '')?.[1] ?? '';
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Nunca sale un correo real, aunque el .env tenga un remitente.
      .overrideProvider(PlatformEmailService)
      .useValue({
        isConfigured: () => true,
        sendForTenant: (sent: (typeof emails)[number]) => {
          emails.push(sent);
          return Promise.resolve({ messageId: 'e2e', from: 'e2e@joapy.test' });
        },
      })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    http = app.getHttpServer();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (tenantId) await purgeTenant(prisma, tenantId);
    await app.close();
  });

  it('rejects protected routes without a token and sends security headers', async () => {
    const res = await request(http).get('/inventory/products').expect(401);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('answers CORS preflight for a browser origin in development', async () => {
    const res = await request(http)
      .options('/auth/login')
      .set('Origin', 'http://localhost:3001')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:3001',
    );
  });

  let tokens: Tokens;

  it('registers a tenant and returns a working session', async () => {
    const res = await request(http)
      .post('/auth/register')
      .send({
        tenantName: 'E2E Test',
        firstName: 'Prueba',
        lastName: 'Pérez',
        email,
        password: PASSWORD,
      })
      .expect(201);
    tokens = res.body as Tokens;
    expect(tokens.accessToken).toBeTruthy();

    const me = await request(http)
      .get('/users/me')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);
    tenantId = (me.body as { tenantId: string }).tenantId;
    expect(me.body).not.toHaveProperty('passwordHash');
  });

  it('gives the new tenant its headquarters and default warehouse', async () => {
    const auth = `Bearer ${tokens.accessToken}`;
    const branches = await request(http)
      .get('/branches')
      .set('Authorization', auth)
      .expect(200);
    const warehouses = await request(http)
      .get('/warehouses')
      .set('Authorization', auth)
      .expect(200);
    const [main] = branches.body as { id: string; isMain: boolean }[];
    expect(main).toMatchObject({ name: 'Casa Matriz', isMain: true });
    expect(warehouses.body).toEqual([
      expect.objectContaining({
        name: 'Depósito Principal',
        isDefault: true,
        branchId: main.id,
      }),
    ]);
  });

  it('serves the module catalog without mistaking it for a module', async () => {
    await request(http).get('/tenants/me/modules/catalog').expect(401);
    const res = await request(http)
      .get('/tenants/me/modules/catalog')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);
    const catalog = res.body as {
      categories: string[];
      modules: { key: string; category: string; dependencies: string[] }[];
      roadmap: { displayName: string }[];
    };
    expect(catalog.modules.find((m) => m.key === 'billing')).toMatchObject({
      category: 'Finanzas y Contabilidad',
      dependencies: ['sales'],
    });
    expect(catalog.categories.length).toBeGreaterThan(0);
    expect(catalog.roadmap.length).toBeGreaterThan(0);

    await request(http)
      .patch('/tenants/me/modules/catalog')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .send({ active: true })
      .expect(400);
  });

  it('serves the cash registers of Tesorería only with the module on', async () => {
    const auth = `Bearer ${tokens.accessToken}`;
    await request(http).get('/treasury/cash/registers').expect(401);
    await request(http)
      .get('/treasury/cash/registers')
      .set('Authorization', auth)
      .expect(403);

    await request(http)
      .patch('/tenants/me/modules/treasury')
      .set('Authorization', auth)
      .send({ active: true })
      .expect(200);
    const registers = await request(http)
      .get('/treasury/cash/registers')
      .set('Authorization', auth)
      .expect(200);
    expect(Array.isArray(registers.body)).toBe(true);
    const settings = await request(http)
      .get('/treasury/cash/settings')
      .set('Authorization', auth)
      .expect(200);
    expect(settings.body).toEqual({
      requireCashSession: true,
      cashOutflowMode: 'PERMISSION',
    });

    const invalid = await request(http)
      .post('/treasury/cash/sessions')
      .set('Authorization', auth)
      .send({ accountId: 'no-es-un-id', declared: -1 })
      .expect(400);
    expect(JSON.stringify(invalid.body)).toContain('declared');

    const mine = await request(http)
      .get('/treasury/cash/cashiers/me')
      .set('Authorization', auth)
      .expect(200);
    expect(mine.body).toEqual({ owner: true, account: null });
    await request(http)
      .put('/treasury/cash/cashiers/no-es-un-id')
      .set('Authorization', auth)
      .send({ accountId: 'tampoco' })
      .expect(400);
  });

  it('validates the body and reports the reason', async () => {
    const res = await request(http)
      .post('/auth/login')
      .send({ emailOrUsername: email })
      .expect(400);
    expect(JSON.stringify(res.body)).toContain('password');
  });

  it('serves the communication center behind authentication with opt-in flags', async () => {
    await request(http).get('/communications/settings').expect(401);
    const settings = await request(http)
      .get('/communications/settings')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);
    expect(settings.body).toEqual({
      enabled: false,
      emailEnabled: false,
      invoiceEmailEnabled: false,
    });
    await request(http)
      .patch('/communications/settings')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .send({ enabled: true, tenantId: randomUUID() })
      .expect(400);
    await request(http)
      .patch('/communications/settings')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .send({ enabled: true })
      .expect(200);
    const notifications = await request(http)
      .get('/communications/notifications')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);
    expect(notifications.body).toMatchObject({ items: [], unreadCount: 0 });
  });

  it('keeps the IMAP inbox available behind its existing authorization', async () => {
    await request(http).get('/applications/email/inbox').expect(401);
    const inbox = await request(http)
      .get('/applications/email/inbox')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);
    expect(inbox.body).toEqual([]);
  });

  it('shows the owner the failed processes of the company and validates the retry', async () => {
    const auth = `Bearer ${tokens.accessToken}`;
    await request(http).get('/processes/failed').expect(401);
    const list = await request(http)
      .get('/processes/failed')
      .set('Authorization', auth)
      .expect(200);
    expect(list.body).toEqual([]);
    const count = await request(http)
      .get('/processes/failed/count')
      .set('Authorization', auth)
      .expect(200);
    expect(count.body).toEqual({ count: 0 });
    await request(http)
      .post('/processes/failed/not-a-uuid/retry')
      .set('Authorization', auth)
      .send({})
      .expect(400);
    await request(http)
      .post(`/processes/failed/${randomUUID()}/retry`)
      .set('Authorization', auth)
      .send({ consumer: 'payments.receivable-from-invoice' })
      .expect(404);
  });

  it('emails a temporary password without ever showing it', async () => {
    const auth = `Bearer ${tokens.accessToken}`;
    const to = `e2e-user-${randomUUID()}@joapycore.test`;

    const res = await request(http)
      .post('/users')
      .set('Authorization', auth)
      .send({ firstName: 'Ana', lastName: 'López', email: to })
      .expect(201);
    const created = res.body as { id: string; emailDelivery: string };
    const tempPassword = emailedPassword(to);
    expect(created.emailDelivery).toBe('SENT');
    expect(tempPassword.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(created)).not.toContain(tempPassword);

    const detail = await request(http)
      .get(`/users/${created.id}`)
      .set('Authorization', auth)
      .expect(200);
    expect(JSON.stringify(detail.body)).not.toContain(tempPassword);
    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(JSON.stringify(stored)).not.toContain(tempPassword);

    const reset = await request(http)
      .post(`/users/${created.id}/reset-password`)
      .set('Authorization', auth)
      .expect(201);
    expect(reset.body).toEqual({ emailDelivery: 'SENT' });
  });

  it('corrects the email of an account only until somebody uses it', async () => {
    const auth = `Bearer ${tokens.accessToken}`;
    const res = await request(http)
      .post('/users')
      .set('Authorization', auth)
      .send({
        firstName: 'Iris',
        lastName: 'Vera',
        email: `e2e-typo-${randomUUID()}@joapycore.test`,
      })
      .expect(201);
    const { id, email: wrong } = res.body as { id: string; email: string };
    const wrongPassword = emailedPassword(wrong);
    const right = `e2e-right-${randomUUID()}@joapycore.test`;
    const correct = (address: string) =>
      request(http)
        .post(`/users/${id}/correct-email`)
        .set('Authorization', auth)
        .send({ email: address });
    const login = (emailOrUsername: string, password: string) =>
      request(http).post('/auth/login').send({ emailOrUsername, password });

    await request(http).post(`/users/${id}/correct-email`).expect(401);
    await correct('no-es-un-correo').expect(400);
    const corrected = await correct(right).expect(201);
    expect(corrected.body).toEqual({ emailDelivery: 'SENT' });

    const password = emailedPassword(right);
    await login(wrong, wrongPassword).expect(401);
    await login(right, wrongPassword).expect(401);
    await login(right, password).expect(200);
    await correct(wrong).expect(409);
  });

  it('does not let a user administrator reach more than they have', async () => {
    const owner = `Bearer ${tokens.accessToken}`;
    const ownerId = (
      (await request(http).get('/users/me').set('Authorization', owner))
        .body as { id: string }
    ).id;
    const roleIds: string[] = [];
    for (const [name, permissions] of [
      ['Administra usuarios', ['users:read', 'users:update', 'roles:manage']],
      ['Reportes', ['reports:read']],
    ] as const) {
      const role = await request(http)
        .post('/roles')
        .set('Authorization', owner)
        .send({ name })
        .expect(201);
      const { id } = role.body as { id: string };
      await request(http)
        .post(`/roles/${id}/permissions`)
        .set('Authorization', owner)
        .send({ permissions })
        .expect(201);
      roleIds.push(id);
    }
    const [adminRole, reportsRole] = roleIds;
    const created = await request(http)
      .post('/users')
      .set('Authorization', owner)
      .send({
        firstName: 'Leo',
        lastName: 'Báez',
        email: `e2e-admin-${randomUUID()}@joapycore.test`,
      })
      .expect(201);
    const { id, email } = created.body as { id: string; email: string };
    const tempPassword = emailedPassword(email);
    await request(http)
      .patch(`/users/${id}/roles`)
      .set('Authorization', owner)
      .send({ roleIds: [adminRole] })
      .expect(200);
    const session = await request(http)
      .post('/auth/login')
      .send({ emailOrUsername: email, password: tempPassword })
      .expect(200);
    const admin = `Bearer ${(session.body as Tokens).accessToken}`;

    await request(http).get('/users').set('Authorization', admin).expect(200);
    await request(http)
      .post(`/users/${ownerId}/reset-password`)
      .set('Authorization', admin)
      .expect(403);
    await request(http)
      .patch(`/users/${id}/roles`)
      .set('Authorization', admin)
      .send({ roleIds })
      .expect(403);
    await request(http)
      .put(`/users/${id}/permissions`)
      .set('Authorization', admin)
      .send({ permissions: ['reports:read'] })
      .expect(403);
    await request(http)
      .post(`/roles/${adminRole}/permissions`)
      .set('Authorization', admin)
      .send({ permissions: ['users:read', 'reports:read'] })
      .expect(403);
    await request(http)
      .delete(`/roles/${reportsRole}`)
      .set('Authorization', admin)
      .expect(403);
    await request(http)
      .patch('/users/me')
      .set('Authorization', admin)
      .send({ phone: '+595 981 000 000' })
      .expect(200);
  });

  it('validates what it receives when editing areas and positions', async () => {
    const auth = `Bearer ${tokens.accessToken}`;
    await request(http)
      .patch('/tenants/me/modules/hr')
      .set('Authorization', auth)
      .send({ active: true })
      .expect(200);
    const position = await request(http)
      .post('/hr/positions')
      .set('Authorization', auth)
      .send({ name: 'Cajero' })
      .expect(201);
    const { id } = position.body as { id: string };
    const other = randomUUID();

    const res = await request(http)
      .patch(`/hr/positions/${id}`)
      .set('Authorization', auth)
      .send({ tenantId: other, isActive: false })
      .expect(200);
    expect(res.body).toMatchObject({ id, tenantId, isActive: false });
    await request(http)
      .patch(`/hr/positions/${id}`)
      .set('Authorization', auth)
      .send({ isActive: 'no' })
      .expect(400);
    await request(http)
      .patch(`/hr/positions/${randomUUID()}`)
      .set('Authorization', auth)
      .send({ name: 'Otro' })
      .expect(404);
  });

  it('takes an access request from HR to a working account', async () => {
    const owner = `Bearer ${tokens.accessToken}`;
    const to = `e2e-hire-${randomUUID()}@joapycore.test`;
    const employee = {
      firstName: 'Dora',
      lastName: 'Nueva',
      documentType: 'CI',
      documentNumber: randomUUID(),
      birthDate: '1990-01-01',
      hireDate: '2026-12-01',
      baseSalary: 2_500_000,
    };
    const role = await request(http)
      .post('/roles')
      .set('Authorization', owner)
      .send({ name: 'RRHH' })
      .expect(201);
    const { id: roleId } = role.body as { id: string };
    await request(http)
      .post(`/roles/${roleId}/permissions`)
      .set('Authorization', owner)
      .send({ permissions: ['hr:read', 'hr:employees:create'] })
      .expect(201);
    const clerk = await request(http)
      .post('/users')
      .set('Authorization', owner)
      .send({
        firstName: 'Rita',
        lastName: 'Gómez',
        email: `e2e-hr-${randomUUID()}@joapycore.test`,
      })
      .expect(201);
    const account = clerk.body as { id: string; email: string };
    const clerkPassword = emailedPassword(account.email);
    await request(http)
      .patch(`/users/${account.id}/roles`)
      .set('Authorization', owner)
      .send({ roleIds: [roleId] })
      .expect(200);
    const session = await request(http)
      .post('/auth/login')
      .send({ emailOrUsername: account.email, password: clerkPassword })
      .expect(200);
    const hr = `Bearer ${(session.body as Tokens).accessToken}`;

    await request(http)
      .post('/hr/employees')
      .set('Authorization', hr)
      .send({ ...employee, personalEmail: 'no-es-un-correo' })
      .expect(400);
    const hired = await request(http)
      .post('/hr/employees')
      .set('Authorization', hr)
      .send({ ...employee, requestAccess: true, accessNote: 'Entra el lunes' })
      .expect(201);
    const { accessRequestId: id } = hired.body as { accessRequestId: string };
    const approval = { email: to, roleIds: [roleId], permissions: [] };
    await request(http).get('/access-requests').expect(401);
    for (const [method, path] of [
      ['get', '/access-requests'],
      ['get', '/access-requests/count'],
      ['get', `/access-requests/${id}`],
      ['post', `/access-requests/${id}/approve`],
      ['post', `/access-requests/${id}/reject`],
    ] as const) {
      await request(http)
        [method](path)
        .set('Authorization', hr)
        .send(approval)
        .expect(403);
    }
    await request(http)
      .post(`/hr/employees/${randomUUID()}/reset-password`)
      .set('Authorization', owner)
      .expect(404);

    const count = await request(http)
      .get('/access-requests/count')
      .set('Authorization', owner)
      .expect(200);
    expect(count.body).toEqual({ count: 1 });
    await request(http)
      .post(`/access-requests/${id}/reject`)
      .set('Authorization', owner)
      .send({ reason: '   ' })
      .expect(400);
    const approved = await request(http)
      .post(`/access-requests/${id}/approve`)
      .set('Authorization', owner)
      .send(approval)
      .expect(200);
    const tempPassword = emailedPassword(to);
    expect(JSON.stringify(approved.body)).not.toContain(tempPassword);
    await request(http)
      .post(`/access-requests/${id}/approve`)
      .set('Authorization', owner)
      .send({ ...approval, email: `x-${to}` })
      .expect(409);

    await request(http)
      .post('/auth/login')
      .send({ emailOrUsername: to, password: tempPassword })
      .expect(200);
  });

  it('rotates the refresh token and rejects the one already used', async () => {
    const res = await request(http)
      .post('/auth/refresh')
      .send({ refreshToken: tokens.refreshToken })
      .expect(200);
    const rotated = res.body as Tokens;
    expect(rotated.refreshToken).not.toBe(tokens.refreshToken);

    await request(http)
      .post('/auth/refresh')
      .send({ refreshToken: tokens.refreshToken })
      .expect(401);
    tokens = rotated;
  });

  it('closes existing sessions after a password change', async () => {
    // iat tiene resolución de segundos: el token viejo tiene que ser de un
    // segundo anterior al cambio.
    await new Promise((r) => setTimeout(r, 1100));
    await request(http)
      .post('/users/me/change-password')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .send({ currentPassword: PASSWORD, newPassword: `${PASSWORD}x` })
      .expect(201);

    await request(http)
      .get('/users/me')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(401);
    await request(http)
      .post('/auth/refresh')
      .send({ refreshToken: tokens.refreshToken })
      .expect(401);

    await request(http)
      .post('/auth/login')
      .send({ emailOrUsername: email, password: `${PASSWORD}x` })
      .expect(200);
  });

  it('rate-limits repeated login attempts', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await request(http)
        .post('/auth/login')
        .send({ emailOrUsername: email, password: 'incorrecta' });
      statuses.push(res.status);
    }
    expect(statuses).toContain(401);
    expect(statuses[statuses.length - 1]).toBe(429);
  });
});

/**
 * Borra todo lo que cuelga del tenant. Recorre las tablas con tenant_id y
 * reintenta las que fallan por FK hasta que no queda nada (el orden de
 * dependencias varía con el schema).
 */
async function purgeTenant(prisma: PrismaService, tenantId: string) {
  const tables = await prisma.$queryRaw<{ table_name: string }[]>`
    SELECT table_name FROM information_schema.columns
    WHERE column_name = 'tenant_id' AND table_schema = 'public'`;
  const userIds = (
    await prisma.user.findMany({ where: { tenantId }, select: { id: true } })
  ).map((u) => u.id);

  const byUser = ['refresh_tokens', 'user_roles', 'user_permissions'];
  for (const table of byUser) {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "${table}" WHERE "user_id" = ANY($1::text[])`,
      userIds,
    );
  }
  await prisma.$executeRaw`
    DELETE FROM "role_permissions" WHERE "role_id" IN (SELECT "id" FROM "roles" WHERE "tenant_id" = ${tenantId})`;

  let pending = tables.map((t) => t.table_name);
  for (let round = 0; round < 10 && pending.length > 0; round++) {
    const failed: string[] = [];
    for (const table of pending) {
      try {
        await prisma.$executeRawUnsafe(
          `DELETE FROM "${table}" WHERE "tenant_id" = $1`,
          tenantId,
        );
      } catch {
        failed.push(table);
      }
    }
    pending = failed;
  }
  await prisma.tenant.delete({ where: { id: tenantId } });
}
