<script lang="ts">
	import { enhance } from '$app/forms';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';

	let { data, form } = $props();
	const ROLE_LABELS: Record<string, string> = {
		owner: 'Titular',
		compliance: 'Cumplimiento',
		campaign_operator: 'Operador de campaña',
		finance: 'Finanzas',
		logistics: 'Logística',
		auditor: 'Auditor',
		support: 'Soporte'
	};
</script>

<FormMessage {form} />
{#each data.organizations as org (org.id)}
	<section class="card mb-6">
		<h2 class="text-2xl">{org.name} <span class="badge">{org.type}</span></h2>
		<table class="data-table mt-4">
			<thead><tr><th>Miembro</th><th>Rol</th><th>Estado</th><th></th></tr></thead>
			<tbody>
				{#each org.members as m (m.id)}
					<tr
						><td>{m.fullName || m.email || m.userId.slice(0, 8)}</td><td>{ROLE_LABELS[m.role]}</td
						><td>{m.isActive ? 'Activo' : 'Inactivo'}</td>
						<td
							><form method="POST" action="?/toggle" use:enhance>
								<input type="hidden" name="membership_id" value={m.id} /><input
									type="hidden"
									name="active"
									value={String(!m.isActive)}
								/><button class="link text-xs">{m.isActive ? 'Desactivar' : 'Reactivar'}</button>
							</form></td
						></tr
					>
				{/each}
			</tbody>
		</table>
		<form method="POST" action="?/member" use:enhance class="mt-4 flex flex-wrap gap-2">
			<input type="hidden" name="organization_id" value={org.id} />
			<input
				class="input max-w-72"
				name="email"
				type="email"
				placeholder="email del miembro"
				aria-label="Email del miembro"
				required
			/>
			<select class="input max-w-52" name="role" aria-label="Rol"
				>{#each data.roles as role (role)}<option value={role}>{ROLE_LABELS[role]}</option
					>{/each}</select
			>
			<button class="btn-secondary">Agregar</button>
		</form>
	</section>
{:else}<p class="text-fg-muted">No administrás ninguna organización.</p>{/each}

{#if data.admin}
	<details class="card mt-6">
		<summary class="cursor-pointer text-xl">Nueva organización</summary>
		<form method="POST" action="?/create" use:enhance class="mt-4 grid gap-3 sm:grid-cols-2">
			<Field label="Razón social" name="legal_name" required />
			<div class="flex flex-col gap-1.5">
				<label for="organization_type" class="text-sm font-medium">Tipo</label><select
					id="organization_type"
					name="organization_type"
					class="input"
					><option value="operator">Operador</option><option value="beneficiary"
						>Beneficiario</option
					><option value="logistics">Logística</option><option value="payment_partner"
						>Medio de pago</option
					></select
				>
			</div>
			<Field label="RUT" name="tax_identifier" />
			<Field label="Email de contacto" name="contact_email" type="email" required />
			<div class="sm:col-span-2">
				<Field label="Domicilio legal" name="legal_address" required />
			</div>
			<div><button class="btn-primary">Crear</button></div>
		</form>
	</details>
{/if}
