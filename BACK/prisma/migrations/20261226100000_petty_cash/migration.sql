-- AlterEnum
ALTER TYPE "FinancialAccountType" ADD VALUE 'PETTY_CASH';

-- AlterEnum
ALTER TYPE "TreasurySource" ADD VALUE 'PETTY_CASH_EXPENSE';
ALTER TYPE "TreasurySource" ADD VALUE 'PETTY_CASH_ADVANCE';
ALTER TYPE "TreasurySource" ADD VALUE 'PETTY_CASH_RETURN';
ALTER TYPE "TreasurySource" ADD VALUE 'PETTY_CASH_COUNT';

-- AlterTable
ALTER TABLE "treasury_settings"
  ADD COLUMN "petty_cash_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "petty_cash_max_per_branch" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "petty_cash_photo_required" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "petty_cash_advance_hours" INTEGER NOT NULL DEFAULT 48;

-- CreateEnum
CREATE TYPE "PettyCashReceiptType" AS ENUM ('INVOICE', 'TICKET', 'RECEIPT', 'NONE');

-- CreateEnum
CREATE TYPE "PettyCashExpenseStatus" AS ENUM ('PENDING_APPROVAL', 'RECORDED', 'REJECTED', 'SUBMITTED', 'ACCEPTED', 'REFUSED', 'RETURNED');

-- CreateEnum
CREATE TYPE "PettyCashAdvanceStatus" AS ENUM ('OPEN', 'SETTLED', 'CLOSED_WITH_DIFFERENCE');

-- CreateEnum
CREATE TYPE "PettyCashSettlementStatus" AS ENUM ('SUBMITTED', 'REVIEWED');

-- CreateTable
CREATE TABLE "petty_cash_funds" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "custodian_id" TEXT NOT NULL,
    "fixed_amount" DECIMAL(23,8) NOT NULL,
    "expense_cap" DECIMAL(23,8),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "petty_cash_funds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_expenses" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "fund_id" TEXT NOT NULL,
    "advance_id" TEXT,
    "category_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(23,8) NOT NULL,
    "description" TEXT NOT NULL,
    "supplier_name" TEXT,
    "supplier_ruc" TEXT,
    "receipt_type" "PettyCashReceiptType" NOT NULL,
    "receipt_number" TEXT,
    "timbrado" TEXT,
    "taxed_10" DECIMAL(23,8) NOT NULL DEFAULT 0,
    "taxed_5" DECIMAL(23,8) NOT NULL DEFAULT 0,
    "exempt" DECIMAL(23,8) NOT NULL DEFAULT 0,
    "receipt_file_id" TEXT,
    "status" "PettyCashExpenseStatus" NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "settlement_id" TEXT,
    "review_note" TEXT,
    "movement_id" TEXT,
    "return_movement_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "petty_cash_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_advances" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "fund_id" TEXT NOT NULL,
    "recipient_id" TEXT NOT NULL,
    "amount" DECIMAL(23,8) NOT NULL,
    "purpose" TEXT NOT NULL,
    "due_at" TIMESTAMP(3) NOT NULL,
    "status" "PettyCashAdvanceStatus" NOT NULL DEFAULT 'OPEN',
    "created_by_id" TEXT NOT NULL,
    "movement_id" TEXT,
    "returned_amount" DECIMAL(23,8),
    "return_movement_id" TEXT,
    "difference" DECIMAL(23,8),
    "settled_by_id" TEXT,
    "settled_at" TIMESTAMP(3),
    "settle_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "petty_cash_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_settlements" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "fund_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "PettyCashSettlementStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submitted_by_id" TEXT NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "total" DECIMAL(23,8) NOT NULL,
    "accepted_total" DECIMAL(23,8),
    "refused_total" DECIMAL(23,8),
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "replenish_account_id" TEXT,
    "replenish_transfer_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "petty_cash_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_counts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "fund_id" TEXT NOT NULL,
    "count" JSONB NOT NULL,
    "counted" DECIMAL(23,8) NOT NULL,
    "expected" DECIMAL(23,8) NOT NULL,
    "difference" DECIMAL(23,8) NOT NULL,
    "pending_total" DECIMAL(23,8) NOT NULL,
    "advances_total" DECIMAL(23,8) NOT NULL,
    "note" TEXT,
    "counted_by_id" TEXT NOT NULL,
    "movement_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "petty_cash_counts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_funds_account_id_key" ON "petty_cash_funds"("account_id");

