-- El correo de la cuenta lo asigna quien aprueba la solicitud; el legajo
-- guarda, si se quiere, el correo personal.
-- AlterTable
ALTER TABLE "access_requests" ALTER COLUMN "email" DROP NOT NULL;

-- AlterTable
ALTER TABLE "employees" ADD COLUMN "personal_email" TEXT;
