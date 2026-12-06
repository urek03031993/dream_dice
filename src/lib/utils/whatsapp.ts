export const TICKET_DIGITS = 4;

export type TicketResult = { ok: true; value: string } | { ok: false; error: 'empty' | 'format' };

/** Accepts 1 to 4 digits and pads them, so "42" becomes "0042". */
export function normalizeTicket(input: string): TicketResult {
	const trimmed = input.trim();
	if (trimmed === '') return { ok: false, error: 'empty' };
	if (!/^\d{1,4}$/.test(trimmed)) return { ok: false, error: 'format' };
	return { ok: true, value: trimmed.padStart(TICKET_DIGITS, '0') };
}

export function randomTicket(random: () => number = Math.random): string {
	const max = 10 ** TICKET_DIGITS;
	const value = Math.min(max - 1, Math.floor(random() * max));
	return String(value).padStart(TICKET_DIGITS, '0');
}

export function ticketMessage(raffleName: string, ticket?: string): string {
	return ticket
		? `Hola, quiero comprar el número ${ticket} de la ${raffleName}. ¿Está disponible?`
		: `Hola, quiero comprar un número de la ${raffleName}.`;
}

export function buildWhatsAppLink(phone: string, message: string): string {
	return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`;
}
