/**
 * Postgres schema "app", which Supabase's REST API does not expose. Every
 * application table is declared on it.
 */
import { pgSchema } from 'drizzle-orm/pg-core';

export const appSchema = pgSchema('app');
