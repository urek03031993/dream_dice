# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Dream Dice Front is a regulated raffle platform for Uruguay, built as a portfolio piece with SvelteKit 2, Svelte 5, Tailwind CSS 4 and a decorative 3D hero (Threlte + Three.js). It has a landing, a player area (`/cuenta`), a staff and operator panel (`/panel`), a JSON API (`/api/v1`) and a TypeScript backend that rebuilds the Django backend from the sibling repo `../Dream Dice` (design: `docs/superpowers/specs/2026-11-10-backend-typescript-design.md`). WhatsApp is only a support channel; "Comprar número" leads into the purchase flow. Without a published raffle (or a database) the landing falls back to sample content and the WhatsApp button.

Language: code, comments and docs are in English. Everything a visitor reads (UI copy, `<title>`, meta, WhatsApp messages) is in Rioplatense Spanish with voseo (`og:locale` `es_UY`).

## Commands

Package manager is **pnpm** (`.npmrc` sets `engine-strict=true`).

```bash
pnpm install
pnpm dev                 # http://localhost:5173
pnpm build && pnpm preview
pnpm check               # svelte-kit sync + svelte-check (types)
pnpm lint                # prettier --check + eslint
pnpm format              # prettier --write
pnpm test                # vitest, single run
pnpm test:unit           # vitest, watch mode
pnpm test:unit src/lib/three/rain.spec.ts   # one file
pnpm test:fast           # tests that need no database (server + client projects)
pnpm test:db             # database tests only (needs TEST_DATABASE_URL)
pnpm db:generate         # new migration from schema changes (add --custom --name=x for hand-written SQL)
pnpm db:migrate          # apply migrations to the dev database
pnpm db:migrate:test     # apply migrations to the test database (the db test project does this itself)
pnpm ops:verify-audit-chain | ops:verify-ledger | ops:purge-personal-data
pnpm ops:create-staff <email> [--role admin] [--org <id> --member-role owner]
pnpm ops:seed-demo       # demo data through the real services (needs SUPABASE_SERVICE_ROLE_KEY)
pnpm ops:schedule-cron   # pg_cron jobs calling /api/cron/* with CRON_SECRET
pnpm ops:generate-key    # new FIELD_ENCRYPTION_KEYS entry
```

Run `pnpm check`, `pnpm lint` and `pnpm test` before calling work done.

## Architecture

### Page

`src/routes/+page.svelte` is the landing. `+page.server.ts` loads the featured raffle (live prizes, price, draw date and taken numbers) and the page puts it in context with `setRaffle`; components read it with `useRaffle()` (`src/lib/content/live.ts`), which falls back to `raffle.ts` when there is no live raffle. The page stacks the sections in order: `SiteHeader`, `Hero`, `Prizes`, `HowItWorks`, `NumberPicker`, `RaffleFacts`, `Faq`, `ClosingCta`, `SiteFooter` (all in `src/lib/components/`). `+layout.svelte` imports the fonts, preloads the Latin font subsets used above the fold, and loads `layout.css`.

### Content

`src/lib/content/raffle.ts` holds the marketing copy (steps, FAQ, legal line, support WhatsApp) and the **sample** values shown when no raffle is published. Live values come from the database. Components read through `useRaffle()`; never hardcode copy that belongs there. A prize `imageUrl` (panel) or `image` (sample) replaces its placeholder box.

### Conversion

- `BuyButton.svelte` is the one CTA ("Comprar número"): `/comprar/[slug]` when a raffle is on sale (landing context, or `openRaffleSlug` from the root layout), WhatsApp otherwise.
- `NumberPicker.svelte` validates against the live digits, capacity and taken numbers, then goes to `/comprar/[slug]?numeros=`.
- `src/lib/utils/format.ts` formats money (`$U`), Montevideo dates and status labels; `whatsapp.ts` and `countdown.ts` are unchanged.

### Player area and panel

- Pages use `AppShell`, `Field` and `FormMessage` from `src/lib/components/app/`, and the `.input`, `.card`, `.data-table`, `.badge` classes in `layout.css`.
- Form actions call domain services directly through `action()` (`src/lib/server/http/api.ts`), which turns domain errors into `fail(status, { message, details })`. They use `use:enhance` and work without JavaScript.
- `/panel` requires staff or an organisation role, and an `aal2` session (TOTP enrolled at `/panel/seguridad`) unless `MFA_ENFORCED=0`. The menu is built per role.

### Styling and brand

