-- CreateEnum
CREATE TYPE "AccessRequestKind" AS ENUM ('ACCESS', 'REVIEW');

-- AlterTable
ALTER TABLE "access_requests" ADD COLUMN "kind" "AccessRequestKind" NOT NULL DEFAULT 'ACCESS',
ADD COLUMN "detail" JSONB;
