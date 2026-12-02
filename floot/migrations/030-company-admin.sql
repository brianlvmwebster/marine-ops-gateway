BEGIN;
ALTER TABLE platform_companies ADD COLUMN IF NOT EXISTS logo bytea;
ALTER TABLE platform_companies ADD COLUMN IF NOT EXISTS logo_version integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS platform_login_policy (
 user_id integer PRIMARY KEY REFERENCES users(id),
 microsoft boolean NOT NULL DEFAULT true, google boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1, CHECK(microsoft OR google)
);
CREATE TABLE IF NOT EXISTS platform_identities (
 provider text NOT NULL CHECK(provider IN ('microsoft','google')),
 subject text NOT NULL, user_id integer NOT NULL REFERENCES users(id),
 PRIMARY KEY(provider,subject), UNIQUE(user_id,provider)
);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS login_provider text NOT NULL DEFAULT 'microsoft';
INSERT INTO platform_companies(id,slug,name) VALUES
 ('00000000-0000-4000-8000-000000000001','lakeview','Lakeview Marine'),
 ('00000000-0000-4000-8000-000000000002','mot-demo','MOT Demo Company') ON CONFLICT DO NOTHING;
UPDATE platform_companies SET name='Lakeview Marine',version=version+1
 WHERE id='00000000-0000-4000-8000-000000000001' AND name='Lakeview';
-- Add approved emails that have not logged in yet; never copy customer records into Demo.
INSERT INTO users(email,display_name)
 SELECT lower(m.email),split_part(m.email,'@',1) FROM native_gateway_members m
 WHERE NOT EXISTS(SELECT 1 FROM users u WHERE lower(u.email)=lower(m.email)) ON CONFLICT DO NOTHING;
INSERT INTO platform_memberships(company_id,user_id,role,status)
 SELECT '00000000-0000-4000-8000-000000000001',u.id,
 CASE WHEN m.role='admin' THEN 'owner' ELSE 'member' END,
 CASE WHEN m.enabled THEN 'active' ELSE 'suspended' END
 FROM native_gateway_members m JOIN users u ON lower(u.email)=lower(m.email)
 ON CONFLICT DO NOTHING;
INSERT INTO platform_login_policy(user_id) SELECT DISTINCT user_id FROM platform_memberships ON CONFLICT DO NOTHING;
INSERT INTO platform_login_policy(user_id) SELECT user_id FROM platform_operators ON CONFLICT DO NOTHING;
UPDATE native_gateway_members m SET auth_user_id=u.id,service_user_id=coalesce(m.service_user_id,'platform:'||u.id)
 FROM users u WHERE lower(u.email)=lower(m.email) AND (m.auth_user_id IS NULL OR m.auth_user_id=u.id);
-- Preserve immutable identities already approved by Lakeview's existing login.
DO $$ BEGIN IF to_regclass('oauth_accounts') IS NOT NULL THEN
INSERT INTO platform_identities(provider,subject,user_id)
 SELECT 'microsoft',lower(provider_user_id),user_id FROM oauth_accounts
 WHERE provider='microsoft' AND provider_user_id ~* '^5b007bab-2109-468d-ac89-c12281d41515:[0-9a-f-]{36}$'
 ON CONFLICT DO NOTHING;
END IF; END $$;
COMMIT;
