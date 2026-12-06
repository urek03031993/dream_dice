/**
 * Private file storage. Production uses Supabase Storage buckets with overwrite
 * disabled; without a service-role key (local development, CI) files go to
 * `var/storage/` on disk with the same write-once rule.
 */
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { Conflict, NotFound } from '../common/errors';
import { sha256Hex } from '../common/hashing';
import { getConfig } from '../runtime';
import { getAdminClient } from './clients';

export const BUCKETS = [
	'manifests',
	'kyc-documents',
	'compliance-documents',
	'result-evidence',
	'payment-receipts'
] as const;
export type Bucket = (typeof BUCKETS)[number];

export interface StoredFile {
	storageKey: string;
	sha256: string;
	sizeBytes: number;
	contentType: string;
}

export interface FileStore {
	/** Writes once: fails with Conflict if the path already exists. */
	put(bucket: Bucket, path: string, bytes: Uint8Array, contentType: string): Promise<StoredFile>;
	get(storageKey: string): Promise<Uint8Array>;
	/** A short-lived URL to show a private file to authorised staff. */
	signedUrl(storageKey: string, expiresInSeconds?: number): Promise<string | null>;
}

function splitKey(storageKey: string): { bucket: Bucket; path: string } {
	const slash = storageKey.indexOf('/');
	const bucket = storageKey.slice(0, slash) as Bucket;
	if (slash < 1 || !BUCKETS.includes(bucket)) throw new NotFound('Unknown storage key.');
	return { bucket, path: storageKey.slice(slash + 1) };
}

function safePath(path: string): string {
	const clean = normalize(path).replace(/^(\.\.(\/|\\|$))+/, '');
	if (clean.startsWith('/') || clean.includes('..')) throw new Conflict('Invalid storage path.');
	return clean;
}

class SupabaseFileStore implements FileStore {
	private ensured = new Set<string>();

	private async ensureBucket(bucket: Bucket) {
		if (this.ensured.has(bucket)) return;
		const storage = getAdminClient().storage;
		const { data } = await storage.getBucket(bucket);
		if (!data) await storage.createBucket(bucket, { public: false });
		this.ensured.add(bucket);
	}

	async put(bucket: Bucket, path: string, bytes: Uint8Array, contentType: string) {
		await this.ensureBucket(bucket);
		const clean = safePath(path);
		const { error } = await getAdminClient()
			.storage.from(bucket)
			.upload(clean, bytes, { contentType, upsert: false });
		if (error) {
			if (/exists|duplicate/i.test(error.message)) throw new Conflict('The file already exists.');
			throw new Error(`Storage upload failed: ${error.message}`);
		}
		return {
			storageKey: `${bucket}/${clean}`,
			sha256: sha256Hex(bytes),
			sizeBytes: bytes.length,
			contentType
		};
	}

	async get(storageKey: string) {
		const { bucket, path } = splitKey(storageKey);
		const { data, error } = await getAdminClient().storage.from(bucket).download(path);
		if (error || !data) throw new NotFound('File not found in storage.');
		return new Uint8Array(await data.arrayBuffer());
	}

	async signedUrl(storageKey: string, expiresInSeconds = 300) {
		const { bucket, path } = splitKey(storageKey);
		const { data } = await getAdminClient()
			.storage.from(bucket)
			.createSignedUrl(path, expiresInSeconds);
		return data?.signedUrl ?? null;
	}
}

class LocalFileStore implements FileStore {
	constructor(private root: string) {}

	async put(bucket: Bucket, path: string, bytes: Uint8Array, contentType: string) {
		const clean = safePath(path);
		const target = join(this.root, bucket, clean);
		try {
			await access(target);
			throw new Conflict('The file already exists.');
		} catch (error) {
			if (error instanceof Conflict) throw error;
		}
		await mkdir(dirname(target), { recursive: true });
		await writeFile(target, bytes, { flag: 'wx' });
		return {
			storageKey: `${bucket}/${clean}`,
			sha256: sha256Hex(bytes),
			sizeBytes: bytes.length,
			contentType
		};
	}

	async get(storageKey: string) {
		const { bucket, path } = splitKey(storageKey);
		try {
			return new Uint8Array(await readFile(join(this.root, bucket, safePath(path))));
		} catch {
			throw new NotFound('File not found in storage.');
		}
	}

	async signedUrl() {
		return null;
	}
}

let store: FileStore | undefined;

export function getFileStore(): FileStore {
	store ??= getConfig().supabase.serviceRoleKey
		? new SupabaseFileStore()
		: new LocalFileStore(process.env.LOCAL_STORAGE_DIR ?? 'var/storage');
	return store;
}

/** Tests and scripts can swap the store (e.g. an in-memory one). */
export function setFileStore(next: FileStore | undefined): void {
	store = next;
}

export class MemoryFileStore implements FileStore {
	files = new Map<string, Uint8Array>();
	async put(bucket: Bucket, path: string, bytes: Uint8Array, contentType: string) {
		const storageKey = `${bucket}/${safePath(path)}`;
		if (this.files.has(storageKey)) throw new Conflict('The file already exists.');
		this.files.set(storageKey, bytes);
		return { storageKey, sha256: sha256Hex(bytes), sizeBytes: bytes.length, contentType };
	}
	async get(storageKey: string) {
		const bytes = this.files.get(storageKey);
		if (!bytes) throw new NotFound('File not found in storage.');
		return bytes;
	}
	async signedUrl() {
		return null;
	}
}
