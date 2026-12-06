/**
 * Drizzle schema root. Every application table is declared on `appSchema`
 * (Postgres schema "app"), which Supabase's REST API does not expose.
 * One file per domain, re-exported here.
 */
export { appSchema } from './app';
export * from './audit';
export * from './ledger';
export * from './organizations';
export * from './compliance';
export * from './accounts';
export * from './raffles';
export * from './ticketing';
export * from './payments';
export * from './results';
export * from './fulfilment';
export * from './ops';
