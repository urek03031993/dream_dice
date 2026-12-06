import type { Actions, PageServerLoad } from './$types';
import { z } from 'zod';
import { action, formFile, formObject, parse, requireMfa } from '$lib/server/http/api';
import {
	awardReviewSchema,
	closeSalesSchema,
	dispatchSchema,
	drawRuleSchema,
	prizeSchema,
	publishSchema,
	validateResultSchema
} from '$lib/server/http/schemas';
import {
	addDrawRule,
	addPrize,
	cancelRaffle,
	closeRaffleSales,
	getRaffle,
	openRaffleSales,
	publishRaffle,
	raffleDetail,
	removePrize,
	uploadRaffleDocument
} from '$lib/server/domain/raffles/service';
import {
	calculateRaffleAward,
	ingestOfficialResult,
	resultsOverview,
	reviewRaffleAward,
	validateOfficialResult
} from '$lib/server/domain/official-results/service';
import {
	confirmPrizeDelivery,
	dispatchPrize,
	forfeitAward,
	fulfilmentsForRaffle,
	verifyPrizeReceipt
} from '$lib/server/domain/fulfilment/service';
import { listOrganizations } from '$lib/server/domain/organizations/service';
import { documentTypes } from '$lib/server/db/schema';
import { ValidationError } from '$lib/server/common/errors';

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export const load: PageServerLoad = async ({ locals, params }) => {
	const actor = requireMfa(locals);
	const detail = await raffleDetail(locals.db, actor, params.id);
	const [results, claims, orgs] = await Promise.all([
		resultsOverview(locals.db, params.id),
		fulfilmentsForRaffle(locals.db, actor, params.id),
		listOrganizations(locals.db)
	]);
	const r = detail.raffle;
	return {
		raffle: {
			...r,
			salesOpenAt: iso(r.salesOpenAt),
			salesCloseAt: iso(r.salesCloseAt),
			officialDrawAt: r.officialDrawAt.toISOString(),
			publishedAt: iso(r.publishedAt),
			salesClosedAt: iso(r.salesClosedAt),
			createdAt: iso(r.createdAt),
			updatedAt: iso(r.updatedAt)
		},
		prizes: detail.prizes.map((p) => ({
			id: p.id,
			position: p.position,
			title: p.title,
			value: p.marketValueAmount,
			currency: p.marketValueCurrency,
			status: p.status
		})),
		rules: detail.rules.map((rule) => ({
			id: rule.id,
			version: rule.version,
			source: rule.officialSourceName,
			method: rule.matchingMethod,
			policy: rule.unsoldWinningNumberPolicy,
			sha: rule.ruleSha256,
			active: rule.isActive
		})),
		documents: detail.documents.map((d) => ({
			id: d.id,
			type: d.documentType,
			filename: d.filename,
			sha: d.sha256,
			expiresAt: iso(d.expiresAt)
		})),
		summary: detail.summary,
		manifest: detail.manifest && {
			sha: detail.manifest.sha256,
			count: detail.manifest.ticketCount,
			generatedAt: detail.manifest.generatedAt.toISOString()
		},
		result: results.result && {
			raw: results.result.rawValue,
			normalized: results.result.normalizedValue,
			validated: results.result.isValidated,
			sha: results.result.resultSha256,
			ingestedBy: results.result.ingestedBy
		},
		evidence: results.evidence && {
			sha: results.evidence.sha256,
			url: results.evidence.sourceUrl,
			type: results.evidence.evidenceType
		},
		awards: results.awards.map(({ award, ticket, prize }) => ({
			id: award.id,
			status: award.status,
			ticket: ticket.number,
			prize: prize.title,
			sha: award.adjudicationSha256,
			calculatedBy: award.calculatedBy,
			deadline: award.claimDeadlineAt.toISOString()
		})),
		claims: claims.map(({ award, fulfilment, ticketNumber, prizeTitle }) => ({
			awardId: award.id,
			awardStatus: award.status,
			ticket: ticketNumber,
			prize: prizeTitle,
			fulfilment: fulfilment && {
				status: fulfilment.status,
				country: fulfilment.deliveryCountry,
				recipient: fulfilment.recipientName,
				address: fulfilment.deliveryAddress,
				phone: fulfilment.contactPhone,
				receiptVerified: !!fulfilment.receiptVerifiedAt,
				carrier: fulfilment.carrierName,
				tracking: fulfilment.trackingNumber
			}
		})),
		organizations: orgs.map((o) => ({ id: o.id, name: o.legalName })),
		documentTypes: [...documentTypes],
		actorId: actor.id
	};
};

const ok = (success: string) => ({ success });

