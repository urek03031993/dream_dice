<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AppShell from '$lib/components/app/AppShell.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { formatDrawDate, formatMoney } from '$lib/utils/format';

	let { data, form } = $props();
	const r = $derived(data.raffle);
	const taken = $derived(new Set(data.taken));

	let numbers = $state<string[]>([]);
	let draft = $state('');
	let error = $state('');
	let provider = $state<'simulated' | 'mercado_pago' | 'manual'>('simulated');
	let offlineMethod = $state('redpagos');

	$effect.pre(() => {
		if (numbers.length === 0 && data.preselected.length) {
			numbers = data.preselected.map((n) => n.padStart(r.digits, '0')).filter((n) => !taken.has(n));
		}
	});

	const total = $derived(formatMoney((Number(r.price) * numbers.length).toFixed(2), r.currency));

	function add(raw: string) {
		error = '';
		const value = raw.trim();
		if (!new RegExp(`^\\d{1,${r.digits}}$`).test(value) || Number(value) >= r.capacity) {
			error = `Escribí un número de ${'0'.repeat(r.digits)} a ${String(r.capacity - 1).padStart(r.digits, '0')}.`;
			return;
		}
		const n = value.padStart(r.digits, '0');
		if (taken.has(n)) return (error = `El ${n} ya está vendido o reservado.`);
		if (numbers.includes(n)) return (error = `Ya elegiste el ${n}.`);
		if (numbers.length >= data.maxTickets)
			return (error = `Máximo ${data.maxTickets} números por orden.`);
		numbers = [...numbers, n];
		draft = '';
	}

	function random() {
		for (let i = 0; i < 10_000; i++) {
			const n = String(Math.floor(Math.random() * r.capacity)).padStart(r.digits, '0');
			if (!taken.has(n) && !numbers.includes(n)) return add(n);
		}
	}

	const loginHref = $derived(
		`${resolve('/ingresar')}?next=${encodeURIComponent(page.url.pathname + page.url.search)}`
	);
</script>

