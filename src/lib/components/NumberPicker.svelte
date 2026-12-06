<!--
  Pick a number. With a raffle on sale the picker knows which numbers are taken
  (live availability) and sends the choice into the purchase flow; without one
  it falls back to the support chat. The ticket on the right mirrors the input
  as a visual preview (aria-hidden: the input already carries the value).
-->
<script lang="ts">
	import ShuffleIcon from 'phosphor-svelte/lib/ShuffleIcon';
	import TicketIcon from 'phosphor-svelte/lib/TicketIcon';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { useRaffle } from '$lib/content/live';
	import BrandMark from './BrandMark.svelte';
	import { buildWhatsAppLink, ticketMessage } from '$lib/utils/whatsapp';

	const raffle = useRaffle();
	const purchase = raffle.purchase;
	const digits = purchase?.digits ?? 4;
	const capacity = purchase?.capacity ?? 10 ** digits;

	let value = $state('');
	let error = $state('');
	let input: HTMLInputElement;

	type Result = { ok: true; value: string } | { ok: false; error: keyof typeof errors };

	const errors = {
		empty: `Escribí un número de ${raffle.ticketRange} o elegí uno al azar.`,
		format: `Usá solo cifras, máximo ${digits}.`,
		range: `El número tiene que estar entre ${raffle.ticketRange}.`,
		taken: 'Ese número ya está vendido o reservado. Probá con otro.',
		closed: 'Las ventas de esta rifa no están abiertas.'
	} as const;

	function normalize(raw: string): Result {
		const trimmed = raw.trim();
		if (trimmed === '') return { ok: false, error: 'empty' };
		if (!new RegExp(`^\\d{1,${digits}}$`).test(trimmed)) return { ok: false, error: 'format' };
		if (Number(trimmed) >= capacity) return { ok: false, error: 'range' };
		const padded = trimmed.padStart(digits, '0');
		if (purchase?.taken.has(padded)) return { ok: false, error: 'taken' };
		return { ok: true, value: padded };
	}

	const ticket = $derived(normalize(value));
	const available = $derived(purchase ? capacity - purchase.taken.size : capacity);

	function pickRandom() {
		if (available <= 0) return;
		for (let tries = 0; tries < 10_000; tries++) {
			const candidate = String(Math.floor(Math.random() * capacity)).padStart(digits, '0');
			if (!purchase?.taken.has(candidate)) {
				value = candidate;
				error = '';
				return;
			}
		}
	}

	function onInput() {
		if (error) error = '';
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		const result = normalize(value);
		if (!result.ok) {
			error = errors[result.error];
			input.focus();
			return;
		}
		value = result.value;
		if (purchase?.open) {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus a query string
			goto(`${resolve('/comprar/[slug]', { slug: purchase.slug })}?numeros=${result.value}`);
			return;
		}
		if (purchase && !purchase.open) {
			error = errors.closed;
			return;
		}
		const href = buildWhatsAppLink(raffle.whatsapp, ticketMessage(raffle.name, result.value));
		const opened = window.open(href, '_blank');
		if (opened) opened.opener = null;
		else window.location.href = href;
	}
</script>

<section
	id="elige-tu-numero"
	aria-labelledby="picker-title"
	class="border-t border-line py-24 lg:py-32"
