/** Compliance document upload: the file goes to private Storage, the metadata to Postgres. */
import { randomUUID } from 'node:crypto';
import { ValidationError } from '../../common/errors';
import type { Executor } from '../../db/tx';
import { complianceDocuments, type ComplianceDocument, type DocumentType } from '../../db/schema';
import { getFileStore, type Bucket } from '../../supabase/storage';
import type { Actor } from '../types';

export const ALLOWED_CONTENT_TYPES = [
	'application/pdf',
	'image/jpeg',
	'image/png',
	'image/webp',
	'text/html',
	'application/json'
] as const;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
	'application/pdf': 'pdf',
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
	'text/html': 'html',
	'application/json': 'json'
};

export interface UploadInput {
	bytes: Uint8Array;
	filename: string;
	contentType: string;
	documentType: DocumentType;
	bucket: Bucket;
	actor?: Actor | null;
	ownerOrganizationId?: string | null;
	ownerUserId?: string | null;
	issuedAt?: Date | null;
	expiresAt?: Date | null;
	metadata?: Record<string, unknown>;
	/** Restrict the accepted types (e.g. images and PDF only for receipts). */
	allowed?: readonly string[];
}

export function assertAcceptableFile(
	bytes: Uint8Array,
	contentType: string,
	allowed: readonly string[] = ALLOWED_CONTENT_TYPES
) {
	if (bytes.length === 0) throw new ValidationError('The file is empty.', { file: 'empty' });
	if (bytes.length > MAX_DOCUMENT_BYTES) {
		throw new ValidationError('The file is larger than 10 MB.', { file: 'too_large' });
	}
	if (!allowed.includes(contentType)) {
		throw new ValidationError(`Unsupported file type: ${contentType}.`, { file: 'type' });
	}
}

export async function uploadDocument(
	executor: Executor,
	input: UploadInput
): Promise<ComplianceDocument> {
	assertAcceptableFile(input.bytes, input.contentType, input.allowed);
	const owner = input.ownerUserId ?? input.ownerOrganizationId ?? 'platform';
	const path = `${owner}/${input.documentType}/${randomUUID()}.${EXTENSIONS[input.contentType] ?? 'bin'}`;
	const stored = await getFileStore().put(input.bucket, path, input.bytes, input.contentType);
	const [document] = await executor
		.insert(complianceDocuments)
		.values({
			ownerOrganizationId: input.ownerOrganizationId ?? null,
			ownerUserId: input.ownerUserId ?? null,
			documentType: input.documentType,
			filename: input.filename.slice(0, 512) || 'upload',
			contentType: input.contentType,
			sizeBytes: stored.sizeBytes,
			storageKey: stored.storageKey,
			sha256: stored.sha256,
			issuedAt: input.issuedAt ?? null,
			expiresAt: input.expiresAt ?? null,
			metadata: input.metadata ?? {},
			createdBy: input.actor?.id ?? null
		})
		.returning();
	return document;
}

export function isExpired(document: Pick<ComplianceDocument, 'expiresAt'>, now = new Date()) {
	return !!document.expiresAt && document.expiresAt <= now;
}