- `docs/brand-guidelines.md` ("Noir & Oro") is the source of truth for colours, type, shape and voice.
- Its tokens are copied **by hand** into the `@theme` block of `src/routes/layout.css`. That block clears Tailwind's default palette (`--color-*: initial`), so only brand colours exist (`ink`, `surface`, `line`, `line-strong`, `fg`, `fg-muted`, `accent`, `accent-hover`, `accent-text`, `on-accent`, `gold-deep`). A new colour goes into the brand guidelines first, then into `@theme`.
- One radius for everything: `--radius-sm` (2px). Fonts: Cormorant Garamond (display) and Hanken Grotesk (UI/body), self-hosted via `@fontsource-variable`.
- Shared classes in `layout.css`: `.btn-primary`, `.btn-secondary`, `.link`, `.eyebrow`, `.gold-italic`, `.gold-foil`, `.shell`, `.marble`, `.font-display`. Layer order uses the `--z-scene / --z-scrim / --z-content / --z-header` variables.

### 3D hero

`Hero.svelte` stacks: marble background, blurred decor (cars and watches), money rain, a dark scrim, then the HTML content. The 3D part is purely decorative (`aria-hidden`, `pointer-events: none`); every piece of information must also exist as HTML.

`components/hero/LuxuryHeroBackground.svelte` orchestrates it:

- SSR renders only the marble and `StaticFallback.svelte` (CSS only). On mount it checks WebGL (`three/webgl.ts`), picks a quality profile (`three/quality.ts`) and dynamically imports `HeroScene.svelte`, so three.js never runs on the server and stays out of the initial bundle.
- Rendering pauses when the tab is hidden or the hero is off screen. `prefers-reduced-motion` renders a single still frame. Any failure (no WebGL, import error, context lost) falls back to the static composition.
- `scene/SceneRoot.svelte` renders manually (`autoRender` off). It samples FPS for ~3 s after start and calls `ondegrade` below ~40 fps, which halves particles and drops the decor.
- Dev-only QA switch: `?hero=full` forces the full desktop scene, `?hero=low` the degraded one. Low-memory machines auto-degrade (no decor), so use `?hero=full` to see the cars and watches.

`src/lib/three/`:

