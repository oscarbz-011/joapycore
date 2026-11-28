-- La clave temporal ya no se guarda: se muestra una vez y se envía al correo.
-- La columna queda vacía hasta la próxima entrega, así el código anterior sigue
-- funcionando mientras se despliega. Quien tenga una clave vigente puede usarla.
UPDATE "users"
SET "temp_password_encrypted" = NULL
WHERE "temp_password_encrypted" IS NOT NULL;
