-- El nombre de una cuenta se repite entre sucursales (Caja 1 en cada una), no dentro de la misma.
DROP INDEX "financial_accounts_tenant_id_name_key";

CREATE UNIQUE INDEX "financial_accounts_tenant_id_branch_id_name_key" ON "financial_accounts"("tenant_id", "branch_id", "name");

-- Postgres no compara nulos en un índice único: las de todas las sucursales van aparte.
CREATE UNIQUE INDEX "financial_accounts_tenant_id_name_global_key" ON "financial_accounts"("tenant_id", "name") WHERE "branch_id" IS NULL;
