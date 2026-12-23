-- CreateTable
CREATE TABLE "pos_settings" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "payment_methods" "PaymentMethod"[] DEFAULT ARRAY['CASH', 'QR', 'CARD']::"PaymentMethod"[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pos_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pos_settings_tenant_id_key" ON "pos_settings"("tenant_id");
