-- Arqueo por billetes y monedas, fondo de apertura y depósito al cerrar.
ALTER TYPE "TreasurySource" ADD VALUE 'CASH_FUND';

ALTER TABLE "cash_sessions"
  ADD COLUMN "opening_count" JSONB,
  ADD COLUMN "fund_amount" DECIMAL(23,8),
  ADD COLUMN "fund_account_id" TEXT,
  ADD COLUMN "fund_origin" TEXT,
  ADD COLUMN "closing_count" JSONB,
  ADD COLUMN "kept_amount" DECIMAL(23,8),
  ADD COLUMN "deposit_account_id" TEXT,
  ADD COLUMN "deposit_amount" DECIMAL(23,8);
