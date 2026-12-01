BEGIN;
SELECT pg_advisory_xact_lock(702901);
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='repair_order_lines'::regclass
   AND conname='repair_order_lines_status_check' AND pg_get_constraintdef(oid) LIKE '%Awaiting Parts%') THEN RETURN; END IF;
 LOCK TABLE service_jobs, repair_order_lines IN SHARE ROW EXCLUSIVE MODE;
 ALTER TABLE repair_order_lines DROP CONSTRAINT IF EXISTS repair_order_lines_status_check;
 CREATE TEMP TABLE changed_order_statuses(id uuid PRIMARY KEY) ON COMMIT DROP;
 WITH changed AS (
  UPDATE repair_order_lines SET status=CASE status
   WHEN 'Pending' THEN 'New' WHEN 'In progress' THEN 'In Progress'
   WHEN 'Ready to Cashier' THEN 'Done' WHEN 'Cashiered' THEN 'Done'
   WHEN 'Cancelled' THEN 'Canceled' ELSE status END
  WHERE status IN ('Pending','In progress','Ready to Cashier','Cashiered','Cancelled') RETURNING order_id
 ) INSERT INTO changed_order_statuses SELECT DISTINCT order_id FROM changed;
 WITH changed AS (
  UPDATE service_jobs SET data=jsonb_set(data,'{status}',to_jsonb(CASE data->>'status'
   WHEN 'Scheduled' THEN 'New' WHEN 'Onsite' THEN 'In Progress'
   WHEN 'In progress' THEN 'In Progress' WHEN 'Awaiting parts' THEN 'Awaiting Parts'
   WHEN 'Ready' THEN 'Done' WHEN 'Completed' THEN 'Done' WHEN 'Cancelled' THEN 'Canceled' END))
  WHERE data->>'status' IN ('Scheduled','Onsite','In progress','Awaiting parts','Ready','Completed','Cancelled') RETURNING id
 ) INSERT INTO changed_order_statuses SELECT id FROM changed ON CONFLICT DO NOTHING;
 UPDATE service_jobs SET version=version+1 WHERE id IN (SELECT id FROM changed_order_statuses);
 ALTER TABLE repair_order_lines ALTER COLUMN status SET DEFAULT 'New';
 ALTER TABLE repair_order_lines ADD CONSTRAINT repair_order_lines_status_check
  CHECK(status IN ('New','In Progress','Awaiting Parts','Done','Canceled'));
END $$;
COMMIT;
