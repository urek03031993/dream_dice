/**
 * Supabase Auth operations used by routes and scripts. Passwords, sessions and
 * TOTP codes never touch our database: Supabase stores them and protects TOTP
 * against replay.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { Conflict, PermissionDenied, ValidationError } from '../../common/errors';
import { getAdminClient } from '../../supabase/clients';

export interface AuthUser {
	id: string;
	email: string;
}

/** Signs a player up. Supabase sends the confirmation email itself. */
export async function signUp(
	supabase: SupabaseClient,
	input: { email: string; password: string; redirectTo: string; data?: Record<string, unknown> }
): Promise<{ user: AuthUser; needsConfirmation: boolean }> {
	const { data, error } = await supabase.auth.signUp({
		email: input.email,
		password: input.password,
		options: { emailRedirectTo: input.redirectTo, data: input.data }
	});
	if (error) {
		if (/already registered|already exists/i.test(error.message)) {
			throw new Conflict('An account with that email already exists.');
		}
		if (/password/i.test(error.message)) {
			throw new ValidationError(error.message, { password: 'rejected' });
		}
		throw new ValidationError('Could not create the account. Try again later.');
	}
	// With email confirmation on, an existing address comes back with no identities
	// (Supabase hides it to prevent enumeration).
	if (!data.user || (data.user.identities && data.user.identities.length === 0)) {
		throw new Conflict('An account with that email already exists.');
	}
	return {
		user: { id: data.user.id, email: data.user.email ?? input.email },
		needsConfirmation: !data.session
	};
}

export async function signIn(
	supabase: SupabaseClient,
	input: { email: string; password: string }
): Promise<AuthUser> {
	const { data, error } = await supabase.auth.signInWithPassword(input);
	if (error || !data.user) {
		if (error && /confirm/i.test(error.message)) {
			throw new PermissionDenied('Confirm your email before signing in.', 'email_unconfirmed');
		}
		if (error && /banned/i.test(error.message)) {
			throw new PermissionDenied('This account is closed.', 'account_closed');
		}
		throw new PermissionDenied('Invalid email or password.', 'invalid_credentials');
	}
	return { id: data.user.id, email: data.user.email ?? input.email };
}

export async function signOut(supabase: SupabaseClient): Promise<void> {
	await supabase.auth.signOut();
}

export async function sendPasswordReset(
	supabase: SupabaseClient,
	email: string,
	redirectTo: string
): Promise<void> {
	// Same response whether or not the address exists.
	await supabase.auth.resetPasswordForEmail(email, { redirectTo });
}

export async function updatePassword(supabase: SupabaseClient, password: string): Promise<void> {
	if (password.length < 10) {
		throw new ValidationError('The password must have at least 10 characters.', {
			password: 'too_short'
		});
	}
	const { error } = await supabase.auth.updateUser({ password });
	if (error) throw new ValidationError(error.message, { password: 'rejected' });
}

// --- MFA (TOTP) ------------------------------------------------------------------

export async function listTotpFactors(supabase: SupabaseClient) {
	const { data } = await supabase.auth.mfa.listFactors();
	return data?.totp ?? [];
}

/** Starts TOTP enrolment: returns the QR code (SVG) and secret to show once. */
export async function enrollTotp(supabase: SupabaseClient) {
	const factors = await listTotpFactors(supabase);
	if (factors.some((factor) => factor.status === 'verified')) {
		throw new Conflict('MFA is already enabled for this account.');
	}
	// Drop half-finished enrolments so the user can start again.
	for (const factor of factors) await supabase.auth.mfa.unenroll({ factorId: factor.id });
	const { data, error } = await supabase.auth.mfa.enroll({
		factorType: 'totp',
		friendlyName: `Dream Dice ${new Date().toISOString().slice(0, 10)}`
	});
	if (error || !data) throw new ValidationError('Could not start MFA enrolment.');
	return {
		factorId: data.id,
		qrCode: data.totp.qr_code,
		secret: data.totp.secret,
		uri: data.totp.uri
	};
}

/** Verifies a TOTP code: confirms a new factor, or steps an existing session up to aal2. */
export async function verifyTotp(
	supabase: SupabaseClient,
	input: { factorId?: string; code: string }
): Promise<void> {
	let factorId = input.factorId;
	if (!factorId) {
		const verified = (await listTotpFactors(supabase)).find((f) => f.status === 'verified');
		if (!verified) throw new ValidationError('Set up MFA first.');
		factorId = verified.id;
	}
	const { error } = await supabase.auth.mfa.challengeAndVerify({
		factorId,
		code: input.code.replace(/\s/g, '')
	});
	if (error) throw new ValidationError('Invalid code.', { code: 'invalid' });
}

// --- Admin (service role) -----------------------------------------------------

/** Bans a user (erasure): sessions stop working and sign-in is refused. */
export async function banUser(userId: string): Promise<void> {
	const { error } = await getAdminClient().auth.admin.updateUserById(userId, {
		ban_duration: '876000h'
	});
	if (error) throw new Error(`Could not close the auth account: ${error.message}`);
}

/** Removes the email and metadata from the auth user once retention allows it. */
export async function anonymizeAuthUser(userId: string): Promise<void> {
	const { error } = await getAdminClient().auth.admin.updateUserById(userId, {
		email: `erased-${userId.slice(0, 12)}@invalid.example`,
		user_metadata: {},
		ban_duration: '876000h'
	});
	if (error) throw new Error(`Could not anonymise the auth account: ${error.message}`);
}

export async function findUserByEmail(email: string): Promise<AuthUser | null> {
	const admin = getAdminClient().auth.admin;
	for (let page = 1; page < 50; page++) {
		const { data, error } = await admin.listUsers({ page, perPage: 200 });
		if (error) throw new Error(`Could not list users: ${error.message}`);
		const match = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
		if (match) return { id: match.id, email: match.email ?? email };
		if (data.users.length < 200) return null;
	}
	return null;
}

/** Creates a confirmed user (staff bootstrap, demo seed, tests). */
export async function createConfirmedUser(input: {
	email: string;
	password: string;
	data?: Record<string, unknown>;
}): Promise<AuthUser> {
	const existing = await findUserByEmail(input.email);
	if (existing) return existing;
	const { data, error } = await getAdminClient().auth.admin.createUser({
		email: input.email,
		password: input.password,
		email_confirm: true,
		user_metadata: input.data
	});
	if (error || !data.user) throw new Error(`Could not create user: ${error?.message}`);
	return { id: data.user.id, email: data.user.email ?? input.email };
}
