-- El depósito al cerrar una caja queda pendiente hasta que Tesorería confirma que llegó.
ALTER TYPE "TreasurySource" ADD VALUE 'CASH_DEPOSIT';

CREATE TYPE "CashDepositStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

CREATE TABLE "cash_deposits" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "from_account_id" TEXT NOT NULL,
    "to_account_id" TEXT NOT NULL,
    "amount" DECIMAL(23,8) NOT NULL,
    "status" "CashDepositStatus" NOT NULL DEFAULT 'PENDING',
    "sent_by_id" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_amount" DECIMAL(23,8),
    "difference" DECIMAL(23,8),
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "out_movement_id" TEXT,
    "in_movement_id" TEXT,
    "return_movement_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_deposits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cash_deposits_session_id_key" ON "cash_deposits"("session_id");
CREATE UNIQUE INDEX "cash_deposits_out_movement_id_key" ON "cash_deposits"("out_movement_id");
CREATE UNIQUE INDEX "cash_deposits_in_movement_id_key" ON "cash_deposits"("in_movement_id");
CREATE UNIQUE INDEX "cash_deposits_return_movement_id_key" ON "cash_deposits"("return_movement_id");
CREATE INDEX "cash_deposits_tenant_id_status_idx" ON "cash_deposits"("tenant_id", "status");
CREATE INDEX "cash_deposits_to_account_id_status_idx" ON "cash_deposits"("to_account_id", "status");

ALTER TABLE "cash_deposits" ADD CONSTRAINT "cash_deposits_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_deposits" ADD CONSTRAINT "cash_deposits_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_deposits" ADD CONSTRAINT "cash_deposits_from_account_id_fkey" FOREIGN KEY ("from_account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_deposits" ADD CONSTRAINT "cash_deposits_to_account_id_fkey" FOREIGN KEY ("to_account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
