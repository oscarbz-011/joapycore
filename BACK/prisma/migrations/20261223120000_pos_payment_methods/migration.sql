-- CreateTable
CREATE TABLE "pos_payment_methods" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PaymentMethod" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pos_payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pos_payment_methods_tenant_id_is_active_idx" ON "pos_payment_methods"("tenant_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "pos_payment_methods_tenant_id_name_key" ON "pos_payment_methods"("tenant_id", "name");

-- AlterTable
ALTER TABLE "sale_payments" ADD COLUMN "method_name" TEXT;
