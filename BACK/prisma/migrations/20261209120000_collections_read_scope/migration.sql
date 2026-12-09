-- Hasta ahora collections:read sin collections:manage mostraba solo las rutas
-- propias en el listado (no en el detalle). Ese caso pasa a
-- collections:read:own, y collections:read queda como "ver todo".

-- Quien gestiona cobranzas también las ve todas.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r.tenant_id, r.id, p.id
FROM "roles" r
JOIN "role_permissions" rp ON rp.role_id = r.id
JOIN "permissions" m ON m.id = rp.permission_id AND m.key = 'collections:manage'
CROSS JOIN "permissions" p
WHERE p.key = 'collections:read'
ON CONFLICT DO NOTHING;

CREATE TEMP TABLE "collections_managers" AS
SELECT ur.user_id
FROM "user_roles" ur
JOIN "role_permissions" rp ON rp.role_id = ur.role_id
JOIN "permissions" p ON p.id = rp.permission_id AND p.key = 'collections:manage'
UNION
SELECT up.user_id
FROM "user_permissions" up
JOIN "permissions" p ON p.id = up.permission_id AND p.key = 'collections:manage';

-- Roles con collections:read y sin collections:manage.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT rp.tenant_id, rp.role_id, own.id
FROM "role_permissions" rp
JOIN "roles" r ON r.id = rp.role_id AND r.is_system = false
JOIN "permissions" rd ON rd.id = rp.permission_id AND rd.key = 'collections:read'
CROSS JOIN "permissions" own
WHERE own.key = 'collections:read:own'
  AND NOT EXISTS (
    SELECT 1 FROM "role_permissions" m
    JOIN "permissions" mp ON mp.id = m.permission_id AND mp.key = 'collections:manage'
    WHERE m.role_id = rp.role_id
  )
ON CONFLICT DO NOTHING;

DELETE FROM "role_permissions" rp
USING "roles" r, "permissions" rd
WHERE r.id = rp.role_id AND r.is_system = false
  AND rd.id = rp.permission_id AND rd.key = 'collections:read'
  AND NOT EXISTS (
    SELECT 1 FROM "role_permissions" m
    JOIN "permissions" mp ON mp.id = m.permission_id AND mp.key = 'collections:manage'
    WHERE m.role_id = rp.role_id
  );

-- Permisos extra de usuarios que no gestionan cobranzas por ningún lado.
INSERT INTO "user_permissions" ("tenant_id", "user_id", "permission_id")
SELECT up.tenant_id, up.user_id, own.id
FROM "user_permissions" up
JOIN "permissions" rd ON rd.id = up.permission_id AND rd.key = 'collections:read'
CROSS JOIN "permissions" own
WHERE own.key = 'collections:read:own'
  AND up.user_id NOT IN (SELECT user_id FROM "collections_managers")
ON CONFLICT DO NOTHING;

DELETE FROM "user_permissions" up
USING "permissions" rd
WHERE rd.id = up.permission_id AND rd.key = 'collections:read'
  AND up.user_id NOT IN (SELECT user_id FROM "collections_managers");

-- Quien gestiona cobranzas por un permiso extra también las ve todas.
INSERT INTO "user_permissions" ("tenant_id", "user_id", "permission_id")
SELECT u.tenant_id, u.id, rd.id
FROM "users" u
JOIN "collections_managers" sm ON sm.user_id = u.id
CROSS JOIN "permissions" rd
WHERE rd.key = 'collections:read'
  AND NOT EXISTS (
    SELECT 1 FROM "user_roles" ur
    JOIN "role_permissions" rp ON rp.role_id = ur.role_id
    WHERE ur.user_id = u.id AND rp.permission_id = rd.id
  )
ON CONFLICT DO NOTHING;

DROP TABLE "collections_managers";
