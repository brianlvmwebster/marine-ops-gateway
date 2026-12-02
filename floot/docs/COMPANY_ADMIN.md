# Marine Ops company administration

Target: https://admin.marineopstech.com, sharing the standalone Marine Ops backend. The host opens `/platform`; every administration API independently requires an existing `platform_operators` grant. Ordinary company administrators cannot grant this role.

The console manages company status, available app entitlements, logos, and users by login email before first sign-in. Lakeview Marine is retained and its approved users/immutable Microsoft bindings are copied idempotently. MOT Demo Company is created with no users, data or enabled apps. Existing company entitlements are preserved. Apps restricted to Lakeview remain unavailable elsewhere until their data is tenant-isolated.

Login-provider choices belong to the login email across its companies; membership roles/suspension belong to each company. Saving user access revokes existing sessions. Provider and active company checks run on subsequent requests. The last active company owner is protected. Company/gateway/Service Admin/operator privileges remain separate. Images are size/pixel bounded, decoded and re-encoded as PNG, and served only to authorized company members/operators.

## Authentication configuration

Keep the existing Lakeview certificate registration and calendar integration intact. Register a separate Microsoft work-account application for accounts in any organizational directory, with `openid profile email` and optional ID-token claims `email` and `xms_edov`. Set `COMPANY_MICROSOFT_CLIENT_ID` and secret-backed `COMPANY_MICROSOFT_CLIENT_SECRET`. Personal Microsoft accounts are rejected. Initial email enrollment requires `xms_edov=true`; after enrollment, tenant/object identity is authoritative. Existing Lakeview tenant/object bindings are retained even when the optional email claim is missing. A different identity never silently replaces a saved binding.

