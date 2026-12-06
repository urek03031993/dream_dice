/**
 * Marketing copy. Everything a non-developer may need to edit lives here.
 *
 * Live data (price, numbers, draw date, prizes, availability) comes from the
 * database through `+page.server.ts` and replaces the matching fields below.
 * These values are the SAMPLE fallback shown when no raffle is published yet
 * (or the database is not configured), localised to Uruguay.
 */

export type PrizeIcon = 'car' | 'watch' | 'cash';

export interface Prize {
	rank: string;
	title: string;
	/** Short line set under the title, e.g. "en efectivo" under an amount. */
	caption?: string;
	description: string;
	icon: PrizeIcon;
	/** Real photo. Until it exists, the layout reserves the same box with a placeholder. */
	image?: { src: string; width: number; height: number; alt: string };
}

export interface Step {
	title: string;
	body: string;
}

export interface Faq {
	question: string;
	answer: string;
}

export const raffle = {
	brand: 'Dream Dice',
	name: 'Rifa 07',
	/** Support only (purchases go through the site). International format. */
	whatsapp: '+598 99 000 000',
	ticketPrice: '$U 500',
	totalTickets: '10.000',
	ticketRange: '0000 a 9999',
	/** ISO with offset so the countdown is correct in every timezone. */
	drawAt: '2026-12-19T21:00:00-03:00',
	drawDateLabel: 'sábado 19 de diciembre de 2026',
	drawDateShort: '19 de diciembre',
	/** Times use non-breaking spaces (\u00a0) so the hour never wraps away. */
	drawTimeLabel: '21:00\u00a0h (hora de Montevideo)',
	drawMethod: 'Últimas cuatro cifras del primer premio de la Lotería Nacional (DNLQ) de esa noche.',
	supportHours: 'Soporte por WhatsApp todos los días de 9:00 a 21:00\u00a0h.',
	broadcast: 'Transmisión en vivo por Instagram',
	paymentMethods: 'Mercado Pago, Redpagos, Abitab, transferencia, OCA o Prex',

	prizes: [
		{
			rank: 'Primer premio',
			title: 'Coupé deportivo 0 km',
			description:
				'Motor 3.0 biturbo, caja automática. Incluye empadronamiento, traspaso y seguro del primer año.',
			icon: 'car'
		},
		{
			rank: 'Segundo premio',
			title: 'Reloj automático de acero',
			description:
				'Caja de 41 mm con cristal de zafiro. Se entrega con estuche, garantía y certificado.',
			icon: 'watch'
		},
		{
			rank: 'Tercer premio',
			title: 'USD 5.000',
			caption: 'en efectivo',
			description: 'Transferencia a tu cuenta dentro de los siete días del sorteo.',
			icon: 'cash'
		}
	] satisfies Prize[],

	steps: [
		{
			title: 'Elegí tu número',
			body: 'Escribí el número que querés o pedí uno al azar. Solo ves los que están libres.'
		},
		{
			title: 'Pagá como prefieras',
			body: 'Online con Mercado Pago, o en Redpagos, Abitab, transferencia, OCA o Prex. Si pagás en efectivo, declarás el número de comprobante.'
		},
		{
			title: 'Recibí tu boleta',
			body: 'Cuando se confirma el pago, tu boleta digital aparece en tu cuenta con un código para verificarla.'
		}
	] satisfies Step[],

	faqs: [
		{
			question: '¿Cómo sé que el sorteo es transparente?',
			answer:
				'El ganador sale de la Lotería Nacional, que publica el resultado esa misma noche. Al cerrar las ventas congelamos la lista de números vendidos con una huella SHA-256, y cada boleta tiene un código público para verificarla.'
		},
		{
			question: '¿Qué necesito para comprar?',
			answer:
				'Ser mayor de 18 años, crear tu cuenta y verificar tu identidad con la cédula. Es un requisito de la regulación de juegos en Uruguay.'
		},
		{
			question: '¿Puedo pagar en efectivo?',
			answer:
				'Sí, en Redpagos o Abitab. Reservamos tus números 48 horas: pagá, guardá el talón y cargá el número de comprobante en tu cuenta. La boleta se emite cuando confirmamos el pago.'
		},
		{
			question: '¿Por qué tengo que guardar el talón?',
			answer:
				'Si ganás, para entregarte el premio te pedimos el comprobante original y verificamos que coincida con el pago. Sin comprobante el premio no se puede entregar.'
		},
		{
			question: '¿Puedo poner un límite a lo que gasto?',
			answer:
				'Sí. Desde tu cuenta podés fijar límites diarios, semanales o mensuales, y autoexcluirte cuando quieras. Bajar un límite rige al instante; subirlo, a las 24 horas.'
		}
	] satisfies Faq[],

	legal:
		'Solo para mayores de 18 años. Jugá con responsabilidad. Rifa autorizada por la Dirección Nacional de Loterías y Quinielas (ejemplo de demostración).'
} as const;

export type RaffleContent = typeof raffle;
