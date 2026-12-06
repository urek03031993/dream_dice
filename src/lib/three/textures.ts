/**
 * Procedural textures drawn on a 2D canvas at runtime. Nothing is downloaded.
 *
 * Coins are gold bullion pieces (colour map + bump map for the relief).
 * Bills are stylised USD 100 notes, front and back. They are decorative props
 * at a few hundred pixels wide: recognisable layout and colours, no attempt at
 * real security detail, and the serials read "DD" so they are clearly not genuine.
 */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace } from 'three';
import { SCENE_COLORS } from './scene-config';

const SERIF = "'Cormorant Garamond Variable', Georgia, 'Times New Roman', serif";
const TAU = Math.PI * 2;

function canvas2d(width: number, height: number) {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	return { canvas, ctx: canvas.getContext('2d')! };
}

function colorTexture(canvas: HTMLCanvasElement): CanvasTexture {
	const texture = new CanvasTexture(canvas);
	texture.colorSpace = SRGBColorSpace;
	texture.anisotropy = 4;
	return texture;
}

/** Height data, not colour: must stay linear. */
function dataTexture(canvas: HTMLCanvasElement): CanvasTexture {
	const texture = new CanvasTexture(canvas);
	texture.colorSpace = NoColorSpace;
	texture.anisotropy = 4;
	return texture;
}

/* ------------------------------------------------------------------ coin */

/** Letters set on a circle, reading clockwise from the top. */
function circularText(
	ctx: CanvasRenderingContext2D,
	text: string,
	cx: number,
	cy: number,
	radius: number
) {
	const step = TAU / text.length;
	ctx.save();
	ctx.translate(cx, cy);
	ctx.rotate(-Math.PI / 2 - step * (text.length / 2) + step / 2);
	for (const char of text) {
		ctx.save();
		ctx.translate(0, -radius);
		ctx.fillText(char, 0, 0);
		ctx.restore();
		ctx.rotate(step);
	}
	ctx.restore();
}

/**
 * Draws the coin relief. `paint(level)` returns the fill for a relief level so
 * the same drawing produces the colour map and the height map.
 */
function drawCoinFace(
	ctx: CanvasRenderingContext2D,
	size: number,
	paint: (level: 'field' | 'raised' | 'high' | 'recess') => string | CanvasGradient
) {
	const c = size / 2;
	const r = c;

	ctx.fillStyle = paint('field');
	ctx.fillRect(0, 0, size, size);

	// Raised outer rim.
	ctx.fillStyle = paint('high');
	ctx.beginPath();
	ctx.arc(c, c, r, 0, TAU);
	ctx.arc(c, c, r * 0.9, 0, TAU, true);
	ctx.fill();

	// Beaded ring.
	ctx.fillStyle = paint('raised');
	const beads = 72;
	for (let i = 0; i < beads; i++) {
		const a = (i / beads) * TAU;
		ctx.beginPath();
		ctx.arc(c + Math.cos(a) * r * 0.845, c + Math.sin(a) * r * 0.845, r * 0.018, 0, TAU);
		ctx.fill();
	}

	// Legend around the field.
	ctx.fillStyle = paint('raised');
	ctx.font = `700 ${Math.round(size * 0.075)}px ${SERIF}`;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	circularText(ctx, 'DREAM DICE · ORO FINO 999.9 · ', c, c, r * 0.71);

	// Centre: the brand die in relief, pips recessed.
	const d = r * 0.62;
	const x0 = c - d / 2;
	const y0 = c - d / 2 - r * 0.02;
	ctx.fillStyle = paint('high');
	ctx.beginPath();
	ctx.roundRect(x0, y0, d, d, d * 0.14);
	ctx.fill();

	ctx.fillStyle = paint('recess');
	const pip = d * 0.1;
	for (const [px, py] of [
		[0.25, 0.25],
		[0.75, 0.25],
		[0.5, 0.5],
		[0.25, 0.75],
		[0.75, 0.75]
	]) {
		ctx.beginPath();
		ctx.arc(x0 + d * px, y0 + d * py, pip, 0, TAU);
		ctx.fill();
	}
}

