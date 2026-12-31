-- CreateTable
CREATE TABLE "cashier_assignments" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "assigned_by_id" TEXT,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cashier_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cashier_assignments_tenant_id_account_id_idx" ON "cashier_assignments"("tenant_id", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "cashier_assignments_tenant_id_user_id_key" ON "cashier_assignments"("tenant_id", "user_id");

-- AddForeignKey
ALTER TABLE "cashier_assignments" ADD CONSTRAINT "cashier_assignments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashier_assignments" ADD CONSTRAINT "cashier_assignments_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "key") VALUES
  ('treasury-cash-assign-v1', 'treasury:cash:assign')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r.tenant_id, r.id, p.id
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r.is_system = true
  AND p.key = 'treasury:cash:assign'
ON CONFLICT DO NOTHING;

-- Quien administra Tesorería también asigna las cajas.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT DISTINCT rp.tenant_id, rp.role_id, op.id
FROM "role_permissions" rp
JOIN "permissions" cur ON cur.id = rp.permission_id
CROSS JOIN "permissions" op
WHERE op.key = 'treasury:cash:assign'
  AND cur.key = 'treasury:manage'
ON CONFLICT DO NOTHING;

-- Para no dejar a nadie sin poder trabajar, cada usuario queda asignado a la
-- última caja que abrió, si sigue activa.
INSERT INTO "cashier_assignments" ("id", "tenant_id", "user_id", "account_id")
SELECT gen_random_uuid()::text, last.tenant_id, last.opened_by_id, last.account_id
FROM (
  SELECT DISTINCT ON (s.tenant_id, s.opened_by_id) s.tenant_id, s.opened_by_id, s.account_id
  FROM "cash_sessions" s
  ORDER BY s.tenant_id, s.opened_by_id, s.opened_at DESC
) last
JOIN "financial_accounts" a ON a.id = last.account_id
JOIN "users" u ON u.id = last.opened_by_id AND u.tenant_id = last.tenant_id
WHERE a.type = 'CASH' AND a.is_active = true AND u.deleted_at IS NULL
ON CONFLICT DO NOTHING;
