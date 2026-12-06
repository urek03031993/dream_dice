/** Display formatting for Uruguay (es-UY, Montevideo time). Pure, safe on server and client. */

const TZ = 'America/Montevideo';

/** "$U 1.500" or "USD 20" (no decimals when whole). */
export function formatMoney(amount: string | number, currency = 'UYU'): string {
	const value = Number(amount);
	const whole = Number.isInteger(value);
	const number = value.toLocaleString('es-UY', {
		minimumFractionDigits: whole ? 0 : 2,
		maximumFractionDigits: 2
	});
	return `${currency === 'UYU' ? '$U' : currency} ${number}`;
}

/** "sábado 19 de diciembre de 2026" */
export function formatDrawDate(iso: string | Date): string {
	return new Intl.DateTimeFormat('es-UY', {
		timeZone: TZ,
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric'
	})
		.format(new Date(iso))
		.replace(',', '');
}

/** "19 de diciembre" */
export function formatShortDate(iso: string | Date): string {
	return new Intl.DateTimeFormat('es-UY', { timeZone: TZ, day: 'numeric', month: 'long' }).format(
		new Date(iso)
	);
}

/** "21:00 h (hora de Montevideo)" with non-breaking spaces. */
export function formatDrawTime(iso: string | Date): string {
	const time = new Intl.DateTimeFormat('es-UY', {
		timeZone: TZ,
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).format(new Date(iso));
	return `${time}\u00a0h (hora de Montevideo)`;
}

/** "14/11/2026 18:30" */
export function formatDateTime(iso: string | Date | null | undefined): string {
	if (!iso) return '—';
	return new Intl.DateTimeFormat('es-UY', {
		timeZone: TZ,
		dateStyle: 'short',
		timeStyle: 'short'
	}).format(new Date(iso));
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
	draft: 'Borrador',
	pending_payment: 'Pendiente de pago',
	paid: 'Pagada',
	expired: 'Vencida',
	cancelled: 'Cancelada',
	refunded: 'Reembolsada',
	disputed: 'En disputa'
};

export const TICKET_STATUS_LABELS: Record<string, string> = {
	available: 'Libre',
	reserved: 'Reservado',
	pending_payment: 'Pendiente de pago',
	issued: 'Emitida',
	eligible: 'Participa del sorteo',
	winner: 'Ganadora',
	not_winner: 'No ganadora',
	voided: 'Anulada',
	refunded: 'Reembolsada',
	disputed: 'En disputa'
};

export const KYC_STATUS_LABELS: Record<string, string> = {
	unverified: 'Sin verificar',
	pending: 'En revisión',
	verified: 'Verificada',
	rejected: 'Rechazada'
};

export const RAFFLE_STATUS_LABELS: Record<string, string> = {
	draft: 'Borrador',
	under_review: 'En revisión',
	approved: 'Aprobada',
	published: 'Publicada',
	sales_open: 'Ventas abiertas',
	sales_closed: 'Ventas cerradas',
	awaiting_official_result: 'Esperando resultado oficial',
	result_validated: 'Resultado validado',
	awarded: 'Premiada',
	fulfilment_in_progress: 'Entrega en curso',
	closed: 'Cerrada',
	cancelled: 'Cancelada'
};

export const METHOD_LABELS: Record<string, string> = {
	simulated: 'Pasarela simulada',
	mercado_pago: 'Mercado Pago',
	manual: 'Pago en efectivo o transferencia',
	redpagos: 'Redpagos',
	abitab: 'Abitab',
	bank_transfer: 'Transferencia bancaria',
	oca: 'OCA',
	prex: 'Prex'
};
