<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Retired gateway mirror workflow — December 3, 2026

This repository retains the legacy Next.js gateway and a frozen floot/ snapshot. Active platform development belongs in C:/Projects/marine-ops-core, GitHub brianlvmwebster/service-dashboard. Follow that repository's docs/WORKFLOW.md.

Do not run source synchronization, require a mirror commit/build, publish Floot, or routinely redeploy this legacy gateway. scripts/sync-floot.mjs is a retired-command guard. The mirror build is manual-only for explicitly requested historical checks.

Preserve floot/ and SOURCE.json unchanged as a historical snapshot, including its historical AGENTS.md and workflow notes; those are not active instructions for platform work. The snapshot is not a current source checkout or a guaranteed rollback deployment. Keep main/preproduction stable. Preserve credentials, data and integration settings. Do not overwrite unrelated local edits.
