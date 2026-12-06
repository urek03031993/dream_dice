import { describe, expect, it } from 'vitest';
import { buildWhatsAppLink, normalizeTicket, randomTicket, ticketMessage } from './whatsapp';

describe('normalizeTicket', () => {
	it('pads short numbers to four digits', () => {
		expect(normalizeTicket('42')).toEqual({ ok: true, value: '0042' });
		expect(normalizeTicket(' 0427 ')).toEqual({ ok: true, value: '0427' });
	});

	it('rejects empty input', () => {
		expect(normalizeTicket('   ')).toEqual({ ok: false, error: 'empty' });
	});

	it('rejects anything that is not 1 to 4 digits', () => {
		expect(normalizeTicket('12a4')).toEqual({ ok: false, error: 'format' });
		expect(normalizeTicket('12345')).toEqual({ ok: false, error: 'format' });
		expect(normalizeTicket('-12')).toEqual({ ok: false, error: 'format' });
	});
});

describe('randomTicket', () => {
	it('returns a zero-padded number inside 0000-9999', () => {
		expect(randomTicket(() => 0)).toBe('0000');
		expect(randomTicket(() => 0.04271)).toBe('0427');
		expect(randomTicket(() => 0.99999999)).toBe('9999');
	});
});

describe('ticketMessage', () => {
	it('mentions the chosen number when there is one', () => {
		expect(ticketMessage('Rifa 07', '0427')).toBe(
			'Hola, quiero comprar el número 0427 de la Rifa 07. ¿Está disponible?'
		);
	});

	it('falls back to a generic purchase message', () => {
		expect(ticketMessage('Rifa 07')).toBe('Hola, quiero comprar un número de la Rifa 07.');
	});
});

describe('buildWhatsAppLink', () => {
	it('strips non-digits from the phone and encodes the message', () => {
		expect(buildWhatsAppLink('+57 300 000-0000', 'Hola, número 0427?')).toBe(
			'https://wa.me/573000000000?text=Hola%2C%20n%C3%BAmero%200427%3F'
		);
	});
});
