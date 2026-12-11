-- Sucursales que cada usuario ve con un alcance "mi sucursal", además de la suya.
-- Después: pnpm db:tenant-rls y pnpm db:app-role.
-- CreateTable
CREATE TABLE "user_branches" (
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_branches_pkey" PRIMARY KEY ("user_id","branch_id")
);

-- CreateIndex
CREATE INDEX "user_branches_branch_id_idx" ON "user_branches"("branch_id");

-- CreateIndex
CREATE INDEX "user_branches_tenant_id_idx" ON "user_branches"("tenant_id");

-- AddForeignKey
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Alcances de lectura más chicos: solo lo de sus sucursales o solo lo suyo.
-- Los reciben los roles de sistema; los roles propios los asigna un owner.
INSERT INTO "permissions" ("id", "key") VALUES
  ('sales-read-branch-v1', 'sales:read:branch'),
  ('sales-read-own-v1', 'sales:read:own'),
  ('collections-read-own-v1', 'collections:read:own'),
  ('logistics-read-own-v1', 'logistics:read:own'),
  ('pos-session-read-own-v1', 'pos:session:read:own'),
  ('procurement-read-branch-v1', 'procurement:read:branch'),
  ('inventory-stock-read-v1', 'inventory:stock:read'),
  ('inventory-stock-read-branch-v1', 'inventory:stock:read:branch'),
  ('inventory-movements-read-branch-v1', 'inventory:movements:read:branch'),
  ('hr-read-branch-v1', 'hr:read:branch')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r.tenant_id, r.id, p.id
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r.is_system = true
  AND p.key IN (
    'sales:read:branch', 'sales:read:own', 'collections:read:own',
    'logistics:read:own', 'pos:session:read:own', 'procurement:read:branch',
    'inventory:stock:read', 'inventory:stock:read:branch',
    'inventory:movements:read:branch', 'hr:read:branch'
  )
ON CONFLICT DO NOTHING;
