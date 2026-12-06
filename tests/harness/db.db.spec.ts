import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getTestDb, truncateAppTables, useCleanDatabase } from './db';

useCleanDatabase();

describe('test database', () => {
	it('has the app schema from the migrations', async () => {
		const { sql } = getTestDb();
		const rows = await sql`select 1 from information_schema.schemata where schema_name = 'app'`;
		expect(rows).toHaveLength(1);
	});

	it('denies the Supabase API roles any access to schema app', async ({ skip }) => {
		const { sql } = getTestDb();
		const roles = await sql<{ rolname: string }[]>`
			select rolname from pg_roles where rolname in ('anon', 'authenticated') order by rolname
		`;
		// Plain Postgres (CI) has no such roles: skip, since there is nothing to lock out.
		skip(roles.length === 0, 'plain Postgres: no Supabase API roles');
		// On Supabase both roles exist, and both must be locked out.
		expect(roles.map(({ rolname }) => rolname)).toEqual(['anon', 'authenticated']);
		for (const { rolname } of roles) {
			const [row] = await sql<{ allowed: boolean }[]>`
				select has_schema_privilege(${rolname}, 'app', 'USAGE') as allowed
			`;
			expect(row.allowed, `${rolname} must not use schema app`).toBe(false);
		}
	});
});

describe('truncateAppTables', () => {
	beforeAll(async () => {
		await getTestDb().sql`create table if not exists app.zz_truncate_probe (id int primary key)`;
	});

	afterAll(async () => {
		await getTestDb().sql`drop table if exists app.zz_truncate_probe`;
	});

	it('empties every table in schema app', async () => {
		const { sql } = getTestDb();
		await sql`insert into app.zz_truncate_probe (id) values (1), (2)`;
		await truncateAppTables();
		const [row] = await sql<{ count: number }[]>`
			select count(*)::int as count from app.zz_truncate_probe
		`;
		expect(row.count).toBe(0);
	});
});
