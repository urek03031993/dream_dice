import { describe, expect, it } from 'vitest';
import {
	Conflict,
	DomainError,
	NotFound,
	PermissionDenied,
	ValidationError,
	toErrorResponse
} from './errors';

describe('domain errors', () => {
	it.each([
		[new ValidationError('Bad input.'), 400, 'validation_error'],
		[new PermissionDenied('Not allowed.'), 403, 'permission_denied'],
		[new PermissionDenied('KYC required.', 'kyc_not_verified'), 403, 'kyc_not_verified'],
		[new NotFound('No such raffle.'), 404, 'not_found'],
		[new Conflict('Sales are closed.'), 409, 'conflict']
	])('%s maps to %i / %s', (error, status, code) => {
		expect(error).toBeInstanceOf(DomainError);
		expect(error).toBeInstanceOf(Error);
		expect(error.status).toBe(status);
		expect(error.code).toBe(code);
	});

	it('keeps the subclass name for logs', () => {
		expect(new Conflict('x').name).toBe('Conflict');
	});

	it('renders a domain error with its details', () => {
		const response = toErrorResponse(
			new ValidationError('Invalid numbers.', { numbers: ['0042 is taken'] })
		);
		expect(response).toEqual({
			status: 400,
			body: {
				code: 'validation_error',
				message: 'Invalid numbers.',
				details: { numbers: ['0042 is taken'] }
			}
		});
	});

	it('omits details when there are none', () => {
		expect(toErrorResponse(new NotFound('No such order.')).body).toEqual({
			code: 'not_found',
			message: 'No such order.'
		});
	});

	it('hides the message of an unexpected error', () => {
		const response = toErrorResponse(
			new Error('duplicate key value violates unique constraint "tickets_pkey"')
		);
		expect(response).toEqual({
			status: 500,
			body: { code: 'internal_error', message: 'Internal server error.' }
		});
	});

	it('handles thrown non-Error values', () => {
		expect(toErrorResponse('boom').status).toBe(500);
		expect(toErrorResponse(undefined).status).toBe(500);
	});
});
