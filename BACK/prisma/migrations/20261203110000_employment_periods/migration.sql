-- Períodos de empleo: cada alta hasta su baja, para reingresar en el mismo legajo.
CREATE TABLE "employment_periods" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "hire_date" TIMESTAMP(3) NOT NULL,
    "termination_date" TIMESTAMP(3),
    "contract_type" "ContractType" NOT NULL,
    "area_id" TEXT,
    "position_id" TEXT,
    "branch_id" TEXT,
    "base_salary" DECIMAL(23,8) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employment_periods_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "employment_periods_tenant_id_employee_id_idx" ON "employment_periods"("tenant_id", "employee_id");

ALTER TABLE "employment_periods" ADD CONSTRAINT "employment_periods_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employment_periods" ADD CONSTRAINT "employment_periods_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "employment_periods" ADD CONSTRAINT "employment_periods_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Cada legajo existente tiene un único período: el que guarda hoy.
INSERT INTO "employment_periods" (
    "id", "tenant_id", "employee_id", "hire_date", "termination_date",
    "contract_type", "area_id", "position_id", "branch_id", "base_salary", "created_at"
)
SELECT
    gen_random_uuid()::text, "tenant_id", "id", "hire_date", "termination_date",
    "contract_type", "area_id", "position_id", "branch_id", "base_salary", "created_at"
FROM "employees";
