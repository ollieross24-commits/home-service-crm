<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Keep "What's new" up to date

Squall has a **What's new** page (account menu → What's new, route `/whats-new`) fed by `src/lib/whats-new.ts`. Every time you make a change a user can see or use (a new feature, a visible fix, something removed), add an entry at the **top** of `WHATS_NEW` in that file in the same commit. Write it for the business owner in plain words, with a new unique `id`, today's date, a one-line summary and short items. Skip purely internal changes (refactors, tests, tooling).

## Front end work follows DESIGN.md

Read `DESIGN.md` before changing anything people see. The owner asked for the impeccable, frontend-design and unslop skills on all front end work; use them when they are available. Reuse the tokens and components it names instead of adding one-off values.
