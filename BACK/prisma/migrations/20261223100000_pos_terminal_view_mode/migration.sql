-- CreateEnum
CREATE TYPE "PosViewMode" AS ENUM ('TOUCH', 'DESKTOP');

-- AlterTable
ALTER TABLE "pos_terminals" ADD COLUMN "view_mode" "PosViewMode";
