-- El stock por depósito se veía con inventory:products:read; ahora tiene su
-- propio permiso para poder limitarlo a la sucursal. Quien lo veía lo sigue
-- viendo todo.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT rp.tenant_id, rp.role_id, stock.id
FROM "role_permissions" rp
JOIN "permissions" products ON products.id = rp.permission_id
  AND products.key = 'inventory:products:read'
CROSS JOIN "permissions" stock
WHERE stock.key = 'inventory:stock:read'
ON CONFLICT DO NOTHING;

INSERT INTO "user_permissions" ("tenant_id", "user_id", "permission_id")
SELECT up.tenant_id, up.user_id, stock.id
FROM "user_permissions" up
JOIN "permissions" products ON products.id = up.permission_id
  AND products.key = 'inventory:products:read'
CROSS JOIN "permissions" stock
WHERE stock.key = 'inventory:stock:read'
ON CONFLICT DO NOTHING;
