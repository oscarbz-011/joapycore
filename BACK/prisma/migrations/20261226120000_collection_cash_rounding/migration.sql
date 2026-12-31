-- AlterTable
ALTER TABLE "payment_receipts" ADD COLUMN "rounding" DECIMAL(23,8) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "payment_records" ADD COLUMN "rounding" DECIMAL(23,8) NOT NULL DEFAULT 0;
