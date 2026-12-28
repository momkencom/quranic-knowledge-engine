BEGIN;

-- Taxonomy retirement is an administrator-only capability. Keep this additive
-- migration separate so databases that already applied migration 021 receive it.
INSERT INTO qke_permissions(permission_key, description)
VALUES ('qke.themes.admin', 'Retire Quranic theme taxonomy nodes')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO qke_role_permissions(role_id, permission_id)
SELECT r.id, p.id
FROM qke_roles r
JOIN qke_permissions p ON p.permission_key = 'qke.themes.admin'
WHERE r.role_key = 'qke_administrator'
ON CONFLICT DO NOTHING;

INSERT INTO qke_schema_migrations(version)
VALUES ('022_quranic_themes_admin_permission')
ON CONFLICT DO NOTHING;

COMMIT;