export const actions: Actions = {
	prize: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const b = parse(prizeSchema, raw);
			await addPrize(locals.db, {
				actor,
				raffleId: params.id,
				position: b.position,
				title: b.title,
				description: b.description,
				brand: b.brand,
				model: b.model,
				serialNumber: b.serial_number,
				marketValueAmount: b.market_value_amount,
				marketValueCurrency: b.market_value_currency,
				valuationDate: b.valuation_date,
				ownerOrganizationId: b.owner_organization_id,
				deliveryResponsibleId: b.delivery_responsible_id,
				deliveryCountries: b.delivery_countries,
				deliveryLocationDescription: b.delivery_location_description,
				deliveryDeadlineDays: b.delivery_deadline_days,
				imageUrl: b.image_url
			});
			return ok('Premio agregado.');
		});
	},
	removePrize: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const prizeId = String((await request.formData()).get('prize_id'));
		return action(
			async () => (await removePrize(locals.db, { actor, prizeId }), ok('Premio quitado.'))
		);
	},
	rule: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const b = parse(drawRuleSchema, raw);
			const raffle = await getRaffle(locals.db, params.id);
			await addDrawRule(locals.db, {
				actor,
				raffleId: raffle.id,
				officialSourceType: b.official_source_type,
				officialSourceName: b.official_source_name,
				officialSourceUrl: b.official_source_url,
				drawIdentifier: b.draw_identifier,
				scheduledDrawAt: raffle.officialDrawAt,
				sourceField: b.source_field,
				matchingMethod: b.matching_method,
				ruleDefinition: { digits: b.digits ?? raffle.ticketDigits },
				unsoldWinningNumberPolicy: b.unsold_winning_number_policy
			});
			return ok('Regla del sorteo creada.');
		});
	},
	document: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const form = await request.formData();
		return action(async () => {
			const b = parse(
				z.object({
					document_type: z.enum(documentTypes),
					expires_at: z.coerce
						.date()
						.optional()
						.or(z.literal('').transform(() => undefined))
				}),
				formObject(form)
			);
			const file = await formFile(form, 'file');
			if (!file) throw new ValidationError('Adjuntá el archivo.');
			await uploadRaffleDocument(locals.db, {
				actor,
				raffleId: params.id,
				documentType: b.document_type,
				expiresAt: b.expires_at ?? null,
				...file
			});
			return ok('Documento subido.');
		});
	},
	publish: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const b = parse(publishSchema, raw);
			await publishRaffle(locals.db, {
				actor,
				raffleId: params.id,
				legalTermsDocumentId: b.legal_terms_document_id,
				regulatoryDocumentId: b.regulatory_document_id,
				drawRuleId: b.draw_rule_id,
				prizeIds: b.prize_ids
			});
			return ok('Rifa publicada.');
		});
	},
	open: async ({ locals, params }) => {
		const actor = requireMfa(locals);
		return action(
			async () => (
				await openRaffleSales(locals.db, { actor, raffleId: params.id }),
				ok('Ventas abiertas.')
			)
		);
	},
	close: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const b = parse(closeSalesSchema, raw);
			const r = await closeRaffleSales(locals.db, {
				actor,
				raffleId: params.id,
				closingReason: b.closing_reason
			});
			return ok(
				`Ventas cerradas: ${r.eligibleTicketCount} boletas en el manifiesto (${r.manifestSha256.slice(0, 12)}…).`
			);
		});
	},
	cancel: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const reason = String((await request.formData()).get('reason') ?? '');
		return action(
			async () => (
				await cancelRaffle(locals.db, { actor, raffleId: params.id, reason }),
				ok('Rifa cancelada.')
			)
		);
	},
	ingest: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const form = await request.formData();
		return action(async () => {
			const b = parse(
				z.object({ source_url: z.url(), raw_value: z.string().trim().min(1) }),
				formObject(form)
			);
			const evidence = await formFile(form, 'evidence');
			if (!evidence) throw new ValidationError('Adjuntá la evidencia oficial (PDF o captura).');
			await ingestOfficialResult(locals.db, {
				actor,
				raffleId: params.id,
				sourceUrl: b.source_url,
				rawValue: b.raw_value,
				evidence
			});
			return ok('Resultado cargado. Otra persona tiene que validarlo.');
		});
	},
	validate: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const b = parse(validateResultSchema, raw);
			await validateOfficialResult(locals.db, {
				actor,
				raffleId: params.id,
				expectedNormalizedValue: b.expected_normalized_value
			});
			return ok('Resultado validado.');
		});
	},
	calculate: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const reason = String((await request.formData()).get('reason') ?? '');
		return action(async () => {
			const award = await calculateRaffleAward(locals.db, {
				actor,
				raffleId: params.id,
				forceRecalculationReason: reason
			});
			return ok(
				`Adjudicación calculada (${award.adjudicationSha256.slice(0, 12)}…). Otra persona tiene que revisarla.`
			);
		});
	},
	review: async ({ request, locals, params }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const b = parse(awardReviewSchema, raw);
			await reviewRaffleAward(locals.db, {
				actor,
				raffleId: params.id,
				awardId: b.award_id,
				approve: b.approve,
				reviewNote: b.reason
			});
			return ok(b.approve ? 'Ganador anunciado.' : 'Adjudicación rechazada.');
		});
	},
	receipt: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			await verifyPrizeReceipt(locals.db, {
				actor,
				awardId: String(raw.award_id),
				receiptReference: String(raw.receipt_reference ?? '')
			});
			return ok('Comprobante verificado.');
		});
	},
	forfeit: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(
			async () => (
				await forfeitAward(locals.db, {
					actor,
					awardId: String(raw.award_id),
					reason: String(raw.reason ?? '')
				}),
				ok('Premio declarado perdido.')
			)
		);
	},
	dispatch: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const form = await request.formData();
		return action(async () => {
			const b = parse(dispatchSchema, formObject(form));
			await dispatchPrize(locals.db, {
				actor,
				awardId: String(form.get('award_id')),
				carrierName: b.carrier_name,
				trackingNumber: b.tracking_number,
				customsDocument: await formFile(form, 'customs_document')
			});
			return ok('Premio despachado.');
		});
	},
	deliver: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const form = await request.formData();
		return action(async () => {
			const proof = await formFile(form, 'proof_of_delivery');
			if (!proof) throw new ValidationError('Adjuntá la constancia de entrega.');
			await confirmPrizeDelivery(locals.db, {
				actor,
				awardId: String(form.get('award_id')),
				proofOfDelivery: proof
			});
			return ok('Entrega confirmada. La rifa queda cerrada.');
		});
	}
};
