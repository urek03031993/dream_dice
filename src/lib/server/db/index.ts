/**
 * Lazy database singleton for SvelteKit server code (routes, hooks, form actions).
 * Scripts and tests must use `createDb` from `./client` instead: this file
 * depends on SvelteKit's `$env` module.
 */
import { env } from '$env/dynamic/private';
import { parseConfig } from '../config';
import { createDb, type Db } from './client';

let instance: Db | undefined;

export function getDb(): Db {
	instance ??= createDb(parseConfig(env).databaseUrl).db;
	return instance;
}
