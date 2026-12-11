-- Tesorería: cuentas, libro de movimientos multimoneda y cotizaciones.
-- Después: pnpm db:tenant-rls y pnpm db:app-role.
-- CreateEnum
CREATE TYPE "FinancialAccountType" AS ENUM ('CASH', 'BANK', 'CARD_SETTLEMENT', 'INVESTMENT');

-- CreateEnum
CREATE TYPE "TreasuryDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "TreasurySource" AS ENUM ('OPENING', 'TRANSFER', 'ADJUSTMENT', 'SALE_PAYMENT', 'DOWN_PAYMENT', 'PAYMENT_RECORD', 'PAYMENT_RECEIPT', 'LOAN_ADVANCE', 'SUPPLIER_PAYMENT', 'BILLING_REFUND', 'PAYROLL');

-- CreateTable
CREATE TABLE "financial_accounts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "FinancialAccountType" NOT NULL,
    "branch_id" TEXT,
    "currency" TEXT NOT NULL,
    "bank_name" TEXT,
    "account_number" TEXT,
    "opening_balance" DECIMAL(23,8) NOT NULL DEFAULT 0,
    "opening_date" DATE NOT NULL,
    "balance" DECIMAL(23,8) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "financial_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_account_defaults" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL,
    "branch_id" TEXT,
    "account_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_account_defaults_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "treasury_movements" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "direction" "TreasuryDirection" NOT NULL,
    "amount" DECIMAL(23,8) NOT NULL,
    "exchange_rate" DECIMAL(23,8) NOT NULL DEFAULT 1,
    "base_amount" DECIMAL(23,8) NOT NULL,
    "value_date" DATE NOT NULL,
    "source_type" "TreasurySource" NOT NULL,
    "source_id" TEXT NOT NULL,
    "transfer_id" TEXT,
    "reference" TEXT,
    "description" TEXT,
    "created_by_id" TEXT,
    "reconciled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "treasury_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exchange_rates" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "rate" DECIMAL(23,8) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "treasury_settings" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "enabled_currencies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "treasury_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "financial_accounts_tenant_id_is_active_idx" ON "financial_accounts"("tenant_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "financial_accounts_tenant_id_name_key" ON "financial_accounts"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "financial_account_defaults_tenant_id_payment_method_idx" ON "financial_account_defaults"("tenant_id", "payment_method");

-- CreateIndex
CREATE INDEX "financial_account_defaults_account_id_idx" ON "financial_account_defaults"("account_id");

-- CreateIndex
CREATE INDEX "treasury_movements_account_id_value_date_idx" ON "treasury_movements"("account_id", "value_date");

-- CreateIndex
CREATE INDEX "treasury_movements_tenant_id_transfer_id_idx" ON "treasury_movements"("tenant_id", "transfer_id");

-- CreateIndex
CREATE UNIQUE INDEX "treasury_movements_tenant_id_source_type_source_id_account__key" ON "treasury_movements"("tenant_id", "source_type", "source_id", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "exchange_rates_tenant_id_currency_date_key" ON "exchange_rates"("tenant_id", "currency", "date");

-- CreateIndex
CREATE UNIQUE INDEX "treasury_settings_tenant_id_key" ON "treasury_settings"("tenant_id");

-- AddForeignKey
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_account_defaults" ADD CONSTRAINT "financial_account_defaults_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_account_defaults" ADD CONSTRAINT "financial_account_defaults_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_account_defaults" ADD CONSTRAINT "financial_account_defaults_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treasury_movements" ADD CONSTRAINT "treasury_movements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treasury_movements" ADD CONSTRAINT "treasury_movements_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treasury_settings" ADD CONSTRAINT "treasury_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Una sola cuenta por defecto por medio de pago y sucursal, y una general.
CREATE UNIQUE INDEX "financial_account_defaults_branch_key" ON "financial_account_defaults"("tenant_id", "payment_method", "branch_id") WHERE "branch_id" IS NOT NULL;
CREATE UNIQUE INDEX "financial_account_defaults_general_key" ON "financial_account_defaults"("tenant_id", "payment_method") WHERE "branch_id" IS NULL;

INSERT INTO "permissions" ("id", "key") VALUES
  ('treasury-read-v1', 'treasury:read'),
  ('treasury-manage-v1', 'treasury:manage'),
  ('treasury-move-v1', 'treasury:move')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r.tenant_id, r.id, p.id
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r.is_system = true
  AND p.key IN ('treasury:read', 'treasury:manage', 'treasury:move')
ON CONFLICT DO NOTHING;
