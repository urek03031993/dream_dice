<script lang="ts">
	import { enhance } from '$app/forms';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { formatDateTime, KYC_STATUS_LABELS } from '$lib/utils/format';

	let { data, form } = $props();
</script>

<FormMessage {form} />
<section>
	<h2 class="text-2xl">Identidades por revisar</h2>
	{#if data.pending.length === 0}<p class="mt-4 text-fg-muted">
			No hay verificaciones pendientes.
		</p>{/if}
	<ul class="mt-4 space-y-4">
		{#each data.pending as p (p.id)}
			<li class="card grid gap-4 md:grid-cols-[1fr_auto]">
				<div class="text-sm">
					<p class="text-base">{p.name || p.email} · {p.email}</p>
					<p class="mt-1">
						{p.type === 'passport' ? 'Pasaporte' : 'Cédula'}
						{p.number} · nacimiento {p.dob} · enviado {formatDateTime(p.submittedAt)}
					</p>
					{#if p.docUrl}<a
							class="link mt-1 inline-block"
							href={p.docUrl}
							target="_blank"
							rel="noopener noreferrer">Ver documento</a
						>{/if}
				</div>
				{#if p.mine}<p class="text-sm text-fg-muted">
						No podés revisar tu propia identidad.
					</p>{:else}
					<form
						method="POST"
						action="?/review"
						use:enhance
						class="flex flex-wrap items-start gap-2"
					>
						<input type="hidden" name="profile_id" value={p.id} />
						<input
							class="input max-w-52"
							name="reason"
							placeholder="Motivo si rechazás"
							aria-label="Motivo de rechazo"
						/>
						<button class="btn-primary" name="approve" value="true">Aprobar</button>
						<button class="btn-secondary" name="approve" value="false">Rechazar</button>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
</section>

<section class="card mt-10 max-w-2xl">
	<h2 class="text-2xl">Buscar jugador</h2>
	<form method="GET" class="mt-4 flex gap-2">
		<input
			class="input"
			name="email"
			type="email"
			placeholder="email@ejemplo.com"
			aria-label="Email del jugador"
			value={data.search ?? ''}
		/><button class="btn-secondary">Buscar</button>
	</form>
	{#if data.search && !data.found}<p class="mt-4 text-fg-muted">Sin resultados.</p>{/if}
	{#if data.found}
		<div class="mt-6 text-sm">
			<p class="text-base">{data.found.name || data.found.email}</p>
			<p class="mt-1">
				Cuenta: {data.found.accountStatus} · Identidad: {KYC_STATUS_LABELS[data.found.kycStatus]}
			</p>
			{#if data.found.reason}<p class="text-fg-muted">Motivo: {data.found.reason}</p>{/if}
			{#if data.found.accountStatus !== 'closed'}
				<form method="POST" action="?/status" use:enhance class="mt-4 flex flex-wrap gap-2">
					<input type="hidden" name="profile_id" value={data.found.id} />
					<input
						class="input max-w-60"
						name="reason"
						placeholder="Motivo"
						aria-label="Motivo"
						required
					/>
					{#if data.found.accountStatus === 'active'}<button
							class="btn-secondary"
							name="status"
							value="frozen">Suspender</button
						>{:else}<button class="btn-secondary" name="status" value="active">Reactivar</button
						>{/if}
				</form>
			{/if}
		</div>
	{/if}
</section>
