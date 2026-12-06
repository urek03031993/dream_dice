# Dream Dice · Front

A regulated raffle platform for Uruguay, built as a portfolio piece: a landing with a decorative 3D
hero, a player area, a staff and operator panel, and a TypeScript backend that rebuilds the Django
system of the sibling repository `Dream Dice` (accounts with KYC, responsible gaming, ticket sales,
online and offline payments with reconciliation, official results, awards, prize delivery, a
hash-chained audit trail and a double-entry ledger).

Built with SvelteKit 2, Svelte 5, Tailwind CSS 4, Threlte / Three.js, Drizzle ORM and Supabase
(Postgres, Auth with TOTP MFA, Storage). Deployed on Vercel.

> **Status:** portfolio demo. No real money moves: payments use a built-in simulated gateway, a
> Mercado Pago sandbox, or offline payments reconciled by staff. The landing falls back to sample
> content when no raffle is published or no database is configured.

## Requirements

- Node.js 22.12 or newer (developed on Node 24)
- [pnpm](https://pnpm.io/) 10

## Getting started

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173`.

## Backend setup

The backend uses Supabase projects: development, a test project that the tests wipe on every run,
and production.

1. Create the projects on supabase.com (São Paulo is the closest region to Uruguay). In the
   production project enable the `pg_cron` and `pg_net` extensions.
2. Copy `.env.example` to `.env` and fill in the connection strings (transaction pooler, port 6543;
   session pooler, port 5432), the API keys and `FIELD_ENCRYPTION_KEYS` (`pnpm ops:generate-key`).
3. Apply the migrations, seed the demo and start the app:

```bash
pnpm db:migrate
pnpm ops:seed-demo      # needs SUPABASE_SERVICE_ROLE_KEY; prints the demo accounts
pnpm dev
```

| Where                    | What                                                                   |
| ------------------------ | ---------------------------------------------------------------------- |
| `/`                      | Landing with live prizes, price, draw date and number availability     |
| `/registro`, `/ingresar` | Player sign-up (18+, consent) and sign-in                              |
| `/comprar/[slug]`        | Choose numbers and pay (simulated card, Mercado Pago, cash/transfer)   |
| `/cuenta/...`            | KYC, orders, offline payment receipts, tickets, prizes, limits, data   |
| `/verificar/[code]`      | Public ticket verification                                             |
| `/panel/...`             | Staff and operators (TOTP required): raffles, payments, players, audit |
| `/api/v1/...`            | JSON API with the same endpoints as the Django backend, plus webhooks  |

## Scripts

| Command                         | What it does                                                     |
| ------------------------------- | ---------------------------------------------------------------- |
| `pnpm dev`                      | Development server                                               |
| `pnpm build`                    | Production build (Vercel adapter)                                |
| `pnpm check`                    | Type check (svelte-check)                                        |
| `pnpm lint`                     | Prettier check + ESLint                                          |
| `pnpm test`                     | Run every test once (Vitest)                                     |
| `pnpm test:fast`                | Tests that need no database                                      |
| `pnpm test:db`                  | Database tests only                                              |
| `pnpm db:generate`              | Generate a migration from schema changes                         |
| `pnpm db:migrate`               | Apply migrations to the dev database                             |
| `pnpm ops:verify-audit-chain`   | Recompute every audit hash and link                              |
| `pnpm ops:verify-ledger`        | Check that every ledger transaction balances                     |
| `pnpm ops:purge-personal-data`  | Retention policy (also runs daily through pg_cron)               |
| `pnpm ops:create-staff <email>` | Create a staff user (`--role admin`, `--org <id> --member-role`) |
| `pnpm ops:seed-demo`            | Demo organisations, users, raffle and orders                     |
| `pnpm ops:schedule-cron`        | Register the pg_cron jobs that call the deployed app             |
| `pnpm ops:generate-key`         | New `FIELD_ENCRYPTION_KEYS` entry                                |

## Editing the content

Everything visitors read about the raffle lives in [`src/lib/content/raffle.ts`](src/lib/content/raffle.ts):

- raffle name, ticket price, number range and total tickets;
- draw date and time (`drawAt` uses ISO format with a timezone offset, which the countdown relies on);
- draw method, payment methods, support hours and broadcast channel;
- WhatsApp number in international format;
- prizes, the "how it works" steps and the FAQ.

Replace the sample values before publishing. To show a prize photo, add an `image` entry to that
prize; until then the layout keeps an empty box of the same size.

## Brand

Colours, typography, shape rules, logo, voice and imagery are defined in
[`docs/brand-guidelines.md`](docs/brand-guidelines.md) ("Noir & Oro"). The colour tokens are copied
into the `@theme` block of `src/routes/layout.css`, where Tailwind's default palette is disabled so
only brand colours can be used.

## 3D hero

- Loaded only in the browser, after checking WebGL support, so the first paint is a static CSS
  composition that also serves as the fallback.
- Adjusts to the device: fewer particles and no background cars/watches on phones and slow machines,
  and it degrades itself if the frame rate drops.
- Pauses when the tab is hidden or the hero scrolls out of view, and shows a still frame when the
  visitor prefers reduced motion.
- Uses primitive placeholder models and textures drawn in code. To use real models, put `.glb` files
  in `static/models/` and register them in `MODEL_SOURCES` in
  [`src/lib/three/models.ts`](src/lib/three/models.ts).

In development, add `?hero=full` or `?hero=low` to the URL to force the full or the reduced scene.

## Project structure

```
src/
  routes/            landing, /comprar, /cuenta, /panel, /verificar, legal pages, /api/v1, /api/cron
  hooks.server.ts    config, database, Supabase session (getUser) and MFA level per request
  lib/
    content/         raffle.ts (marketing copy) and live.ts (merges the published raffle)
    components/      landing sections; app/ holds the shell and form components
    server/
      db/            Drizzle schema (schema "app"), client, transactions, TLS
      domain/        one service per area: accounts, organizations, raffles, ticketing,
                     payments (online, offline, reconciliation), official-results,
                     fulfilment, compliance, audit, ledger
      http/          API helpers, Zod schemas, rate limiting, session helpers
      supabase/      Auth clients and private Storage
    three/           3D hero
drizzle/             migrations (generated + hand-written triggers and cron)
scripts/ops/         operations scripts
docs/                brand guidelines, design spec and stage plans
```

## Deployment

1. Create the Vercel project from this repository (region `gru1`, set by the adapter) and set every
   variable from `.env.example` with production values (`APP_ENV=production`).
2. Run `pnpm db:migrate` against the production database, then `pnpm ops:create-staff` for the first
   admin and `pnpm ops:schedule-cron` with `PUBLIC_BASE_URL` set to the deployed URL.
3. In Mercado Pago (sandbox) point the webhook to `/api/v1/webhooks/payments/mercado_pago`.

## Related project

The original Django backend lives in the sibling repository `Dream Dice`. This project rebuilds its
rules in TypeScript (see `docs/superpowers/specs/2026-11-10-backend-typescript-design.md`).
