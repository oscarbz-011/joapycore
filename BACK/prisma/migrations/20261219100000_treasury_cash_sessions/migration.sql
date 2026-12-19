-- CreateEnum
CREATE TYPE "CashSessionStatus" AS ENUM ('OPEN', 'CLOSED', 'DISCREPANCY');

-- CreateEnum
CREATE TYPE "CashOutflowMode" AS ENUM ('PERMISSION', 'APPROVAL');

-- CreateEnum
CREATE TYPE "CashOutflowKind" AS ENUM ('WITHDRAWAL', 'EXPENSE');

-- CreateEnum
CREATE TYPE "CashOutflowStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TreasurySource" ADD VALUE 'CASH_COUNT';
ALTER TYPE "TreasurySource" ADD VALUE 'CASH_OUTFLOW';

-- AlterTable
ALTER TABLE "pos_sessions" ADD COLUMN     "cash_session_id" TEXT;

-- AlterTable
ALTER TABLE "treasury_movements" ADD COLUMN     "cash_session_id" TEXT;

-- AlterTable
ALTER TABLE "treasury_settings" ADD COLUMN     "cash_outflow_mode" "CashOutflowMode" NOT NULL DEFAULT 'PERMISSION',
ADD COLUMN     "require_cash_session" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "cash_sessions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "status" "CashSessionStatus" NOT NULL DEFAULT 'OPEN',
    "opened_from_pos" BOOLEAN NOT NULL DEFAULT false,
    "opened_by_id" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opening_expected" DECIMAL(23,8) NOT NULL,
    "opening_declared" DECIMAL(23,8) NOT NULL,
    "opening_note" TEXT,
    "closed_by_id" TEXT,
    "closed_at" TIMESTAMP(3),
    "closing_expected" DECIMAL(23,8),
    "closing_declared" DECIMAL(23,8),
    "difference" DECIMAL(23,8),
    "closing_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_outflows" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "kind" "CashOutflowKind" NOT NULL,
    "amount" DECIMAL(23,8) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "CashOutflowStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by_id" TEXT NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "movement_id" TEXT,

    CONSTRAINT "cash_outflows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_sessions_tenant_id_status_idx" ON "cash_sessions"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "cash_sessions_account_id_opened_at_idx" ON "cash_sessions"("account_id", "opened_at");

-- CreateIndex
CREATE INDEX "cash_sessions_opened_by_id_idx" ON "cash_sessions"("opened_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_outflows_movement_id_key" ON "cash_outflows"("movement_id");

-- CreateIndex
CREATE INDEX "cash_outflows_tenant_id_status_idx" ON "cash_outflows"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "cash_outflows_session_id_idx" ON "cash_outflows"("session_id");

-- CreateIndex
CREATE INDEX "treasury_movements_cash_session_id_idx" ON "treasury_movements"("cash_session_id");

-- AddForeignKey
ALTER TABLE "treasury_movements" ADD CONSTRAINT "treasury_movements_cash_session_id_fkey" FOREIGN KEY ("cash_session_id") REFERENCES "cash_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_outflows" ADD CONSTRAINT "cash_outflows_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_outflows" ADD CONSTRAINT "cash_outflows_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_outflows" ADD CONSTRAINT "cash_outflows_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Una sola sesión abierta por caja y por usuario.
CREATE UNIQUE INDEX "cash_sessions_open_account_key" ON "cash_sessions"("tenant_id", "account_id") WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "cash_sessions_open_user_key" ON "cash_sessions"("tenant_id", "opened_by_id") WHERE "status" = 'OPEN';

INSERT INTO "permissions" ("id", "key") VALUES
  ('treasury-cash-operate-v1', 'treasury:cash:operate'),
  ('treasury-cash-approve-v1', 'treasury:cash:approve')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r.tenant_id, r.id, p.id
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r.is_system = true
  AND p.key IN ('treasury:cash:operate', 'treasury:cash:approve')
ON CONFLICT DO NOTHING;

-- Quien hoy cobra en efectivo necesita abrir su caja para seguir cobrando.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT DISTINCT rp.tenant_id, rp.role_id, op.id
FROM "role_permissions" rp
JOIN "permissions" cur ON cur.id = rp.permission_id
CROSS JOIN "permissions" op
WHERE op.key = 'treasury:cash:operate'
  AND cur.key IN ('pos:session:open', 'pos:sell', 'payments:register', 'finance:installments:pay', 'finance:payments:apply', 'finance:advance:manage', 'sales:update')
ON CONFLICT DO NOTHING;

-- Quien administra Tesorería también aprueba los egresos de caja.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT DISTINCT rp.tenant_id, rp.role_id, op.id
FROM "role_permissions" rp
JOIN "permissions" cur ON cur.id = rp.permission_id
CROSS JOIN "permissions" op
WHERE op.key = 'treasury:cash:approve'
  AND cur.key = 'treasury:manage'
ON CONFLICT DO NOTHING;