Register a Google OAuth web application and set `GOOGLE_LOGIN_CLIENT_ID` and secret-backed `GOOGLE_LOGIN_CLIENT_SECRET`. Initial enrollment requires verified Gmail or Google Workspace email. Google accounts using unrelated third-party email without a hosted domain need an additional ownership-verification flow and are deliberately not auto-linked. See [Google identity verification](https://developers.google.com/identity/sign-in/web/backend-auth) and [Microsoft verified email claims](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference).

Register exact callbacks on each intended public origin:

- `https://admin.marineopstech.com/_api/auth/company_microsoft_callback`
- `https://admin.marineopstech.com/_api/auth/company_google_callback`
- `https://lakeviewwebster.marineopstech.net/_api/auth/company_microsoft_callback`
- `https://lakeviewwebster.marineopstech.net/_api/auth/company_google_callback`

If retaining legacy Microsoft fallback on the admin host, also register `https://admin.marineopstech.com/_api/auth/microsoft_login_callback` on the Lakeview application. Provider buttons are shown only when their client configuration exists; per-email approval is still checked after authentication, without publicly exposing the user roster.

## Release order

1. Run frontend, signed-token tests and `tests/platform-company-admin.test.mjs` against disposable PostgreSQL. No production credentials are used for tests.
2. Apply `node --import tsx scripts/migrate-company-admin.ts` with the existing privileged migration identity and explicit standalone database configuration, staging first. Migration 030 is additive/idempotent, requires 007/004, and grants the production app access to its two new tables. Do not deploy code requiring these tables before migration.
3. Preserve existing platform operators. If none exists, explicitly bootstrap the owner's existing user ID with `scripts/platform-operator.mjs`. This is never inferred from a company role.
4. Configure the OAuth registrations/secrets, set `ADMIN_ORIGIN=https://admin.marineopstech.com`, and register the domain on the existing Firebase Hosting site routed to Cloud Run. Apply the DNS records returned by Firebase and wait for HTTPS provisioning.
5. Deploy the verified image. Verify operator-only admin access, both provider callbacks, add/suspend/re-enable users, logo save/reload, disabling/re-enabling apps and cross-company denial. Complete a fresh Lakeview login as a regression check. Keep Outlook sync paused.

Removing the new application code can use the previous image; additive tables/columns should remain. Migration does not seed Demo customer data, grant operators, or enable Lakeview-only apps for Demo.

## Main sign-in and company addresses
The main sign-in site is https://www.marineopstech.net. Company records have a unique, editable subdomain; Lakeview uses lakeviewwebster and MOT Demo uses mot-demo. Reserved infrastructure names cannot be assigned. New names need Firebase Hosting/DNS/HTTPS activation. The main site presents active memberships and an operator-only administration link. A destination-bound, browser-state-bound, single-use 60-second handoff creates a separate host-only session at the selected company or admin host. It rechecks provider, membership and operator status at redemption. Requests at company hosts cannot select another company ID, and legacy Lakeview tools reject other company hosts. The approved privacy notice is public at /privacy.

Release requires migration 031 after 030, LOGIN_ORIGIN=https://www.marineopstech.net, and Microsoft/Google callbacks on www.marineopstech.net. Both sign-in credentials are in production Secret Manager; Microsoft registration c8c8504c-16dc-40c7-9393-a0585d61e8da supports organizational accounts only. The new Microsoft secret uses the recommended 180-day lifetime and needs rotation before expiry. Default User.Read remains in its registration; the runtime requests only openid profile email. External organizations may require their administrator's consent under their Microsoft policies.

## December 2, 2026 launch

Initial launch revision `marine-ops-production-00016-vud` served 100% of traffic from verified source `1fd9b30900d4a9c59934e65ec2b6e0256e254ecd`. Previous live revision `marine-ops-production-00013-5vg` is retained for rollback. Both main branches remain unchanged.

- Cloud Build `b5bbd640-4afd-49b1-9946-7ce7ec4093a4`: 87 tests passed, zero failed or skipped, including real PostgreSQL provider-policy, revocation, logo, membership isolation and single-use handoff tests. Production build `dfe051ad-8ab2-45bc-ae34-77cd227a1459` passed. Both development repositories' GitHub source builds passed.
- Migrations 030 and 031 applied in staging and production. Production contains Lakeview Marine with seven copied login entries and MOT Demo Company with zero users. The owner's existing account was explicitly approved, granted and verified as a platform operator; other company roles do not imply platform privileges.
- Live Microsoft sign-in at www, company selection, host-only session handoff into admin and Lakeview, company-settings save, and Lakeview gateway tools verified in the browser. Fresh anonymous requests were rejected at all three live hosts. Both provider readiness flags and exact www callbacks verified. Google audience is in production; no Google-enabled production user was invented for testing.
- Approved privacy notice published at `https://www.marineopstech.net/privacy` and linked in both providers' branding. Google credential download was removed after Secret Manager storage was verified.
- DNS aliases for www, admin and mot-demo point to the existing Firebase site. Demo remains empty for owner-managed onboarding; no demo sign-in was performed. Current tools retain their existing Lakeview rollout restrictions. Defining a new company subdomain does not automatically provision DNS or a hosting certificate.
- Outlook synchronization remains paused. Credentials remain secret-backed. Microsoft's new client credential uses the recommended 180-day lifetime and must be rotated before expiry.

### Final launch verification

The initial admin launch completed with revision `marine-ops-production-00018-bob`, which served 100% of traffic from source `c0d431644d2dc341177501053ec6536b153fa605`, built successfully by Cloud Build `1b4c3f90-0f60-483c-b374-952f290ee6f8`. This includes the central company chooser's Sign out control. Source build #172 and backup build #105 passed. The prior launch revision remains available for rollback.

All initial public hosts, including `mot-demo.marineopstech.net`, passed normal HTTPS validation. Final preview checks passed for database readiness, provider callbacks/scopes, host-only cookies, anonymous access denial, destination handoff and unknown-host rejection. Live central sign-out returned to the Microsoft/Google login page; a fresh approved Microsoft sign-in returned to the chooser and successfully opened the operator administration console. Demo still has no users, and existing Lakeview-only app restrictions remain enforced.


## Company-isolated app rollout

Migration 032 makes Customers, Parts Inventory, Service Desk, Dock Builder, Dock Crew Scheduler, Mapping and Layout Utility available to the two initial companies. MOT Demo entitlements start disabled and remain operator-controlled; no Lakeview customers, jobs, parts, quotes, maps, layouts, users or integration credentials are copied.

The production router resolves the company from its registered host and supplies an asynchronous request context. Business database clients use separate pools with immutable company startup settings; pooled connections never switch tenant settings between requests. PostgreSQL row-level policies enforce reads and writes even for legacy unqualified Service Desk queries. Composite foreign keys reject cross-company job links. Existing Lakeview rows are assigned to Lakeview; preferences, gateway configuration, private upload metadata and import state are isolated too. Authentication, approved email/provider policy, company membership and operator administration remain global control-plane records. The main sign-in and operator hosts have no business-data context.

The scheduler uses separate schemas and notification channels for Lakeview and Demo, with row policies additionally binding each schema to its company. Demo starts with an empty local crew schedule and cannot use Lakeview Outlook credentials. Other newly created companies need a scheduler schema provisioned before enabling that app. The hosted Layout Utility has no server-side saved-layout database: its browser-local library is separated by company origin and user. Existing Lakeview gateway approval and Service Admin roles retain their separate requirements. Demo company owners/admins manage only their own app workspace.

Run `scripts/migrate-company-apps.ts` on staging before production, using the existing privileged migration identity. The production runtime must remain a non-superuser without BYPASSRLS. The migration preserves aggregate business record counts. The prior Lakeview-only revision can still read its records through the migration's unset-context compatibility default; the new runtime always sends an explicit tenant or a non-company sentinel. Do not remove row policies or copy Lakeview data to demonstrate the new apps.

Verification: Cloud Build `1f6a9987-5072-477c-9862-17dffa65997f` passed all 89 database/backend tests with zero failures or skips, including the new two-company adversarial test with a non-superuser runtime role. The release image is built from that same source only after the checks pass. Production preflight confirmed the existing runtime role has neither superuser nor BYPASSRLS privileges.
