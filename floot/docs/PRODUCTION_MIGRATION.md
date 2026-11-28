# Production migration status — November 28, 2026

The production runtime is prepared and build-tested, but is not deployed or approved as ready for cutover. Floot and Vercel remain live; main has not been promoted. Development is the working branch. Outlook must remain paused.

## Verified preparation

- Entra single-tenant application registered with explicit owner approval: client `4b08a629-065a-4e50-a273-809fe9cdf79f`; canonical callback `https://lakeviewwebster.marineopstech.net/_api/auth/microsoft_login_callback`. Certificate expires November 28, 2027; private key held in Google Secret Manager.
- Login implements PKCE, encrypted state cookie, atomic single-use state, nonce, signature/issuer/audience/expiry checks, and restored tenant/object identity plus enabled membership. Thirteen login tests and production startup/access tests passed. Live Microsoft sign-in is still unverified.
- Production runtime refuses staging database configuration and requires paused Outlook. No synthetic login is enabled.
- Unified DockBuilder library uses the customer quote table, preserving contact links and optimistic concurrency across both interfaces. Real PostgreSQL tests passed create/list/open, cross-panel updates, stale saves/deletes, and entitlement denial.
- Cloud Build `4f2cd590-9da0-40ca-83cb-12c0045e62cd` succeeded. Image digest `sha256:f9e2e2b99bc9fb1c8ce411395b746db6238b0bdd2347a9cb2f62630c4aa40232`. Frontend build and runtime/login tests ran inside the image build.
- Production runtime identity and scoped repository/secret/storage/SQL grants approved and applied. Production database secret has no connection value yet; no production service is deployed.
- Floot database restored into isolated verification database with all 25 counts/fingerprints matching. All 215 uploaded files copied to private production storage and downloaded for hash verification.

## Release blockers

1. Explicit authorization for additional operational datasets is pending following automatic review of scheduler backup upload. Do not retry that upload without authorization.
2. Merge production and operational data without synthetic identities, sessions or test organization access. Resolve 625 internal job-number collisions and one conflicting map version; preserve private crosswalks and both map versions. Four customer quotes and the existing Vercel quote must reach the same library.
3. Complete private Cloud Storage image access/uploads and map image migration; reconcile gateway administration, imports and other required routes against the production allowlist. AI and Outlook integrations remain disconnected.
4. Create separate production database and restricted runtime credentials, restore verified data, and test actual runtime access. Do not promote the staging database or synthetic accounts.
5. Verify Microsoft sign-in, revocation, library save/reopen from a separate session, and representative jobs/maps/scheduler flows before switching DNS. The registered callback still points at the existing host.
6. Connect and verify branch deployment, then promote tested source to main. Prepared build configuration alone is not continuous deployment.
7. Freeze source writes/imports briefly, reconcile final changes, provision TLS/domain routing, switch GoDaddy DNS, and smoke-test the canonical URL. Preserve rollback hosts/backups. New production writes require reconciliation before rollback.

Detailed backups and records remain outside Git. See IMPORT_AUDIT.md for count-only comparisons and the DockBuilder repository GOOGLE_CLOUD_MIGRATION.md for backup checksums and scoped grants.
