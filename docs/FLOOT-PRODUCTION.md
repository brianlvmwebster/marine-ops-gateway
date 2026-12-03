# Retired Floot mirror workflow

Retired December 3, 2026. The standalone platform is maintained in `C:/Projects/marine-ops-core`, repository [brianlvmwebster/service-dashboard](https://github.com/brianlvmwebster/service-dashboard). Its [WORKFLOW.md](https://github.com/brianlvmwebster/service-dashboard/blob/development/docs/WORKFLOW.md) defines current releases.

The floot/ tree is a frozen source snapshot. SOURCE.json retains its original source commit and file hashes; the retirement does not rewrite that manifest or any snapshot files. Historical instructions within the snapshot are superseded for active development.

scripts/sync-floot.mjs intentionally exits with an explanatory error and performs no writes. The historical source build is manual-only. No mirror commit, mirror CI result or Floot publication is required for normal platform work.

The legacy Next.js implementation and preproduction/main branches remain unchanged for historical investigation. Do not deploy them routinely, delete retained applications/data, or assume they can safely roll back the current schema. This retirement changes the development process only.