<AppShell title="Comprar números" eyebrow={r.name}>
	<p class="max-w-[62ch] text-fg-muted">
		{formatMoney(r.price, r.currency)} por número · Sorteo el {formatDrawDate(r.drawAt)} con la Lotería
		Nacional · Premios: {data.prizes.join(', ')}.
	</p>

	{#if !r.open}
		<p class="card mt-8">Las ventas de esta rifa no están abiertas.</p>
	{:else if data.blockers.includes('login')}
		<div class="card mt-8 max-w-xl">
			<h2 class="text-2xl">Ingresá para comprar</h2>
			<p class="mt-2 text-fg-muted">Necesitás una cuenta verificada (mayor de 18, con cédula).</p>
			<div class="mt-6 flex gap-3">
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus ?next= -->
				<a class="btn-primary" href={loginHref}>Ingresar</a><a
					class="btn-secondary"
					href={resolve('/registro')}>Crear cuenta</a
				>
			</div>
		</div>
	{:else if data.blockers.length}
		<div class="card mt-8 max-w-xl">
			<h2 class="text-2xl">Antes de comprar</h2>
			<ul class="mt-4 list-disc space-y-2 pl-5 text-fg-muted">
				{#if data.blockers.includes('kyc')}<li>
						<a class="link" href={resolve('/cuenta/verificacion')}>Verificá tu identidad</a> (lo exige
						la regulación).
					</li>{/if}
				{#if data.blockers.includes('consent')}<li>
						<a class="link" href={resolve('/cuenta/datos')}>Aceptá los términos vigentes</a>.
					</li>{/if}
				{#if data.blockers.includes('account')}<li>
						Tu cuenta no puede comprar en este momento.
					</li>{/if}
			</ul>
		</div>
	{:else}
		<form method="POST" use:enhance class="mt-8 grid gap-8 lg:grid-cols-[1fr_22rem]">
			<input type="hidden" name="raffle_id" value={r.id} />
			<input type="hidden" name="idempotency_key" value={data.idempotencyKey} />
			<input type="hidden" name="quantity" value={Math.max(1, numbers.length)} />
			{#each numbers as n (n)}<input type="hidden" name="selected_numbers" value={n} />{/each}

			<section class="space-y-8">
				<div class="card">
					<h2 class="text-2xl">1. Elegí tus números</h2>
					<div class="mt-4 flex flex-wrap gap-3">
						<label for="numero" class="sr-only">Número</label>
						<input
							id="numero"
							class="input max-w-40 font-display text-2xl tracking-widest tabular-nums"
							inputmode="numeric"
							maxlength={r.digits}
							bind:value={draft}
							placeholder={'0'.repeat(r.digits)}
							aria-describedby="numero-error"
							onkeydown={(e) => {
								if (e.key === 'Enter') {
									e.preventDefault();
									add(draft);
								}
							}}
						/>
						<button type="button" class="btn-secondary" onclick={() => add(draft)}>Agregar</button>
						<button type="button" class="btn-secondary" onclick={random}>Al azar</button>
					</div>
					<p id="numero-error" class="mt-2 min-h-5 text-sm text-accent-text" role="alert">
						{error}
					</p>
					<ul class="mt-4 flex flex-wrap gap-2" aria-label="Números elegidos">
						{#each numbers as n (n)}
							<li>
								<button
									type="button"
									class="badge badge-gold font-display text-xl tabular-nums"
									onclick={() => (numbers = numbers.filter((x) => x !== n))}
									aria-label="Quitar el {n}">{n} ×</button
								>
							</li>
						{/each}
					</ul>
					<p class="mt-3 text-sm text-fg-muted">
						{(r.capacity - taken.size).toLocaleString('es-UY')} números libres.
					</p>
				</div>

				<fieldset class="card">
					<legend class="sr-only">Forma de pago</legend>
					<h2 class="text-2xl">2. Elegí cómo pagar</h2>
					<div class="mt-4 space-y-3">
						<label class="flex items-start gap-3"
							><input
								type="radio"
								name="provider"
								value="simulated"
								bind:group={provider}
								class="mt-1"
							/><span
								><strong>Tarjeta (pasarela de demostración)</strong><br /><span
									class="text-sm text-fg-muted"
									>Simula un pago online aprobado o rechazado. No se cobra dinero.</span
								></span
							></label
						>
						{#if data.mercadoPago}
							<label class="flex items-start gap-3"
								><input
									type="radio"
									name="provider"
									value="mercado_pago"
									bind:group={provider}
									class="mt-1"
								/><span><strong>Mercado Pago</strong> <span class="badge">sandbox</span></span
								></label
							>
						{/if}
						<label class="flex items-start gap-3"
							><input
								type="radio"
								name="provider"
								value="manual"
								bind:group={provider}
								class="mt-1"
							/><span
								><strong>Efectivo o transferencia</strong><br /><span class="text-sm text-fg-muted"
									>Reservamos tus números 48 horas. La boleta se emite cuando confirmamos el pago.</span
								></span
							></label
						>
					</div>
					{#if provider === 'manual'}
						<div class="mt-4 flex flex-col gap-1.5">
							<label for="offline_method" class="text-sm font-medium">Dónde vas a pagar</label>
							<select
								id="offline_method"
								name="offline_method"
								class="input max-w-sm"
								bind:value={offlineMethod}
							>
								{#each data.offlineMethods as m (m.id)}<option value={m.id}>{m.label}</option
									>{/each}
							</select>
						</div>
					{/if}
				</fieldset>
			</section>

			<aside class="card h-fit lg:sticky lg:top-24">
				<h2 class="text-2xl">Resumen</h2>
				<p class="mt-4 text-fg-muted">
					{numbers.length || 'Ningún'} número{numbers.length === 1 ? '' : 's'}
				</p>
				<p class="gold-foil mt-2 font-display text-5xl">{total}</p>
				<button class="btn-primary mt-6 w-full" disabled={numbers.length === 0}
					>Confirmar compra</button
				>
				<p class="mt-3 text-xs text-fg-muted">
					Al confirmar aceptás el reglamento de la rifa. Jugá con responsabilidad.
				</p>
				<FormMessage {form} />
			</aside>
		</form>
	{/if}
</AppShell>
