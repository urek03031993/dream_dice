import { defineConfig } from 'drizzle-kit';

// Used by `pnpm db:generate` only. Migrations are applied by scripts/db-migrate.ts.
export default defineConfig({
	dialect: 'postgresql',
	schema: './src/lib/server/db/schema/index.ts',
	out: './drizzle',
	schemaFilter: ['app'],
	casing: 'snake_case',
	strict: true,
	verbose: true
});
