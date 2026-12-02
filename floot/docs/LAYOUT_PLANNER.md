# Layout Planner Google migration

The planner lives in Google project layout-planner-516421 (286473732756), as a private Cloud Run service in us-east1. The portal serves /layout-planner through production/layout-planner-proxy.mjs. Each request checks the existing company Microsoft session, enabled membership and layouts tool permission before obtaining a short-lived Google identity token. Only the production portal service identity is granted Cloud Run Invoker on the planner. Browser cookies are never forwarded to the planner; the gateway supplies the verified numeric user identity. No separate password or shared session secret is used.

LAYOUT_PLANNER_URL is the private service origin. Microsoft login returns only to the exact planner route. Requests to the planner outside the gateway are rejected by Cloud Run IAM. Local browser drafts and the saved-layout library are namespaced per Microsoft user. Previous Vercel browser layouts require Export layout at the old origin and Import at the new origin; keep the old app available until those transfers are complete.

The production gateway release is built on the previously running image digest, applying only the proxy registration and login return allowlist, so unrelated development changes are not promoted. Rollback is the prior Cloud Run revision and previous planner URL configuration. Gateway history and development mirror contain the source update.

Gateway cards for the separately hosted planner must use React Router reloadDocument so navigation reaches the server proxy. Production's Layout Utility card opens /layout-planner/; staging retains its shared-layout editor. The production frontend fix is built from stable ff57d77 with only the planner navigation change, layered onto the existing proxy-enabled image.