/** Gold coin face: colour map and bump map drawn from the same relief. */
export function createCoinFaceTextures(size = 256) {
	const color = canvas2d(size, size);
	const c = size / 2;

	// Polished gold, light from the top-left like the scene key light.
	const field = color.ctx.createRadialGradient(c * 0.62, c * 0.55, size * 0.04, c, c, c);
	field.addColorStop(0, SCENE_COLORS.goldLight);
	field.addColorStop(0.5, SCENE_COLORS.gold);
	field.addColorStop(1, SCENE_COLORS.goldDeep);
	const raised = color.ctx.createLinearGradient(0, 0, size, size);
	raised.addColorStop(0, '#fff6d2');
	raised.addColorStop(0.55, '#f6cd63');
	raised.addColorStop(1, '#c48e24');

	drawCoinFace(color.ctx, size, (level) =>
		level === 'field' ? field : level === 'recess' ? SCENE_COLORS.goldDeep : raised
	);

	const height = canvas2d(size, size);
	const levels = { recess: '#202020', field: '#5a5a5a', raised: '#c8c8c8', high: '#f0f0f0' };
	drawCoinFace(height.ctx, size, (level) => levels[level]);
	// Soften the steps so the relief catches light on its edges instead of aliasing.
	height.ctx.filter = 'blur(1px)';
	height.ctx.drawImage(height.canvas, 0, 0);

	return { map: colorTexture(color.canvas), bump: dataTexture(height.canvas) };
}

/** Reeded coin edge: vertical ridges, tiled around the cylinder side. */
export function createReededEdgeBump(): CanvasTexture {
	const { canvas, ctx } = canvas2d(64, 4);
	const ridge = ctx.createLinearGradient(0, 0, 4, 0);
	ridge.addColorStop(0, '#000');
	ridge.addColorStop(0.5, '#fff');
	ridge.addColorStop(1, '#000');
	ctx.fillStyle = ridge;
	for (let x = 0; x < 64; x += 4) {
		// The gradient lives in user space, so translating repeats the ridge.
		ctx.setTransform(1, 0, 0, 1, x, 0);
		ctx.fillRect(0, 0, 4, 4);
	}
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	const texture = dataTexture(canvas);
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.repeat.set(10, 1);
	return texture;
}

/* ------------------------------------------------------------------ bill */

const BILL_W = 1024;
const BILL_H = 436;

