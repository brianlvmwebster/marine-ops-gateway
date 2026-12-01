-- Preserve imported layout IDs, documents and revisions; no Service Desk dependency.
BEGIN;
CREATE TABLE IF NOT EXISTS saved_layouts (
 id uuid PRIMARY KEY, name text NOT NULL, document jsonb NOT NULL,
 revision integer NOT NULL DEFAULT 1, updated_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE saved_layouts ADD COLUMN IF NOT EXISTS company_id uuid NOT NULL
 DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES platform_companies(id);
CREATE INDEX IF NOT EXISTS saved_layouts_company_updated ON saved_layouts(company_id,updated_at DESC);
INSERT INTO platform_tools(key,name,path,available,rollout_company_id) VALUES
 ('layouts','Layout Utility','/layouts',true,'00000000-0000-4000-8000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO platform_entitlements(company_id,tool_key,status) VALUES
 ('00000000-0000-4000-8000-000000000001','layouts','enabled') ON CONFLICT DO NOTHING;
COMMIT;
