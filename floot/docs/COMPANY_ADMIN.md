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
