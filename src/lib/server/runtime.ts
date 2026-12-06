/**
 * Process-wide configuration and keyring.
 *
 * SvelteKit calls `setConfig(parseConfig(env))` from `hooks.server.ts` (its
 * `$env/dynamic/private` is not in `process.env` during `vite dev`). Scripts and
 * tests fall back to `process.env`, or call `setConfig` with fixed settings.
 */
import { createKeyring, type Keyring } from './common/crypto';
import { parseConfig, type Config } from './config';

let config: Config | undefined;
let keyring: Keyring | undefined;

export function setConfig(next: Config): void {
	config = next;
	keyring = undefined;
}

export function getConfig(): Config {
	config ??= parseConfig(process.env);
	return config;
}

export function getKeyring(): Keyring {
	keyring ??= createKeyring(getConfig().fieldEncryptionKeys);
	return keyring;
}

/** Test helper: overrides a few settings on top of the current config. */
export function overrideConfig(patch: Partial<Config>): () => void {
	const previous = getConfig();
	setConfig({ ...previous, ...patch });
	return () => setConfig(previous);
}
