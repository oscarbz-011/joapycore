-- Columnas que quedaron en desuso con las solicitudes de acceso (#94).
ALTER TABLE "users" DROP COLUMN "temp_password_encrypted";
ALTER TABLE "positions" DROP CONSTRAINT IF EXISTS "positions_role_id_fkey";
ALTER TABLE "positions" DROP COLUMN "role_id";
ALTER TABLE "employees" DROP COLUMN "is_courier";
