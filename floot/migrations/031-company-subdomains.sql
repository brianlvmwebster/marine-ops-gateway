BEGIN;
ALTER TABLE platform_companies ADD COLUMN IF NOT EXISTS subdomain text;
UPDATE platform_companies SET subdomain=CASE WHEN id='00000000-0000-4000-8000-000000000001' THEN 'lakeviewwebster' ELSE slug END WHERE subdomain IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS platform_company_subdomain_unique ON platform_companies(subdomain);
CREATE TABLE IF NOT EXISTS platform_login_transfers (
 code_hash text PRIMARY KEY, state_hash text NOT NULL, target_origin text NOT NULL,
 session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
COMMIT;
