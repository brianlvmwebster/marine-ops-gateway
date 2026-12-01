# Repair order statuses — December 1, 2026

Orders and individual job lines use only New, In Progress, Awaiting Parts, Done, and Canceled. Status selectors, filters, scheduling, imports, and checklist completion use this vocabulary. Done job lines are checked. Scheduling a job does not change its work status. Admin review remains separate metadata and locks the reviewed Done record.

Overview RO cards provide a single-row New / IP / Parts / Done control in gold, blue, orange, and green. Clicking a different segment posts the order ID, current version, and full status to the existing workflow endpoint. The saved status appears pressed; controls disable during saving and after admin review. Errors retain the previous selection and offer a refresh. Canceled orders remain labeled explicitly with no segment selected.

Existing Pending/Scheduled records map to New; Onsite maps to In Progress; Ready/Completed/Ready to Cashier/Cashiered map to Done; Cancelled maps to Canceled. Existing In progress/Awaiting parts spelling is standardized. Lightspeed waiting-for-parts job lines now map to Awaiting Parts. Original source notes and import baselines are retained; comparisons normalize legacy status names before resolving local edits.

Migration 029 updates stored order and line statuses transactionally, preserves review metadata, and increments each affected order version once. Re-running it is a no-op. Migration 025 recognizes the newer constraint and cannot restore retired cashiering states. Run `node --import tsx scripts/migrate-repair-statuses.ts` explicitly against the standalone development database before accepting edits with the new app. No migration runs on web startup. Production promotion remains separate. Outlook sync stays paused.

Validation includes five-status input restrictions, legacy normalization, source merge preservation, reviewed Done locking, and PostgreSQL migration/constraint/idempotence checks in Linux CI.