| File              | Role                                                                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scene-config.ts` | Art direction in one place: camera, rain, decor layout and `SCENE_COLORS` (canvas-only colours from the brand guidelines).                                |
| `quality.ts`      | Pure function from device signals to a `QualityProfile` (particle counts, DPR cap, decor on/off). Unit tested.                                            |
| `rain.ts`         | Typed-array simulation: constant fall, spin and sway; particles leaving the bottom are recycled at the top. No allocations per frame. Unit tested.        |
| `money-rain.ts`   | Two `InstancedMesh` (coins, bills) driven by `rain.ts`: one draw call per kind.                                                                           |
| `decor-pass.ts`   | Renders the decor into a small render target and blurs it, as a cheap depth-of-field substitute.                                                          |
| `models.ts`       | Model registry. `MODEL_SOURCES` is the only place to swap a placeholder for a real GLB in `static/models/` (normalised to the same size and orientation). |
| `placeholders.ts` | Primitive-geometry stand-ins for coin, bill, car and watch.                                                                                               |
| `textures.ts`     | Procedural canvas textures (gold coins with bump relief, two-sided USD 100 bills). Nothing is downloaded.                                                 |

When changing the hero, follow `.claude/skills/luxury-money-hero/SKILL.md` (particle budgets, DPR caps, no per-object meshes, no physics, dispose everything on unmount, accessibility rules). That skill allows GSAP for HTML animation, but GSAP is not installed; add it only if needed.

### Backend foundation

- Server code lives in `src/lib/server/` (SvelteKit never ships it to the browser). Domain services will live in `src/lib/server/domain/<area>/service.ts`.
- **Configuration:** `parseConfig()` in `src/lib/server/config.ts` validates env vars with Zod. SvelteKit code gets it through `getDb()` (`$env/dynamic/private`); scripts and tests pass `process.env`. Variables are documented in `.env.example`.
- **Database:** Supabase Postgres through Drizzle + postgres.js with `prepare: false`.
  - Runtime uses the transaction pooler (`DATABASE_URL`, port 6543); migrations use the session pooler (`DIRECT_URL`, port 5432).
  - All tables go in schema `app` (`appSchema` in `src/lib/server/db/schema/index.ts`), which the Supabase REST roles cannot reach. Every new table must also `ENABLE ROW LEVEL SECURITY` in its migration.
  - Columns are snake_case via Drizzle `casing`.
  - TLS: `sslOptions()` (`src/lib/server/db/ssl.ts`) requires it for every remote host and turns it off for loopback (local Postgres, CI container). An `sslmode` in the URL wins.
- **Migrations** live in `drizzle/` and are applied by `scripts/db-migrate.ts`. Hand-written SQL (triggers, grants) goes in `--custom` migrations.
- **Errors:** services throw `ValidationError` (400), `PermissionDenied` (403, with a stable `code`), `NotFound` (404) or `Conflict` (409) from `src/lib/server/common/errors.ts`. Routes map them with `toErrorResponse()`, which hides unexpected errors behind a generic 500.
- **Transactions:** services take an `Executor` (`Db | Tx`) and wrap their work in `inTransaction()` (a savepoint when already inside one). They lock the aggregate with `lockForUpdate(tx, table, id)` before validating state.
- **Services** live in `src/lib/server/domain/<area>/service.ts` and take one object argument with the `actor`. They check roles themselves (`domain/access.ts`: `requireOrgRole`, `requireStaff`), so the API and the panel enforce the same rules. Every state change calls `recordEvent()` (audit chain). Never insert ledger rows directly: use `postTransaction()`.
- **Payments:** every outcome (webhook, manual reconciliation, statement import) goes through `applyPaymentEvent()` (`domain/payments/apply.ts`). Providers live in `providers.ts` (simulated HMAC gateway, Mercado Pago); offline declarations, reconciliation and CSV import in `offline.ts`.
- **Database invariants** (triggers in `drizzle/0003_*` and `0005_*`): immutable audit events (only IP/user-agent redaction allowed), ledger entries, webhook events, result evidence, manifests and self-exclusions; forward-only audit chain head; deferred ledger balance check; draw rules frozen after publication; partial unique index so a number cannot be sold twice. FKs to `auth.users` are added only when that schema exists (Supabase, not CI).
- **Config and runtime:** `parseConfig` holds every business threshold (same names and defaults as Django). `hooks.server.ts` calls `setConfig`; services read `getConfig()` / `getKeyring()` from `src/lib/server/runtime.ts`.
- **Files** go to private Supabase Storage buckets (`src/lib/server/supabase/storage.ts`) with overwrite disabled; without a service-role key they go to `var/storage/`.
- **Auth:** `hooks.server.ts` verifies the user with `getUser()` and sets `locals.user` and `locals.aal`. `/api/v1` also accepts `Authorization: Bearer <access token>`.

## Conventions

- Svelte 5 runes are forced for project files (`vite.config.ts`); use `$props`, `$state`, `$derived`, `{@render}`.
- Keep pure logic in `.ts` modules under `src/lib/` so it can be unit tested without a browser; components stay thin.
- Formatting (Prettier): tabs, single quotes, no trailing commas, width 100, Tailwind classes auto-sorted against `layout.css`.
- Accessibility is a hard requirement: WCAG contrast (ratios are documented next to each token), visible focus, `sr-only` text for icon-only meaning, reduced-motion support.
- No auto-downloaded assets: models and textures are placeholders or procedural until real files are provided.
- The adapter is `@sveltejs/adapter-vercel` 6 (Node 22 runtime, region `gru1`); v7 needs SvelteKit 3. CSP is set in `vite.config.ts` (`csp`), the other security headers in `vercel.json`.

## Tests

Vitest runs three projects (see `vite.config.ts`):

- **server** (Node): `src/**/*.{test,spec}.ts` and `tests/**/*.spec.ts`, excluding `*.db.spec.ts`. No database.
- **client** (real Chromium through Playwright): `src/**/*.svelte.{test,spec}.ts`, for component tests with `vitest-browser-svelte`. None exist yet; the first one needs `pnpm exec playwright install chromium`.
- **db** (Node, real Postgres): `*.db.spec.ts`. The Supabase project in `TEST_DATABASE_URL` locally, a Postgres container in CI. A global setup applies migrations; files run one at a time; call `useCleanDatabase()` from `tests/harness/db.ts` so each test starts with every `app` table truncated.
  - The harness refuses to run if a `TEST_*` URL points at the dev database. It matches Supabase projects by ref, so the direct connection and both poolers of one project count as the same database.
  - Supabase-only checks (the API roles) call `skip()` on a plain Postgres: a test that ends with no assertions fails under `requireAssertions`.

`expect.requireAssertions` is on, so every test must assert something.

## Agent skills

`.agents/skills/` holds third-party design skills (from `Leonxlnx/taste-skill`, pinned in `skills-lock.json`) and they are symlinked into `.claude/skills/`. `luxury-money-hero` is the only project-owned skill. These skills are excluded from Prettier and are not project code. They disagree on some points (hero centring, eyebrow frequency); `docs/brand-guidelines.md` and the existing design win over any skill.
