-- Código de barras propio del producto: lo lee el lector de la caja.
ALTER TABLE "products" ADD COLUMN "barcode" TEXT;

CREATE UNIQUE INDEX "products_tenant_id_barcode_key" ON "products"("tenant_id", "barcode");