-- CreateIndex
CREATE INDEX "petty_cash_funds_tenant_id_idx" ON "petty_cash_funds"("tenant_id");

-- CreateIndex
CREATE INDEX "petty_cash_funds_custodian_id_idx" ON "petty_cash_funds"("custodian_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_tenant_id_name_key" ON "expense_categories"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_expenses_movement_id_key" ON "petty_cash_expenses"("movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_expenses_return_movement_id_key" ON "petty_cash_expenses"("return_movement_id");

-- CreateIndex
CREATE INDEX "petty_cash_expenses_tenant_id_status_idx" ON "petty_cash_expenses"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "petty_cash_expenses_fund_id_status_idx" ON "petty_cash_expenses"("fund_id", "status");

-- CreateIndex
CREATE INDEX "petty_cash_expenses_advance_id_idx" ON "petty_cash_expenses"("advance_id");

-- CreateIndex
CREATE INDEX "petty_cash_expenses_settlement_id_idx" ON "petty_cash_expenses"("settlement_id");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_advances_movement_id_key" ON "petty_cash_advances"("movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_advances_return_movement_id_key" ON "petty_cash_advances"("return_movement_id");

-- CreateIndex
CREATE INDEX "petty_cash_advances_tenant_id_status_idx" ON "petty_cash_advances"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "petty_cash_advances_fund_id_status_idx" ON "petty_cash_advances"("fund_id", "status");

-- CreateIndex
CREATE INDEX "petty_cash_advances_recipient_id_status_idx" ON "petty_cash_advances"("recipient_id", "status");

-- CreateIndex
CREATE INDEX "petty_cash_settlements_tenant_id_status_idx" ON "petty_cash_settlements"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_settlements_fund_id_number_key" ON "petty_cash_settlements"("fund_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_counts_movement_id_key" ON "petty_cash_counts"("movement_id");

-- CreateIndex
CREATE INDEX "petty_cash_counts_fund_id_created_at_idx" ON "petty_cash_counts"("fund_id", "created_at");

-- AddForeignKey
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_expenses" ADD CONSTRAINT "petty_cash_expenses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_expenses" ADD CONSTRAINT "petty_cash_expenses_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "petty_cash_funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_expenses" ADD CONSTRAINT "petty_cash_expenses_advance_id_fkey" FOREIGN KEY ("advance_id") REFERENCES "petty_cash_advances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_expenses" ADD CONSTRAINT "petty_cash_expenses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_expenses" ADD CONSTRAINT "petty_cash_expenses_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "petty_cash_settlements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_advances" ADD CONSTRAINT "petty_cash_advances_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_advances" ADD CONSTRAINT "petty_cash_advances_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "petty_cash_funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_settlements" ADD CONSTRAINT "petty_cash_settlements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_settlements" ADD CONSTRAINT "petty_cash_settlements_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "petty_cash_funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_counts" ADD CONSTRAINT "petty_cash_counts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_counts" ADD CONSTRAINT "petty_cash_counts_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "petty_cash_funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un gasto, un vale o un arqueo no pueden quedar con un monto que no sea positivo.
ALTER TABLE "petty_cash_funds" ADD CONSTRAINT "petty_cash_funds_fixed_amount_check" CHECK ("fixed_amount" > 0);
ALTER TABLE "petty_cash_expenses" ADD CONSTRAINT "petty_cash_expenses_amount_check" CHECK ("amount" > 0);
ALTER TABLE "petty_cash_advances" ADD CONSTRAINT "petty_cash_advances_amount_check" CHECK ("amount" > 0);

INSERT INTO "permissions" ("id", "key") VALUES
  ('treasury-petty-cash-operate-v1', 'treasury:petty-cash:operate'),
  ('treasury-petty-cash-approve-v1', 'treasury:petty-cash:approve')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r.tenant_id, r.id, p.id
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r.is_system = true
  AND p.key IN ('treasury:petty-cash:operate', 'treasury:petty-cash:approve')
ON CONFLICT DO NOTHING;

-- Quien administra Tesorería también aprueba los gastos y las rendiciones de caja chica.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT DISTINCT rp.tenant_id, rp.role_id, op.id
FROM "role_permissions" rp
JOIN "permissions" cur ON cur.id = rp.permission_id
CROSS JOIN "permissions" op
WHERE op.key = 'treasury:petty-cash:approve'
  AND cur.key = 'treasury:manage'
ON CONFLICT DO NOTHING;
