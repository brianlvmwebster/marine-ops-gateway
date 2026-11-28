# Repair Orders

The November 28 production release includes the Administration uploader and RO routes. Uploaded Excel workbooks are never persisted to cloud storage: the browser parses them in a worker, sends the temporary parsed bundle for check/apply, and clears its file selections and bundle after a successful apply. Only accepted mapped source baselines and count/status audit records remain alongside the operational data. The user's original local files are not deleted.

Open **Service → Repair Orders** in Marine Ops staging. The management page searches repair order numbers, customer names, vessel descriptions and VINs. It filters by Service status and defaults to the latest promised date. Other sort options include earliest promised date, creation date, most recent update and customer name.

The Promised field uses the Lightspeed Date & Time Promised in Eastern Time where supplied. Repair Order details also show the original creation date. Promised times can be entered on new and editable orders. The promised date does not schedule an appointment or change the service date.

The Service Overview shows searchable, paginated Repair Order tiles with status, priority and sort controls. Each tile lists the RO job titles as a read-only checklist. Ready to Cashier and Cashiered are the checked statuses. Change a line's status from the repair order itself.

New orders require a shared customer, an available unit assigned to that customer and at least one job line. They start unscheduled. Each line has requested work, status and notes. Open an order to edit existing lines or add more. Use Cancelled to retain a line in the order history when work will not proceed.

Each existing Service Job record is a repair order. Its original RO number, workflow and history carry forward. New orders use the same Service record identity and receive an `RO-<number>` reference. Child job lines are stored separately and reference the Service record UUID. Customer and unit histories continue to link to the Service record. Reviewed and completed Service records stay locked.

## Import reconciliation

Administration → Import updates → ROs accepts three separate Lightspeed Excel files: **ROs**, **RO Jobs**, and **RO Units**. All three are required for one combined check and apply. Use matching export scopes; recent exports do not mark older orders or missing job lines for deletion. Numbers remain text, including leading zeros. RO Units is the export with Customer Number, Customer Unit-Make, Customer Unit-VIN 1 and Repair Order headings, not the general Customer Units export.

The combined check matches existing ROs by their original number, job lines by RO number and Job ID, and active existing customer/unit records by Lightspeed customer number and VIN. Identical duplicate rows collapse; conflicting duplicates, unmatched or ambiguous relationships, unknown statuses/dates and reviewed completed orders are held. One held child holds its entire RO. Child rows whose parent is outside the ROs file are also reported. Missing customer/unit master records must be resolved first; this uploader does not create them.

The first explicitly reviewed sync establishes a mapped source baseline and can replace the displayed RO fields. Subsequent syncs use three-way comparisons to preserve local-only edits and hold competing edits. Source baselines preserve omitted optional fields (such as RO Category in a recent export). Source notes and status are mapped into job lines; cashiering statuses retain their distinct values. Application is one serializable transaction, with a preview hash covering all affected data and related customer/unit records. A stale preview requires another check. Repeating a completed apply is idempotent. This flow never invokes Outlook or changes calendar eligibility on existing records.

Migration `026-ro-sync.sql` stores accepted baselines in the database. `staging/migrate-ro-sync.ts` applies just that schema to staging. Tests in `tests/platform-ro-sync.test.mjs` cover parsing, date/status handling, authorization, combined-file requirements, duplicate/orphan rows, local conflicts, stale previews, repeat applications and transaction rollback using synthetic records.

Verified November 28, 2026: frontend and PostgreSQL CI passed. The staging baseline table was created without changing operational records. The initial migration attempt rejected an unreserved transaction and was corrected to reserve one connection. Browser verification confirmed three separately labeled selectors, a disabled check until all three are selected, combined comparison results and a matching Not applied audit entry for synthetic unmatched data. The bulk parser removes exact duplicates before upload; conflicting identities remain visible. Production promotion is separate from this development/staging change.
