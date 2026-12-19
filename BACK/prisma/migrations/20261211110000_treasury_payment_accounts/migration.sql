-- AlterTable
ALTER TABLE "billing_refunds" ADD COLUMN     "financial_account_id" TEXT;

-- AlterTable
ALTER TABLE "payment_receipts" ADD COLUMN     "financial_account_id" TEXT;

-- AlterTable
ALTER TABLE "payroll_records" ADD COLUMN     "financial_account_id" TEXT,
ADD COLUMN     "payment_method" "PaymentMethod";

-- AlterTable
ALTER TABLE "payment_records" ADD COLUMN     "financial_account_id" TEXT;

-- AlterTable
ALTER TABLE "pos_terminals" ADD COLUMN     "financial_account_id" TEXT;

-- AlterTable
ALTER TABLE "supplier_payments" ADD COLUMN     "financial_account_id" TEXT;

-- AlterTable
ALTER TABLE "sale_payments" ADD COLUMN     "financial_account_id" TEXT;

-- AlterTable
ALTER TABLE "down_payments" ADD COLUMN     "financial_account_id" TEXT;
