/**
 * Decides how much of the hero scene a device can afford.
 * Pure function over plain signals so it can be unit tested without a browser.
 */

export const PARTICLE_LIMITS = {
	desktop: { coins: 80, bills: 35 },
	mobile: { coins: 25, bills: 15 }
} as const;

const MAX_DPR = { desktop: 1.5, mobile: 1 } as const;
const MOBILE_BREAKPOINT = 768;

export type QualityTier = 'desktop' | 'mobile' | 'low';

export interface QualityProfile {
	tier: QualityTier;
	coins: number;
	bills: number;
	dpr: number;
	/** Cars and watches behind the rain. */
	decor: boolean;
	antialias: boolean;
	/** Radial segments of the coin cylinder. */
	coinSegments: number;
}

export interface DeviceSignals {
	viewportWidth: number;
	coarsePointer: boolean;
	devicePixelRatio: number;
	hardwareConcurrency?: number;
	deviceMemory?: number;
	saveData?: boolean;
}

function isWeak(s: DeviceSignals): boolean {
	if (s.saveData) return true;
	if (s.hardwareConcurrency !== undefined && s.hardwareConcurrency <= 4) return true;
	if (s.deviceMemory !== undefined && s.deviceMemory <= 4) return true;
	return false;
}

export function resolveQuality(s: DeviceSignals): QualityProfile {
	const mobile = s.viewportWidth < MOBILE_BREAKPOINT || (s.coarsePointer && s.viewportWidth < 1024);
	const base = mobile ? PARTICLE_LIMITS.mobile : PARTICLE_LIMITS.desktop;
	const dpr = Math.min(s.devicePixelRatio || 1, mobile ? MAX_DPR.mobile : MAX_DPR.desktop);

	const profile: QualityProfile = {
		tier: mobile ? 'mobile' : 'desktop',
		coins: base.coins,
		bills: base.bills,
		dpr,
		decor: true,
		antialias: !mobile,
		coinSegments: mobile ? 20 : 32
	};

	return isWeak(s) ? degradeProfile(profile) : profile;
}

/** Used both for weak hardware and when the runtime FPS monitor detects jank. */
export function degradeProfile(profile: QualityProfile): QualityProfile {
	return {
		...profile,
		tier: 'low',
		coins: Math.round(profile.coins * 0.5),
		bills: Math.round(profile.bills * 0.5),
		dpr: Math.min(profile.dpr, 1),
		decor: false,
		antialias: false,
		coinSegments: Math.min(profile.coinSegments, 20)
	};
}

/** Browser-only: reads the signals `resolveQuality` needs. */
export function readDeviceSignals(): DeviceSignals {
	const nav = navigator as Navigator & {
		deviceMemory?: number;
		connection?: { saveData?: boolean };
	};
	return {
		viewportWidth: window.innerWidth,
		coarsePointer: window.matchMedia('(pointer: coarse)').matches,
		devicePixelRatio: window.devicePixelRatio,
		hardwareConcurrency: nav.hardwareConcurrency,
		deviceMemory: nav.deviceMemory,
		saveData: nav.connection?.saveData
	};
}
