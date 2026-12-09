-- Hasta ahora sales:read sin sales:manage mostraba solo los pedidos propios en
-- el listado (no en el detalle). Ese caso pasa a sales:read:own, que lo aplica
-- en todas partes, y sales:read queda como "ver todo".

-- Quien gestiona ventas también las ve todas.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r.tenant_id, r.id, p.id
FROM "roles" r
JOIN "role_permissions" rp ON rp.role_id = r.id
JOIN "permissions" m ON m.id = rp.permission_id AND m.key = 'sales:manage'
CROSS JOIN "permissions" p
WHERE p.key = 'sales:read'
ON CONFLICT DO NOTHING;

CREATE TEMP TABLE "sales_managers" AS
SELECT ur.user_id
FROM "user_roles" ur
JOIN "role_permissions" rp ON rp.role_id = ur.role_id
JOIN "permissions" p ON p.id = rp.permission_id AND p.key = 'sales:manage'
UNION
SELECT up.user_id
FROM "user_permissions" up
JOIN "permissions" p ON p.id = up.permission_id AND p.key = 'sales:manage';

-- Roles con sales:read y sin sales:manage.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT rp.tenant_id, rp.role_id, own.id
FROM "role_permissions" rp
JOIN "roles" r ON r.id = rp.role_id AND r.is_system = false
JOIN "permissions" rd ON rd.id = rp.permission_id AND rd.key = 'sales:read'
CROSS JOIN "permissions" own
WHERE own.key = 'sales:read:own'
  AND NOT EXISTS (
    SELECT 1 FROM "role_permissions" m
    JOIN "permissions" mp ON mp.id = m.permission_id AND mp.key = 'sales:manage'
    WHERE m.role_id = rp.role_id
  )
ON CONFLICT DO NOTHING;

DELETE FROM "role_permissions" rp
USING "roles" r, "permissions" rd
WHERE r.id = rp.role_id AND r.is_system = false
  AND rd.id = rp.permission_id AND rd.key = 'sales:read'
  AND NOT EXISTS (
    SELECT 1 FROM "role_permissions" m
    JOIN "permissions" mp ON mp.id = m.permission_id AND mp.key = 'sales:manage'
    WHERE m.role_id = rp.role_id
  );

-- Permisos extra de usuarios que no gestionan ventas por ningún lado.
INSERT INTO "user_permissions" ("tenant_id", "user_id", "permission_id")
SELECT up.tenant_id, up.user_id, own.id
FROM "user_permissions" up
JOIN "permissions" rd ON rd.id = up.permission_id AND rd.key = 'sales:read'
CROSS JOIN "permissions" own
WHERE own.key = 'sales:read:own'
  AND up.user_id NOT IN (SELECT user_id FROM "sales_managers")
ON CONFLICT DO NOTHING;

DELETE FROM "user_permissions" up
USING "permissions" rd
WHERE rd.id = up.permission_id AND rd.key = 'sales:read'
  AND up.user_id NOT IN (SELECT user_id FROM "sales_managers");

-- Quien gestiona ventas por un permiso extra también las ve todas.
INSERT INTO "user_permissions" ("tenant_id", "user_id", "permission_id")
SELECT u.tenant_id, u.id, rd.id
FROM "users" u
JOIN "sales_managers" sm ON sm.user_id = u.id
CROSS JOIN "permissions" rd
WHERE rd.key = 'sales:read'
  AND NOT EXISTS (
    SELECT 1 FROM "user_roles" ur
    JOIN "role_permissions" rp ON rp.role_id = ur.role_id
    WHERE ur.user_id = u.id AND rp.permission_id = rd.id
  )
ON CONFLICT DO NOTHING;

DROP TABLE "sales_managers";
