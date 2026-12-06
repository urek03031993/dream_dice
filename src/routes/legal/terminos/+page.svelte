<script lang="ts">
	import AppShell from '$lib/components/app/AppShell.svelte';
</script>

<AppShell title="Términos y condiciones" eyebrow="Dream Dice">
	<div class="max-w-[70ch] space-y-8">
		<section>
			<h2 class="text-2xl">1. Organizador</h2>
			<p class="mt-2 text-fg-muted">
				Dream Dice organiza rifas benéficas autorizadas por la Dirección Nacional de Loterías y
				Quinielas (DNLQ). Este sitio es una demostración de portafolio: no se cobra dinero real.
			</p>
		</section>
		<section>
			<h2 class="text-2xl">2. Participantes</h2>
			<p class="mt-2 text-fg-muted">
				Pueden participar personas mayores de 18 años, residentes en Uruguay, con cuenta verificada
				(cédula de identidad) y que no estén autoexcluidas.
			</p>
		</section>
		<section>
			<h2 class="text-2xl">3. Compra</h2>
			<p class="mt-2 text-fg-muted">
				Cada número cuesta el precio publicado. Los números se reservan 15 minutos para pagos online
				y 48 horas para pagos en efectivo o transferencia. La boleta se emite solo cuando el pago
				está confirmado.
			</p>
		</section>
		<section>
			<h2 class="text-2xl">4. Sorteo</h2>
			<p class="mt-2 text-fg-muted">
				El ganador surge del resultado oficial de la Lotería Nacional indicado en la regla del
				sorteo, publicada antes de abrir las ventas. Al cerrar las ventas se congela la lista de
				números participantes con una huella SHA-256.
			</p>
		</section>
		<section>
			<h2 class="text-2xl">5. Número no vendido</h2>
			<p class="mt-2 text-fg-muted">
				Si el número sorteado no fue vendido se aplica la política publicada en la regla del sorteo
				(por ejemplo, el siguiente premio de la Lotería).
			</p>
		</section>
		<section>
			<h2 class="text-2xl">6. Premios</h2>
			<p class="mt-2 text-fg-muted">
				El ganador reclama el premio desde su cuenta dentro del plazo publicado y presenta el
				comprobante original del pago. Sin comprobante, o si el pago no puede conciliarse, el premio
				se pierde.
			</p>
		</section>
		<section>
			<h2 class="text-2xl">7. Reembolsos</h2>
			<p class="mt-2 text-fg-muted">
				Los reembolsos posteriores al cierre de ventas no retiran la boleta del sorteo; los revisa
				el área de cumplimiento.
			</p>
		</section>
	</div>
</AppShell>
