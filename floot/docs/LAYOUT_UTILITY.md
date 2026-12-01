# Layout Utility

Layout Utility opens at `/layouts` from the company gateway. It is independent of Marine Ops/Dashboard and Service Desk access. The dashboard sidebar and Company settings omit it; platform administrators manage the separate `layouts` entitlement. Initially available to Lakeview only.

The existing native editor retains space sizing, boats, docks, obstacles, catalogs, venue details, undo, JSON import/export and printing. Shared plans support Save, Save as, Load, Rename and Delete with optimistic revisions. The standalone API checks active company membership and the Layout Utility entitlement on every operation. Writes require the exact Origin and bounded validated payloads. Audit entries contain IDs and revisions, not layout contents.

Migration `028-layouts.sql` preserves imported `saved_layouts` IDs, documents, revisions and timestamps, assigning the existing plans to Lakeview. It creates the table when absent and registers the tool without re-enabling an existing disabled entitlement. Run `node --import tsx scripts/migrate-layouts.ts` as an operator in the intended standalone environment before enabling the route. The script is guarded against Floot and unintended databases; production additionally grants the existing application role scoped table access. No migration runs at web startup.

Route-local query caches reset on company/account changes. Browser recovery drafts are scoped to the signed-in account and company. Older unscoped browser drafts remain in storage but are not automatically opened under another identity; an exported layout JSON can still be opened. Saved server layouts remain shared by the company.

Verification uses `tests/platform-layouts.test.mjs` for HTTP boundaries and a disposable PostgreSQL schema for migration preservation/idempotence, save/copy/rename/delete, stale writes, company isolation, membership revocation, and operation with Service Desk disabled. Production runtime tests include anonymous denial of all three layout routes. Staging verification and release status are recorded below; production promotion requires the owner's release request.