function paper(ctx: CanvasRenderingContext2D) {
	const g = ctx.createLinearGradient(0, 0, BILL_W, BILL_H);
	g.addColorStop(0, '#e3e6d6');
	g.addColorStop(0.5, SCENE_COLORS.billPaper);
	g.addColorStop(1, '#d4d9c6');
	ctx.fillStyle = g;
	ctx.fillRect(0, 0, BILL_W, BILL_H);

	// Faint peach and blue wash, like the background print of the current series.
	const wash = ctx.createRadialGradient(
		BILL_W * 0.7,
		BILL_H * 0.5,
		10,
		BILL_W * 0.7,
		BILL_H * 0.5,
		BILL_W * 0.45
	);
	wash.addColorStop(0, 'rgba(232, 196, 160, 0.35)');
	wash.addColorStop(1, 'rgba(232, 196, 160, 0)');
	ctx.fillStyle = wash;
	ctx.fillRect(0, 0, BILL_W, BILL_H);

	// Fine-line background print.
	ctx.strokeStyle = 'rgba(47, 74, 58, 0.12)';
	ctx.lineWidth = 1;
	for (let band = 0; band < 22; band++) {
		ctx.beginPath();
		for (let x = 0; x <= BILL_W; x += 6) {
			const y = BILL_H / 2 + Math.sin(x / 34 + band * 0.42) * BILL_H * 0.4 * Math.cos(band * 0.17);
			if (x === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.stroke();
	}
}

function frame(ctx: CanvasRenderingContext2D) {
	const i = BILL_H * 0.045;
	ctx.strokeStyle = SCENE_COLORS.billInk;
	ctx.lineWidth = BILL_H * 0.03;
	ctx.strokeRect(i, i, BILL_W - i * 2, BILL_H - i * 2);
	ctx.lineWidth = 1.5;
	ctx.strokeRect(i * 2, i * 2, BILL_W - i * 4, BILL_H - i * 4);

	// Lattice in the border band.
	ctx.strokeStyle = 'rgba(47, 74, 58, 0.45)';
	ctx.lineWidth = 1;
	for (let x = i; x < BILL_W - i; x += 9) {
		ctx.beginPath();
		ctx.moveTo(x, i);
		ctx.lineTo(x + 9, i * 2);
		ctx.moveTo(x, BILL_H - i);
		ctx.lineTo(x + 9, BILL_H - i * 2);
		ctx.stroke();
	}
}

function text(
	ctx: CanvasRenderingContext2D,
	value: string,
	x: number,
	y: number,
	size: number,
	options: { weight?: number; color?: string | CanvasGradient; align?: CanvasTextAlign } = {}
) {
	ctx.fillStyle = options.color ?? SCENE_COLORS.billInk;
	ctx.font = `${options.weight ?? 700} ${Math.round(size)}px ${SERIF}`;
	ctx.textAlign = options.align ?? 'center';
	ctx.textBaseline = 'middle';
	ctx.fillText(value, x, y);
}

function seal(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
	ctx.strokeStyle = color;
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.arc(x, y, r, 0, TAU);
	ctx.stroke();
	ctx.lineWidth = 1;
	for (let k = 0; k < 40; k++) {
		const a = (k / 40) * TAU;
		ctx.beginPath();
		ctx.moveTo(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55);
		ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
		ctx.stroke();
	}
	ctx.beginPath();
	ctx.arc(x, y, r * 0.5, 0, TAU);
	ctx.stroke();
}

/** Copper-to-green colour-shift "100", as on the current note. */
function shiftInk(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
	const g = ctx.createLinearGradient(x0, y0, x1, y1);
	g.addColorStop(0, '#d38a46');
	g.addColorStop(0.5, SCENE_COLORS.billCopper);
	g.addColorStop(1, '#4f6b43');
	return g;
}

function drawBillFront(ctx: CanvasRenderingContext2D) {
	paper(ctx);
	frame(ctx);

	// Portrait oval, right of centre, with a stylised engraved bust.
	const px = BILL_W * 0.6;
	const py = BILL_H * 0.5;
	const rx = BILL_H * 0.27;
	const ry = BILL_H * 0.33;
	ctx.save();
	ctx.beginPath();
	ctx.ellipse(px, py, rx, ry, 0, 0, TAU);
	ctx.clip();
	const bg = ctx.createRadialGradient(px, py - ry * 0.3, 4, px, py, ry * 1.1);
	bg.addColorStop(0, '#eef0e4');
	bg.addColorStop(1, '#bfc8b0');
	ctx.fillStyle = bg;
	ctx.fillRect(px - rx, py - ry, rx * 2, ry * 2);
	// Hatching gives the engraved look.
	ctx.strokeStyle = 'rgba(47, 74, 58, 0.18)';
	for (let y = py - ry; y < py + ry; y += 4) {
		ctx.beginPath();
		ctx.moveTo(px - rx, y);
		ctx.lineTo(px + rx, y);
		ctx.stroke();
	}
	ctx.fillStyle = 'rgba(39, 58, 46, 0.85)';
	ctx.beginPath(); // shoulders
	ctx.ellipse(px, py + ry * 0.95, rx * 0.95, ry * 0.55, 0, 0, TAU);
	ctx.fill();
	ctx.beginPath(); // head
	ctx.ellipse(px, py - ry * 0.12, rx * 0.4, ry * 0.42, 0, 0, TAU);
	ctx.fill();
	ctx.fillStyle = 'rgba(214, 220, 200, 0.5)'; // collar highlight
	ctx.beginPath();
	ctx.moveTo(px - rx * 0.18, py + ry * 0.35);
	ctx.lineTo(px, py + ry * 0.62);
	ctx.lineTo(px + rx * 0.18, py + ry * 0.35);
	ctx.fill();
	ctx.restore();
	ctx.strokeStyle = SCENE_COLORS.billInk;
	ctx.lineWidth = 3;
	ctx.beginPath();
	ctx.ellipse(px, py, rx, ry, 0, 0, TAU);
	ctx.stroke();

	// Blue security ribbon woven through the paper, left of the portrait.
	const ribbonX = BILL_W * 0.43;
	const ribbonW = BILL_W * 0.03;
	ctx.fillStyle = SCENE_COLORS.billRibbon;
	ctx.fillRect(ribbonX, 0, ribbonW, BILL_H);
	const ribbonPrint = 'rgba(214, 228, 245, 0.85)';
	for (let y = 14; y < BILL_H; y += 34) {
		text(ctx, '100', ribbonX + ribbonW / 2, y, ribbonW * 0.62, { color: ribbonPrint });
		ctx.fillStyle = ribbonPrint;
		ctx.beginPath(); // bell
		ctx.arc(ribbonX + ribbonW / 2, y + 16, ribbonW * 0.2, Math.PI, 0);
		ctx.fill();
	}

	// Copper inkwell with the bell inside, right of the portrait.
	const ix = BILL_W * 0.79;
	const iy = BILL_H * 0.45;
	const inkwell = ctx.createLinearGradient(ix - 30, iy - 40, ix + 30, iy + 40);
	inkwell.addColorStop(0, '#d9914e');
	inkwell.addColorStop(1, '#7f4520');
	ctx.fillStyle = inkwell;
	ctx.beginPath();
	ctx.roundRect(ix - 34, iy - 26, 68, 62, 10);
	ctx.fill();
	ctx.beginPath();
	ctx.ellipse(ix, iy - 28, 24, 8, 0, 0, TAU);
	ctx.fill();
	ctx.fillStyle = 'rgba(255, 220, 170, 0.75)';
	ctx.beginPath();
	ctx.moveTo(ix - 12, iy + 22);
	ctx.quadraticCurveTo(ix - 12, iy - 8, ix, iy - 10);
	ctx.quadraticCurveTo(ix + 12, iy - 8, ix + 12, iy + 22);
	ctx.closePath();
	ctx.fill();

	// Seals.
	seal(ctx, BILL_W * 0.25, BILL_H * 0.52, BILL_H * 0.12, '#1d1f1c');
	seal(ctx, BILL_W * 0.79, BILL_H * 0.84, BILL_H * 0.07, '#2e6b47');

	// Lettering.
	text(ctx, 'THE UNITED STATES OF AMERICA', BILL_W * 0.47, BILL_H * 0.14, BILL_H * 0.07);
	text(ctx, 'FEDERAL RESERVE NOTE', BILL_W * 0.22, BILL_H * 0.25, BILL_H * 0.045);
	text(ctx, 'ONE HUNDRED DOLLARS', BILL_W * 0.6, BILL_H * 0.9, BILL_H * 0.055);
	text(ctx, 'DD 07122026 R', BILL_W * 0.2, BILL_H * 0.8, BILL_H * 0.045, {
		weight: 600,
		color: '#2e6b47'
	});

	// Denomination: corners in ink, the big one in colour-shifting copper.
	text(ctx, '100', BILL_W * 0.1, BILL_H * 0.17, BILL_H * 0.14);
	text(ctx, '100', BILL_W * 0.1, BILL_H * 0.84, BILL_H * 0.12);
	text(ctx, '100', BILL_W * 0.91, BILL_H * 0.17, BILL_H * 0.12);
	text(ctx, '100', BILL_W * 0.885, BILL_H * 0.72, BILL_H * 0.24, {
		color: shiftInk(ctx, BILL_W * 0.8, BILL_H * 0.6, BILL_W * 0.97, BILL_H * 0.85)
	});
}

function drawBillBack(ctx: CanvasRenderingContext2D) {
	paper(ctx);
	frame(ctx);

	// Independence Hall, engraved in green: wings, central block, tower and clock.
	const cx = BILL_W * 0.5;
	const base = BILL_H * 0.74;
	ctx.fillStyle = 'rgba(47, 74, 58, 0.82)';
	ctx.fillRect(cx - 230, base - 70, 460, 70); // wings
	ctx.fillRect(cx - 95, base - 130, 190, 130); // main block
	ctx.beginPath(); // roof
	ctx.moveTo(cx - 105, base - 130);
	ctx.lineTo(cx, base - 160);
	ctx.lineTo(cx + 105, base - 130);
	ctx.fill();
	ctx.fillRect(cx - 34, base - 230, 68, 100); // tower
	ctx.fillRect(cx - 24, base - 270, 48, 40);
	ctx.beginPath(); // spire
	ctx.moveTo(cx - 24, base - 270);
	ctx.lineTo(cx, base - 320);
	ctx.lineTo(cx + 24, base - 270);
	ctx.fill();

	// Windows and clock face in paper colour.
	ctx.fillStyle = SCENE_COLORS.billPaper;
	for (let k = -4; k <= 4; k++) {
		if (Math.abs(k) <= 1) continue;
		ctx.fillRect(cx + k * 48 - 8, base - 52, 16, 26);
	}
	for (let k = -1; k <= 1; k++) {
		ctx.fillRect(cx + k * 52 - 9, base - 108, 18, 30);
		ctx.fillRect(cx + k * 52 - 9, base - 56, 18, 34);
	}
	ctx.beginPath();
	ctx.arc(cx, base - 190, 16, 0, TAU);
	ctx.fill();
	ctx.strokeStyle = SCENE_COLORS.billInk;
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.moveTo(cx, base - 190);
	ctx.lineTo(cx, base - 202);
	ctx.moveTo(cx, base - 190);
	ctx.lineTo(cx + 8, base - 186);
	ctx.stroke();

	// Ground line.
	ctx.fillStyle = SCENE_COLORS.billInk;
	ctx.fillRect(cx - 260, base, 520, 4);

	text(ctx, 'THE UNITED STATES OF AMERICA', cx, BILL_H * 0.12, BILL_H * 0.06);
	text(ctx, 'IN GOD WE TRUST', cx, BILL_H * 0.22, BILL_H * 0.05);
	text(ctx, 'ONE HUNDRED DOLLARS', cx, BILL_H * 0.88, BILL_H * 0.07);

	text(ctx, '100', BILL_W * 0.1, BILL_H * 0.17, BILL_H * 0.13);
	text(ctx, '100', BILL_W * 0.9, BILL_H * 0.84, BILL_H * 0.13);
	text(ctx, '100', BILL_W * 0.86, BILL_H * 0.32, BILL_H * 0.28, {
		color: shiftInk(ctx, BILL_W * 0.78, BILL_H * 0.2, BILL_W * 0.95, BILL_H * 0.45)
	});
	text(ctx, '100', BILL_W * 0.13, BILL_H * 0.66, BILL_H * 0.24, {
		color: 'rgba(47, 74, 58, 0.6)'
	});
}

/** USD 100 note, both faces. Same size so they share one UV layout. */
export function createBillTextures() {
	const front = canvas2d(BILL_W, BILL_H);
	drawBillFront(front.ctx);
	const back = canvas2d(BILL_W, BILL_H);
	drawBillBack(back.ctx);
	return { front: colorTexture(front.canvas), back: colorTexture(back.canvas) };
}
