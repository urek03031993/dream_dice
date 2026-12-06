import type { Actions, PageServerLoad } from './$types';
import { requireMfa } from '$lib/server/http/api';
import { recentAuditEvents } from '$lib/server/domain/panel';
import { verifyAuditChain } from '$lib/server/domain/audit/service';
import { accountBalances, unbalancedTransactions } from '$lib/server/domain/ledger/service';

export const load: PageServerLoad = async ({ locals }) => {
	requireMfa(locals);
	return {
		events: (await recentAuditEvents(locals.db, 100)).map((e) => ({
			sequence: e.sequence,
			action: e.action,
			target: `${e.targetType}${e.targetId ? ':' + e.targetId.slice(0, 8) : ''}`,
			actorType: e.actorType,
			actor: e.actorUserId?.slice(0, 8) ?? '',
			at: e.occurredAt.toISOString(),
			hash: e.eventHash
		})),
		balances: await accountBalances(locals.db)
	};
};

export const actions: Actions = {
	chain: async ({ locals }) => {
		requireMfa(locals);
		const result = await verifyAuditChain(locals.db);
		return result.ok
			? { success: `Cadena de auditoría íntegra: ${result.checked} eventos verificados.` }
			: {
					message: `Cadena ROTA en la secuencia ${result.brokenAtSequence ?? 'cabecera'}: ${result.reason}.`
				};
	},
	ledger: async ({ locals }) => {
		requireMfa(locals);
		const problems = await unbalancedTransactions(locals.db);
		return problems.length
			? { message: `${problems.length} transacción(es) desbalanceadas.` }
			: { success: 'Libro contable balanceado: cada transacción suma cero.' };
	}
};
