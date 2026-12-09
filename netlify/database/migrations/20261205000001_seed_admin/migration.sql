-- SANTA SECURITY (CODEX MARKET) — Initial Administrative & Catalog Seed Migration
-- Idempotent DML applied by Netlify Database on first deploy.

INSERT INTO "AdminUser" (
  "id", "email", "username", "passwordHash", "role", "isActive", "twoFactorEnabled", "createdAt", "updatedAt"
) VALUES (
  'admin_codex_super_01',
  'admin@codexmarket.com',
  'codex_admin',
  '$argon2id$v=19$m=65536,t=3,p=1$OUcTF7+BQbxv50WDpkqbAg$A88gsf0cvK0FtrE3VOvDrEq8PrlrXucNLtb4TcgR3YU',
  'SUPER_ADMIN',
  true,
  false,
  NOW(),
  NOW()
)
ON CONFLICT ("email") DO NOTHING;

INSERT INTO "SystemSetting" ("key", "value", "description", "updatedAt")
VALUES (
  'security_policy',
  '{"tokenTtlSeconds":3600,"graceWindowHours":24,"replayWindowSeconds":300,"strictIpBinding":true,"autoBindPendingIp":true,"defaultMaxServers":1,"expiringSoonDays":7,"allowedDomains":["https://santa-security-codex.netlify.app"],"apiBaseUrl":"https://santa-security-codex.netlify.app","codexMarketEnabled":false}'::jsonb,
  'Global Santa Security licensing, grace window, and API policy configuration',
  NOW()
)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "Product" (
  "id", "name", "slug", "description", "currentVersion", "category", "status", "compatibleResources", "priceCents", "createdAt", "updatedAt"
) VALUES
(
  'prod_loading_screen_01',
  'Codex Loading Screen Pro',
  'loading_screen',
  'Pantalla de carga animada DX/CEF para servidores MTA:SA con música y noticias.',
  '1.2.0',
  'UI / Interface',
  'ACTIVE',
  '["santa_security", "codex_core"]'::jsonb,
  2500,
  NOW(),
  NOW()
),
(
  'prod_tactical_hud_01',
  'Codex Tactical HUD',
  'tactical_hud',
  'HUD táctico oscuro y minimapa avanzado para servidores Roleplay y Freeroam.',
  '2.0.1',
  'UI / Interface',
  'ACTIVE',
  '["santa_security"]'::jsonb,
  3500,
  NOW(),
  NOW()
)
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "ProductVersion" ("id", "productId", "version", "changelog", "isLatest", "releasedAt", "createdAt")
VALUES
  ('pver_loading_120', 'prod_loading_screen_01', '1.2.0', 'Integración Santa Security Ed25519', true, NOW(), NOW()),
  ('pver_hud_201', 'prod_tactical_hud_01', '2.0.1', 'Manifiesto SHA-256 anti-tampering', true, NOW(), NOW())
ON CONFLICT ("productId", "version") DO NOTHING;

INSERT INTO "Client" ("id", "name", "email", "discordTag", "company", "status", "createdAt", "updatedAt")
VALUES (
  'client_valhalla_01',
  'Valhalla Roleplay',
  'owner@valhallarp.example',
  'valhalla_dev',
  'Valhalla Network',
  'ACTIVE',
  NOW(),
  NOW()
)
ON CONFLICT ("email") DO NOTHING;