>
	<div class="shell grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-10">
		<div class="lg:col-span-6">
			<p class="eyebrow">Tu boleta</p>
			<h2 id="picker-title" class="mt-5 text-[2.5rem] leading-[1.05] sm:text-6xl">
				Elegí tu <span class="gold-italic">número</span>
			</h2>
			<p class="mt-4 max-w-[52ch] text-fg-muted">
				Escribí el número que querés o pedí uno al azar.
				{#if purchase?.open}Quedan <strong class="text-fg"
						>{available.toLocaleString('es-UY')}</strong
					> números libres; los vendidos no se pueden elegir.{/if}
			</p>

			<form class="mt-10 max-w-md" novalidate onsubmit={submit}>
				<div class="flex flex-col gap-2">
					<label for="ticket" class="font-medium">Tu número</label>
					<p id="ticket-help" class="text-sm text-fg-muted">
						{digits} cifras, de {raffle.ticketRange}.
					</p>
					<div class="flex gap-3">
						<input
							bind:this={input}
							bind:value
							oninput={onInput}
							id="ticket"
							name="ticket"
							type="text"
							inputmode="numeric"
							autocomplete="off"
							maxlength={digits}
							placeholder={'0427'.slice(-digits).padStart(digits, '0')}
							aria-describedby={error ? 'ticket-help ticket-error' : 'ticket-help'}
							aria-invalid={error ? 'true' : undefined}
							class="min-h-12 w-full min-w-0 rounded-sm border border-line-strong bg-ink px-4 font-display text-2xl tracking-[0.2em] text-fg lining-nums tabular-nums placeholder:text-fg-muted focus:border-accent-text focus:ring-0 aria-invalid:border-accent-text"
						/>
						<button type="button" class="btn-secondary shrink-0" onclick={pickRandom}>
							<ShuffleIcon size={18} aria-hidden="true" />
							Al azar
						</button>
					</div>
					{#if error}
						<p id="ticket-error" class="text-sm text-accent-text" role="alert">{error}</p>
					{/if}
				</div>

				<button type="submit" class="btn-primary mt-6 w-full sm:w-auto">
					<TicketIcon size={20} weight="fill" aria-hidden="true" />
					Comprar número
					{#if !purchase}<span class="sr-only">(abre WhatsApp)</span>{/if}
				</button>
				<p class="mt-3 text-sm text-fg-muted">{raffle.supportHours}</p>
			</form>
		</div>

		<div class="lg:col-span-5 lg:col-start-8" aria-hidden="true">
			<div class="ticket">
				<div
					class="flex items-baseline justify-between gap-4 px-6 pt-6 text-sm text-fg-muted sm:px-8"
				>
					<span class="text-xl text-fg"><BrandMark size={18} /></span>
					<span>{raffle.name}</span>
				</div>
				<p
					class="px-6 py-8 font-display text-[clamp(4.5rem,16vw,8.5rem)] leading-none font-medium lining-nums tabular-nums sm:px-8 {ticket.ok
						? 'gold-foil'
						: 'text-line-strong'}"
				>
					{ticket.ok ? ticket.value : '0'.repeat(digits)}
				</p>
				<div class="perforation"></div>
				<div class="flex justify-between gap-4 px-6 py-5 text-sm text-fg-muted sm:px-8">
					<span>Sorteo {raffle.drawDateShort}</span>
					<span>{raffle.ticketPrice}</span>
				</div>
			</div>
		</div>
	</div>
</section>

<style>
	/*
	 * Ticket stub: notches cut on both sides at the perforation line.
	 * Gold-edged: a 1px gold gradient frame drawn as a padding-box/border-box pair.
	 */
	.ticket {
		--notch: 0.9rem;
		--cut: 4.25rem;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background:
			radial-gradient(ellipse 80% 60% at 15% 0%, rgb(214 176 100 / 0.1), transparent 70%)
				padding-box,
			linear-gradient(var(--color-surface), var(--color-surface)) padding-box,
			linear-gradient(
					140deg,
					#f1dca6,
					var(--color-accent) 35%,
					var(--color-gold-deep) 70%,
					var(--color-accent)
				)
				border-box;
		mask:
			radial-gradient(
					circle at 0 calc(100% - var(--cut)),
					transparent var(--notch),
					#000 calc(var(--notch) + 0.5px)
				)
				left / 51% 100% no-repeat,
			radial-gradient(
					circle at 100% calc(100% - var(--cut)),
					transparent var(--notch),
					#000 calc(var(--notch) + 0.5px)
				)
				right / 51% 100% no-repeat;
	}

	.perforation {
		margin-inline: calc(var(--notch) + 0.5rem);
		border-top: 1px dashed var(--color-line-strong);
	}
</style>
