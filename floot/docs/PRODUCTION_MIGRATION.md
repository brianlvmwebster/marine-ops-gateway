# Production migration status - November 28, 2026

Canonical cutover is complete: https://lakeviewwebster.marineopstech.net is served through Firebase Hosting by `marine-ops-production` on Google Cloud Run. Microsoft sign-in and the restored company workspace were verified in the production browser. Main is promoted only on owner request; development remains the working branch. Production uses the separate `marine_ops_production` database on the shared Cloud SQL instance `marine-ops-staging-db`. Service dashboard Outlook synchronization remains paused.

The November 28 workspace release restores the theme picker, navigation layouts, Administration uploader, Repair Orders, Inventory and access to saved gateway destinations. The production RO baseline migration and scoped application access were verified without changing operational records.

## Historical pre-cutover preparation

The notes below describe the earlier preparation stage; later cutover outcomes are recorded in `IMPORT_AUDIT.md`.

## Verified preparation

- Entra single-tenant application registered with explicit owner approval: client `4b08a629-065a-4e50-a273-809fe9cdf79f`; canonical callback `https://lakeviewwebster.marineopstech.net/_api/auth/microsoft_login_callback`. Certificate expires November 28, 2027; private key held in Google Secret Manager.
- Login implements PKCE, encrypted state cookie, atomic single-use state, nonce, signature/issuer/audience/expiry checks, and restored tenant/object identity plus enabled membership. Thirteen login tests and production startup/access tests passed. Live Microsoft sign-in is still unverified.
- Production runtime refuses staging database configuration and requires paused Outlook. No synthetic login is enabled.
- Unified DockBuilder library uses the customer quote table, preserving contact links and optimistic concurrency across both interfaces. Real PostgreSQL tests passed create/list/open, cross-panel updates, stale saves/deletes, and entitlement denial.
- Cloud Build `4f2cd590-9da0-40ca-83cb-12c0045e62cd` succeeded. Image digest `sha256:f9e2e2b99bc9fb1c8ce411395b746db6238b0bdd2347a9cb2f62630c4aa40232`. Frontend build and runtime/login tests ran inside the image build.
- Production runtime identity and scoped repository/secret/storage/SQL grants approved and applied. Production database and restricted application role now exist; its credential is stored in Secret Manager. The private production service passed SQL readiness, frontend and anonymous-access checks.
- Floot database restored into isolated verification database with all 25 counts/fingerprints matching. All 215 uploaded files copied to private production storage and downloaded for hash verification.

## Release blockers

1. Operational-data backup and migration explicitly approved after the scheduler upload review rejection; scheduler backup now uploaded. Verified merge contains 20,763 jobs, 9,241 customers, 10,315 units, 24,118 parts, five unified quotes, five maps and 139 scheduler jobs. The current Lightspeed data is a baseline: the owner plans fresh syncs after migration.
2. Merge verified transactionally without synthetic identities/operators. Preserved job UUIDs and RO identifiers; reassigned 625 colliding imported internal job numbers with a private crosswalk. Both versions of the conflicting map are retained; image hashes match. Four customer quotes and the standalone Vercel quote now share dock_quotes. Final source reconciliation remains necessary.
3. Private Cloud Storage image access/uploads implemented; all five map rows reference verified objects instead of database image bytes. Real PostgreSQL tests passed for both staging and Cloud Storage mapping paths. Gateway image/member/link routes connected. Reconcile remaining integrations against the production allowlist; AI and Outlook remain disconnected.
4. Separate marine_ops_production database cloned from the verified merge on the existing instance. Runtime role has table/sequence access but no schema creation, privileged role attributes or legacy credential access; verified using its own credential. Fresh Microsoft sessions are required. Test the deployed runtime next.
5. Verify Microsoft sign-in, revocation, library save/reopen from a separate session, and representative jobs/maps/scheduler flows before switching DNS. The registered callback still points at the existing host.
6. Connect and verify branch deployment, then promote tested source to main. Prepared build configuration alone is not continuous deployment.
7. Freeze source writes/imports briefly, reconcile final changes, provision TLS/domain routing, switch GoDaddy DNS, and smoke-test the canonical URL. Preserve rollback hosts/backups. New production writes require reconciliation before rollback.

Detailed backups and records remain outside Git. See IMPORT_AUDIT.md for count-only comparisons and the DockBuilder repository GOOGLE_CLOUD_MIGRATION.md for backup checksums and scoped grants.

## Firebase Hosting continuation

The owner declined a load balancer. No load balancer was created; the unused reserved IP, pending certificate and DNS authorization were removed. Firebase was added to the existing marine-ops project after explicit terms approval, with Analytics disabled. Hosting version sites/marine-ops/versions/f19978f4b53a3333 is released at https://marine-ops.web.app (release 1795883245888000). It rewrites requests to marine-ops-production in us-east1. The custom domain is registered but DNS is unchanged.

Production now uses Firebase-compatible __session cookies for encrypted login state and the application session, with duplicate-cookie rejection and replay tests. Health routes are /health and /ready. The owned marine-ops.web.app origin is explicitly allowlisted for pre-cutover verification. The owner explicitly approved its additional Entra callback and allUsers/run.invoker on marine-ops-production. Both were applied after approval. Application authentication remains required for data access; public checks confirm anonymous library access returns 401. The first live test exposed Firebase Host rewriting; an exact owned-host check now selects the verification callback using X-Forwarded-Host and rejects arbitrary or multi-host values. Microsoft first-login consent remains pending.

The existing billing account is still a Google Cloud free trial, shown in Firebase as expiring January 20, 2027. No billing upgrade was performed. This must be resolved before trial expiry to avoid service interruption.

Build 98146726-248e-4662-a9b4-4d8433f7bf89 passed and image sha256:d0dc9241eeefd09483ad30b11ca998e2399f3bb5c489b7b151c2d9fa33ebda2e deployed as marine-ops-production-00003-kfh. Live Firebase login now returns the approved Firebase callback and __session cookie. Health, SQL readiness and frontend return 200 with no-store. Development/main GitHub deployment workflow is prepared locally; its OIDC trust and scoped deployer grants require explicit approval after automatic review rejected them. DNS remains unchanged; GoDaddy access and existing three Lakeview A records with 600-second TTL verified.

## Verified pre-cutover acceptance

Owner approved first-login Microsoft consent for their account only and scoped branch deployment grants; both applied. Microsoft sign-in, sign-out and fresh-session sign-in passed. A clearly named Migration Verification quote was saved and reopened after signing out. Default save name follows Name - MM/DD/YYYY. The five prior records remain; the verification copy is additional. Dashboard data, private map image loading and scheduler history passed (137 non-deleted jobs: 136 completed, one remaining). AI detection and address geocoding remain unavailable; Outlook remains paused.

Development deploy workflow passed its build/database gates and deployed commit 096dba1 to marine-ops-staging-00054-j8z using image sha256:f9b70fad18096988fbc7eb4926148e5c77d2732df31d166aa7f851a0aacc239d. GitHub OIDC is pinned to repository/owner numeric IDs and push events, with branch-specific identities and resource-scoped permissions. No stored service account keys were created.

Final source backup: gs://marine-ops-migration-backups/floot-20261128/final-production-database.json.gz; SHA256 a75e99a416b8bccff24120fa45757c3b76aaf86b10e3ca7876a35e090c003483. Final comparison and metadata reconciliation are recorded in IMPORT_AUDIT.md. Old importer was explicitly approved paused and verified disabled; new production importer is also paused pending its replacement scheduling. DNS cutover and main promotion remain next.
