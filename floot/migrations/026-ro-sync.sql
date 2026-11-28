BEGIN;
CREATE TABLE IF NOT EXISTS repair_order_sync_sources (
 company_id uuid NOT NULL REFERENCES platform_companies(id),
 order_id uuid NOT NULL REFERENCES service_jobs(id),
 source_number text NOT NULL,
 baseline jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,source_number),
 UNIQUE(company_id,order_id)
);
COMMIT;
