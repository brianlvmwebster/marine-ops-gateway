# Repair Orders

The November 28 production release includes the Administration uploader and RO routes. Uploaded Excel workbooks are never persisted to cloud storage: the browser parses them in a worker, sends the temporary parsed bundle for check/apply, and clears its file selections and bundle after a successful apply. Only accepted mapped source baselines and count/status audit records remain alongside the operational data. The user's original local files are not deleted.

Open **Service → Repair Orders** in Marine Ops staging. The management page searches repair order numbers, customer names, vessel descriptions and VINs. It filters by Service status and defaults to the latest promised date. Other sort options include earliest promised date, creation date, most recent update and customer name.

The Promised field uses the Lightspeed Date & Time Promised in Eastern Time where supplied. Repair Order details also show the original creation date. Promised times can be entered on new and editable orders. The promised date does not schedule an appointment or change the service date.

The Service Overview shows searchable, paginated Repair Order tiles with status, priority and sort controls. Each tile lists the RO job titles as a read-only checklist. Ready to Cashier and Cashiered are the checked statuses. Change a line's status from the repair order itself.

Manually created orders require a shared customer, an available unit assigned to that customer and at least one job line. They start unscheduled. Each line has requested work, status and notes. Open an order to edit existing lines or add more. Use Cancelled to retain a line in the order history when work will not proceed.

Each existing Service Job record is a repair order. Its original RO number, workflow and history carry forward. New orders use the same Service record identity and receive an `RO-<number>` reference. Child job lines are stored separately and reference the Service record UUID. Customer and unit histories continue to link to the Service record. Reviewed and completed Service records stay locked.

## Import reconciliation

Administration / Import updates / ROs accepts two separate Lightspeed Excel files: **ROs** and **RO Jobs**. Both are required for one combined check and apply. Units are maintained separately and are not required for routine RO syncs. Use matching export scopes; recent exports do not delete older orders or missing job lines. Numbers remain text, including leading zeros.

The combined check matches existing ROs by their original number and job lines by RO number and Job ID. Existing customer/unit links and unit records are preserved, regardless of the unit maintenance schedule. New imported ROs retain available source contact details without automatically creating or guessing master customer/unit links. Identical duplicate rows collapse; conflicting duplicates, unknown statuses/dates and reviewed completed orders are held. One held child holds its entire RO. Child rows whose parent is outside the ROs file are also reported.

The first explicitly reviewed sync establishes a mapped source baseline and can replace the displayed RO fields. Subsequent syncs use three-way comparisons to preserve local-only edits and hold competing edits. Source baselines preserve omitted optional fields (such as RO Category in a recent export). Source notes and status are mapped into job lines; cashiering statuses retain their distinct values. Application is one serializable transaction, with a preview hash covering all affected RO data and existing relationship IDs. A stale preview requires another check. Repeating a completed apply is idempotent. This flow never invokes Outlook or changes calendar eligibility on existing records.

Migration `026-ro-sync.sql` stores accepted baselines in the database. `staging/migrate-ro-sync.ts` applies just that schema to staging. Tests in `tests/platform-ro-sync.test.mjs` cover parsing, date/status handling, authorization, combined-file requirements, duplicate/orphan rows, local conflicts, stale previews, repeat applications and transaction rollback using synthetic records.

Verified November 28, 2026: frontend and PostgreSQL CI passed. The staging baseline table was created without changing operational records. The initial migration attempt rejected an unreserved transaction and was corrected to reserve one connection. Browser verification confirmed three separately labeled selectors, a disabled check until all three are selected, combined comparison results and a matching Not applied audit entry for synthetic unmatched data. The bulk parser removes exact duplicates before upload; conflicting identities remain visible. Production promotion is separate from this development/staging change.

Imported job lines display Lightspeed Job ID, Lightspeed job status and Customer approval as read-only fields immediately above Job notes. Job notes contains the work description and freeform notes. Existing imported metadata remains intact for subsequent RO syncs and is preserved when notes are edited; this display change does not migrate operational records. Duplicate or multiline label-like paragraphs remain in the editable notes rather than being guessed as source fields.
Order-level Lightspeed status is likewise shown above Order notes. Source fields are read-only; workflow status remains editable through its existing control.
