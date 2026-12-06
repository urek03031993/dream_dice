<script lang="ts">
	import { enhance } from '$app/forms';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import {
		formatDateTime,
		formatMoney,
		RAFFLE_STATUS_LABELS,
		TICKET_STATUS_LABELS
	} from '$lib/utils/format';

	let { data, form } = $props();
	const r = $derived(data.raffle);
	const editable = $derived(['draft', 'under_review', 'approved'].includes(r.status));
	const docsOf = (type: string) => data.documents.filter((d) => d.type === type);
</script>

<header class="flex flex-wrap items-baseline gap-4">
	<h2 class="text-3xl">{r.publicName}</h2>
	<span class="badge badge-gold">{RAFFLE_STATUS_LABELS[r.status]}</span>
	<span class="text-sm text-fg-muted"
		>{r.internalReference} · {formatMoney(r.ticketPrice, r.currency)} · {r.totalTicketCapacity} números
		· sorteo {formatDateTime(r.officialDrawAt)}</span
	>
</header>
<FormMessage {form} />
{#if r.immutableConfigHash}<p class="mt-2 text-xs break-all text-fg-muted">
		Huella de configuración: {r.immutableConfigHash}
	</p>{/if}

<section class="mt-8 grid gap-6 xl:grid-cols-2">
	<div class="card">
		<h3 class="text-xl">Ventas</h3>
		<ul class="mt-4 grid grid-cols-2 gap-2 text-sm">
			{#each Object.entries(data.summary) as [status, count] (status)}<li
					class="flex justify-between gap-2"
				>
					<span class="text-fg-muted">{TICKET_STATUS_LABELS[status] ?? status}</span><span
						>{count}</span
					>
				</li>{:else}<li class="text-fg-muted">Sin boletas.</li>{/each}
		</ul>
		<div class="mt-6 flex flex-wrap gap-3">
			{#if r.status === 'published'}<form method="POST" action="?/open" use:enhance>
					<button class="btn-primary">Abrir ventas</button>
				</form>{/if}
			{#if r.status === 'sales_open'}
				<form method="POST" action="?/close" use:enhance class="flex flex-wrap gap-2">
					<input
						class="input max-w-60"
						name="closing_reason"
						placeholder="Motivo (opcional)"
						aria-label="Motivo del cierre"
					/><button class="btn-primary">Cerrar ventas y generar manifiesto</button>
				</form>
			{/if}
			{#if ['draft', 'under_review', 'approved', 'published'].includes(r.status)}
				<form method="POST" action="?/cancel" use:enhance class="flex flex-wrap gap-2">
					<input
						class="input max-w-60"
						name="reason"
						placeholder="Motivo"
						aria-label="Motivo de la cancelación"
						required
					/><button class="btn-secondary">Cancelar rifa</button>
				</form>
			{/if}
		</div>
		{#if data.manifest}<p class="mt-4 text-xs break-all text-fg-muted">
				Manifiesto: {data.manifest.count} boletas · SHA-256 {data.manifest.sha} · {formatDateTime(
					data.manifest.generatedAt
				)}
			</p>{/if}
	</div>

	<div class="card">
		<h3 class="text-xl">Premios</h3>
		<ul class="mt-4 space-y-2 text-sm">
			{#each data.prizes as p (p.id)}
				<li class="flex items-center justify-between gap-2">
					<span
						>{p.position}. {p.title} · {formatMoney(p.value, p.currency)}
						<span class="badge">{p.status}</span></span
					>
					{#if editable}<form method="POST" action="?/removePrize" use:enhance>
							<input type="hidden" name="prize_id" value={p.id} /><button class="link text-xs"
								>Quitar</button
							>
						</form>{/if}
				</li>
			{:else}<li class="text-fg-muted">Sin premios.</li>{/each}
		</ul>
		{#if editable}
			<details class="mt-4">
				<summary class="cursor-pointer text-sm text-accent-text">Agregar premio</summary>
				<form method="POST" action="?/prize" use:enhance class="mt-4 grid gap-3 sm:grid-cols-2">
					<Field label="Título" name="title" required />
					<Field label="Valor de mercado" name="market_value_amount" inputmode="decimal" required />
					<div class="sm:col-span-2"><Field label="Descripción" name="description" required /></div>
					<Field label="Moneda" name="market_value_currency" value={r.currency} />
					<Field label="Fecha de tasación" name="valuation_date" type="date" required />
					<div class="flex flex-col gap-1.5">
						<label for="owner_organization_id" class="text-sm font-medium">Propietario</label
						><select id="owner_organization_id" name="owner_organization_id" class="input"
							>{#each data.organizations as o (o.id)}<option value={o.id}>{o.name}</option
								>{/each}</select
						>
					</div>
					<div class="flex flex-col gap-1.5">
						<label for="delivery_responsible_id" class="text-sm font-medium"
							>Responsable de entrega</label
						><select id="delivery_responsible_id" name="delivery_responsible_id" class="input"
							>{#each data.organizations as o (o.id)}<option value={o.id}>{o.name}</option
								>{/each}</select
						>
					</div>
					<Field label="Países de entrega" name="delivery_countries" value="UY" />
					<Field
						label="Plazo de entrega (días)"
						name="delivery_deadline_days"
						type="number"
						value="30"
					/>
					<div class="sm:col-span-2">
						<Field
							label="Lugar de entrega"
							name="delivery_location_description"
							value="Montevideo"
						/>
					</div>
					<Field label="URL de imagen (opcional)" name="image_url" />
					<div class="sm:col-span-2"><button class="btn-secondary">Agregar</button></div>
				</form>
			</details>
		{/if}
	</div>

	<div class="card">
		<h3 class="text-xl">Documentos</h3>
		<ul class="mt-4 space-y-1 text-sm">
			{#each data.documents as d (d.id)}<li>
					{d.type} · {d.filename}
					<span class="text-xs text-fg-muted"
						>{d.sha.slice(0, 12)}…{d.expiresAt
							? ` · vence ${formatDateTime(d.expiresAt)}`
							: ''}</span
					>
				</li>{:else}<li class="text-fg-muted">Sin documentos.</li>{/each}
		</ul>
		<form
			method="POST"
			action="?/document"
			enctype="multipart/form-data"
			use:enhance
			class="mt-4 grid gap-3 sm:grid-cols-2"
		>
			<div class="flex flex-col gap-1.5">
				<label for="document_type" class="text-sm font-medium">Tipo</label><select
					id="document_type"
					name="document_type"
					class="input"
					>{#each data.documentTypes as t (t)}<option value={t}>{t}</option>{/each}</select
				>
			</div>
			<Field label="Vence (opcional)" name="expires_at" type="date" />
			<div class="sm:col-span-2">
				<Field
					label="Archivo"
					name="file"
					type="file"
					accept="application/pdf,image/jpeg,image/png"
					required
				/>
			</div>
			<div><button class="btn-secondary">Subir</button></div>
		</form>
	</div>

	<div class="card">
		<h3 class="text-xl">Regla del sorteo</h3>
		<ul class="mt-4 space-y-2 text-sm">
			{#each data.rules as rule (rule.id)}<li>
					v{rule.version} · {rule.source} · {rule.method}
					{#if rule.active}<span class="badge badge-gold">activa</span>{/if}<br /><span
						class="text-xs text-fg-muted">Política: {rule.policy}</span
					>
				</li>{:else}<li class="text-fg-muted">Sin reglas.</li>{/each}
		</ul>
		{#if editable}
			<details class="mt-4">
				<summary class="cursor-pointer text-sm text-accent-text">Nueva versión de la regla</summary>
				<form method="POST" action="?/rule" use:enhance class="mt-4 grid gap-3 sm:grid-cols-2">
					<div class="flex flex-col gap-1.5">
						<label for="official_source_type" class="text-sm font-medium">Fuente</label><select
							id="official_source_type"
							name="official_source_type"
							class="input"
							><option value="dnlq_lottery">Lotería Nacional (DNLQ)</option><option
								value="dnlq_quiniela">Quiniela (DNLQ)</option
							><option value="other_authorized">Otra autorizada</option></select
						>
					</div>
					<Field label="Nombre de la fuente" name="official_source_name" value="Lotería Nacional" />
					<Field
						label="URL oficial"
						name="official_source_url"
						value="https://www.loteria.gub.uy"
					/>
					<Field label="Identificador del sorteo" name="draw_identifier" required />
					<div class="flex flex-col gap-1.5">
						<label for="matching_method" class="text-sm font-medium">Coincidencia</label><select
							id="matching_method"
							name="matching_method"
							class="input"
							><option value="last_n_digits">Últimas N cifras</option><option value="exact"
								>Exacta</option
							></select
						>
					</div>
					<Field label="Cifras" name="digits" type="number" value={String(r.ticketDigits)} />
					<div class="sm:col-span-2">
						<Field
							label="Política si el número no se vendió"
							name="unsold_winning_number_policy"
							value="Se usa el segundo premio de la Lotería Nacional."
						/>
					</div>
					<div><button class="btn-secondary">Crear versión</button></div>
				</form>
			</details>
		{/if}
	</div>
</section>

{#if editable}
	<form method="POST" action="?/publish" use:enhance class="card mt-6 grid gap-3 sm:grid-cols-3">
		<h3 class="text-xl sm:col-span-3">Publicar (cumplimiento)</h3>
		<div class="flex flex-col gap-1.5">
			<label for="legal_terms_document_id" class="text-sm font-medium">Términos</label><select
				id="legal_terms_document_id"
				name="legal_terms_document_id"
				class="input"
				>{#each docsOf('terms_and_conditions') as d (d.id)}<option value={d.id}>{d.filename}</option
					>{/each}</select
			>
		</div>
		<div class="flex flex-col gap-1.5">
			<label for="regulatory_document_id" class="text-sm font-medium">Autorización</label><select
				id="regulatory_document_id"
				name="regulatory_document_id"
				class="input"
				>{#each docsOf('authorization') as d (d.id)}<option value={d.id}>{d.filename}</option
					>{/each}</select
			>
		</div>
		<div class="flex flex-col gap-1.5">
			<label for="draw_rule_id" class="text-sm font-medium">Regla</label><select
				id="draw_rule_id"
				name="draw_rule_id"
				class="input"
				>{#each data.rules as rule (rule.id)}<option value={rule.id}>v{rule.version}</option
					>{/each}</select
			>
		</div>
		{#each data.prizes as p (p.id)}<input type="hidden" name="prize_ids" value={p.id} />{/each}
		<div class="sm:col-span-3"><button class="btn-primary">Publicar rifa</button></div>
	</form>
{/if}

{#if ['awaiting_official_result', 'result_validated', 'awarded', 'fulfilment_in_progress', 'closed'].includes(r.status)}
	<section class="card mt-6">
		<h3 class="text-xl">Resultado oficial y adjudicación</h3>
		{#if !data.result}
			<form
				method="POST"
				action="?/ingest"
				enctype="multipart/form-data"
				use:enhance
				class="mt-4 grid gap-3 sm:grid-cols-3"
			>
				<Field label="Número ganador oficial" name="raw_value" required />
				<Field
					label="URL de la fuente"
					name="source_url"
					value="https://www.loteria.gub.uy"
					required
				/>
				<Field
					label="Evidencia (PDF o captura)"
					name="evidence"
					type="file"
					accept="application/pdf,image/png,image/jpeg,text/html"
					required
				/>
				<div><button class="btn-primary">Cargar resultado</button></div>
			</form>
		{:else}
			<p class="mt-4">
				Resultado: <strong class="font-display text-2xl">{data.result.raw}</strong> ({data.result
					.normalized}) {#if data.result.validated}<span class="badge badge-gold">validado</span
					>{:else}<span class="badge">sin validar</span>{/if}
			</p>
			{#if data.evidence}<p class="text-xs break-all text-fg-muted">
					Evidencia {data.evidence.type} · SHA-256 {data.evidence.sha}
				</p>{/if}
			{#if !data.result.validated}
				{#if data.result.ingestedBy === data.actorId}<p class="mt-3 text-sm text-fg-muted">
						Lo cargaste vos: otra persona tiene que validarlo.
					</p>{:else}
					<form method="POST" action="?/validate" use:enhance class="mt-4 flex flex-wrap gap-2">
						<input
							class="input max-w-60"
							name="expected_normalized_value"
							placeholder="Número según la fuente"
							aria-label="Número a validar"
							required
						/><button class="btn-primary">Validar</button>
					</form>
				{/if}
			{/if}
		{/if}
		{#if r.status === 'result_validated'}
			<form method="POST" action="?/calculate" use:enhance class="mt-6 flex flex-wrap gap-2">
				<input
					class="input max-w-72"
					name="reason"
					placeholder="Motivo de recálculo (si corresponde)"
					aria-label="Motivo de recálculo"
				/><button class="btn-primary">Calcular ganador</button>
			</form>
		{/if}
		{#each data.awards as award (award.id)}
			<div class="mt-4 rounded-sm border border-line p-4">
				<p>
					{award.prize}: número
					<strong class="gold-foil font-display text-2xl">{award.ticket}</strong>
					<span class="badge">{award.status}</span>
				</p>
				<p class="text-xs break-all text-fg-muted">Adjudicación {award.sha}</p>
				{#if award.status === 'pending_review'}
					{#if award.calculatedBy === data.actorId}<p class="mt-2 text-sm text-fg-muted">
							La calculaste vos: otra persona tiene que revisarla.
						</p>{:else}
						<form method="POST" action="?/review" use:enhance class="mt-3 flex flex-wrap gap-2">
							<input type="hidden" name="award_id" value={award.id} />
							<input
								class="input max-w-60"
								name="reason"
								placeholder="Nota"
								aria-label="Nota de revisión"
							/>
							<button class="btn-primary" name="approve" value="true">Aprobar y anunciar</button>
							<button class="btn-secondary" name="approve" value="false">Rechazar</button>
						</form>
					{/if}
				{/if}
			</div>
		{/each}
	</section>
{/if}

{#if data.claims.length}
	<section class="card mt-6">
		<h3 class="text-xl">Premios y entregas</h3>
		{#each data.claims as c (c.awardId)}
			<div class="mt-4 rounded-sm border border-line p-4 text-sm">
				<p>{c.prize} · número {c.ticket} · <span class="badge">{c.awardStatus}</span></p>
				{#if c.fulfilment}
					<p class="mt-2 text-fg-muted">
						{c.fulfilment.recipient} · {c.fulfilment.address} ({c.fulfilment.country}) · {c
							.fulfilment.phone}
					</p>
					<p class="mt-1">
						Entrega: {c.fulfilment.status}{c.fulfilment.tracking
							? ` · ${c.fulfilment.carrier} ${c.fulfilment.tracking}`
							: ''} · comprobante {c.fulfilment.receiptVerified ? 'verificado' : 'pendiente'}
					</p>
					{#if c.fulfilment.status === 'claimed' && !c.fulfilment.receiptVerified}
						<form method="POST" action="?/receipt" use:enhance class="mt-3 flex flex-wrap gap-2">
							<input type="hidden" name="award_id" value={c.awardId} /><input
								class="input max-w-72"
								name="receipt_reference"
								placeholder="Referencia del comprobante original"
								aria-label="Referencia del comprobante"
								required
							/><button class="btn-secondary">Verificar comprobante</button>
						</form>
					{/if}
					{#if c.fulfilment.status === 'claimed' && c.fulfilment.receiptVerified}
						<form
							method="POST"
							action="?/dispatch"
							enctype="multipart/form-data"
							use:enhance
							class="mt-3 grid gap-2 sm:grid-cols-4"
						>
							<input type="hidden" name="award_id" value={c.awardId} /><input
								class="input"
								name="carrier_name"
								value="Correo Uruguayo"
								aria-label="Transportista"
							/><input
								class="input"
								name="tracking_number"
								placeholder="Seguimiento"
								aria-label="Número de seguimiento"
								required
							/><input
								type="file"
								name="customs_document"
								aria-label="Documento aduanero (envíos internacionales)"
							/><button class="btn-secondary">Despachar</button>
						</form>
					{/if}
					{#if c.fulfilment.status === 'dispatched'}
						<form
							method="POST"
							action="?/deliver"
							enctype="multipart/form-data"
							use:enhance
							class="mt-3 flex flex-wrap gap-2"
						>
							<input type="hidden" name="award_id" value={c.awardId} /><input
								type="file"
								name="proof_of_delivery"
								aria-label="Constancia de entrega"
								required
							/><button class="btn-secondary">Confirmar entrega</button>
						</form>
					{/if}
				{/if}
				{#if ['announced', 'claimed'].includes(c.awardStatus) && (!c.fulfilment || c.fulfilment.status === 'claimed')}
					<form method="POST" action="?/forfeit" use:enhance class="mt-3 flex flex-wrap gap-2">
						<input type="hidden" name="award_id" value={c.awardId} /><input
							class="input max-w-72"
							name="reason"
							placeholder="Motivo (sin comprobante, pago huérfano...)"
							aria-label="Motivo de pérdida"
							required
						/><button class="btn-secondary">Declarar perdido</button>
					</form>
				{/if}
			</div>
		{/each}
	</section>
{/if}
