// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Floating placement for the color picker's popover and tooltips. Upstream
// uses Base UI's Popover and Tooltip, whose Positioner wraps Floating UI with
// offset, flip (side and alignment), shift with a limit, and size. This is a
// small dependency-free equivalent for the left-to-right, viewport-bounded case.

export type Side = 'top' | 'bottom' | 'left' | 'right';
export type Align = 'start' | 'center' | 'end';

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface Size {
	width: number;
	height: number;
}

export interface PositionOptions {
	/** Side of the anchor to place on. Base UI default: `'bottom'`. */
	side?: Side;
	/** Alignment along that side. Base UI default: `'center'`. */
	align?: Align;
	/** Gap between anchor and popup in px. Base UI default: `0`. */
	sideOffset?: number;
	/** Shift along the alignment axis, inward for `end`. Base UI default: `0`. */
	alignOffset?: number;
	/** Space kept from the viewport edges in px. Base UI default: `5`. */
	collisionPadding?: number;
}

export interface Position {
	x: number;
	y: number;
	side: Side;
	align: Align;
	/** Width left inside the collision padding (Base UI's `--available-width`). */
	availableWidth: number;
	/** Height left on the chosen side (Base UI's `--available-height`). */
	availableHeight: number;
}

const OPPOSITE_SIDE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
const OPPOSITE_ALIGN: Record<Align, Align> = { start: 'end', center: 'center', end: 'start' };

interface Candidate {
	side: Side;
	align: Align;
	x: number;
	y: number;
	mainOverflow: number;
	crossOverflow: number;
}

function place(
	anchor: Rect,
	floating: Size,
	boundary: Size,
	side: Side,
	align: Align,
	sideOffset: number,
	alignOffset: number,
	padding: number
): Candidate {
	const vertical = side === 'top' || side === 'bottom';
	// Main axis: distance from the anchor along the side.
	let x = 0;
	let y = 0;
	if (side === 'bottom') y = anchor.y + anchor.height + sideOffset;
	else if (side === 'top') y = anchor.y - sideOffset - floating.height;
	else if (side === 'right') x = anchor.x + anchor.width + sideOffset;
	else x = anchor.x - sideOffset - floating.width;

	// Alignment axis, with Floating UI's alignmentAxis sign: inward for `end`.
	const anchorStart = vertical ? anchor.x : anchor.y;
	const anchorLength = vertical ? anchor.width : anchor.height;
	const length = vertical ? floating.width : floating.height;
	let cross: number;
	if (align === 'start') cross = anchorStart + alignOffset;
	else if (align === 'end') cross = anchorStart + anchorLength - length - alignOffset;
	else cross = anchorStart + (anchorLength - length) / 2 + alignOffset;
	if (vertical) x = cross;
	else y = cross;

	const limit = vertical ? boundary.height : boundary.width;
	const main = vertical ? y : x;
	const mainLength = vertical ? floating.height : floating.width;
	const mainOverflow =
		side === 'bottom' || side === 'right'
			? Math.max(0, main + mainLength - (limit - padding))
			: Math.max(0, padding - main);
	const crossLimit = vertical ? boundary.width : boundary.height;
	const crossOverflow =
		Math.max(0, padding - cross) + Math.max(0, cross + length - (crossLimit - padding));
	return { side, align, x, y, mainOverflow, crossOverflow };
}

/**
 * Positions a floating element of `floating` size against `anchor`, both in
 * viewport coordinates, inside a `boundary` viewport. Like Base UI's default
 * collision avoidance it flips to the opposite side and swaps start/end when
 * they fit better, then shifts along the alignment axis without detaching
 * from the anchor.
 */
export function computePosition(
	anchor: Rect,
	floating: Size,
	boundary: Size,
	options: PositionOptions = {}
): Position {
	const {
		side = 'bottom',
		align = 'center',
		sideOffset = 0,
		alignOffset = 0,
		collisionPadding: padding = 5
	} = options;

	// Floating UI's flip order: requested, alignment swapped, side flipped, both.
	const placements: Array<[Side, Align]> = [[side, align]];
	if (align !== 'center') placements.push([side, OPPOSITE_ALIGN[align]]);
	placements.push([OPPOSITE_SIDE[side], align]);
	if (align !== 'center') placements.push([OPPOSITE_SIDE[side], OPPOSITE_ALIGN[align]]);
	const candidates = placements.map(([s, a]) =>
		place(anchor, floating, boundary, s, a, sideOffset, alignOffset, padding)
	);

	// First placement that fits; otherwise the best fit (least total overflow).
	// Center alignment cannot flip, so its cross overflow is left to the shift.
	const fits = (c: Candidate) => c.mainOverflow === 0 && (c.align === 'center' || c.crossOverflow === 0);
	const chosen =
		candidates.find(fits) ??
		candidates.reduce((best, c) =>
			c.mainOverflow + c.crossOverflow < best.mainOverflow + best.crossOverflow ? c : best
		);

	// Shift along the alignment axis into the padded viewport, limited so the
	// popup never leaves its anchor (Floating UI's limitShift).
	const vertical = chosen.side === 'top' || chosen.side === 'bottom';
	let { x, y } = chosen;
	if (vertical) {
		x = Math.min(Math.max(x, padding), boundary.width - floating.width - padding);
		x = Math.min(Math.max(x, anchor.x - floating.width), anchor.x + anchor.width);
	} else {
		y = Math.min(Math.max(y, padding), boundary.height - floating.height - padding);
		y = Math.min(Math.max(y, anchor.y - floating.height), anchor.y + anchor.height);
	}

	let availableHeight: number;
	let availableWidth: number;
	if (vertical) {
		availableWidth = boundary.width - padding * 2;
		availableHeight =
			chosen.side === 'bottom'
				? boundary.height - padding - (anchor.y + anchor.height + sideOffset)
				: anchor.y - sideOffset - padding;
	} else {
		availableHeight = boundary.height - padding * 2;
		availableWidth =
			chosen.side === 'right'
				? boundary.width - padding - (anchor.x + anchor.width + sideOffset)
				: anchor.x - sideOffset - padding;
	}

	return {
		x: Math.round(x),
		y: Math.round(y),
		side: chosen.side,
		align: chosen.align,
		availableWidth: Math.max(0, Math.floor(availableWidth)),
		availableHeight: Math.max(0, Math.floor(availableHeight))
	};
}

/**
 * Measures `positioner` (a fixed element) and moves it next to `anchor`,
 * exposing Base UI's `--available-width` / `--available-height` variables
 * and `data-side` / `data-align` attributes.
 */
export function positionFloating(
	anchor: Element,
	positioner: HTMLElement,
	options: PositionOptions = {}
): Position {
	const root = document.documentElement;
	const boundary = {
		width: root.clientWidth || window.innerWidth,
		height: root.clientHeight || window.innerHeight
	};
	const padding = options.collisionPadding ?? 5;
	// Measure at the origin, with the width cap but not the height cap, so the
	// natural size drives the flip and the cap follows the chosen side.
	positioner.style.position = 'fixed';
	positioner.style.left = '0px';
	positioner.style.top = '0px';
	positioner.style.setProperty('--available-width', `${Math.max(0, boundary.width - padding * 2)}px`);
	positioner.style.removeProperty('--available-height');
	const size = { width: positioner.offsetWidth, height: positioner.offsetHeight };
	const position = computePosition(anchor.getBoundingClientRect(), size, boundary, options);
	positioner.style.transform = `translate(${position.x}px, ${position.y}px)`;
	positioner.style.setProperty('--available-width', `${position.availableWidth}px`);
	positioner.style.setProperty('--available-height', `${position.availableHeight}px`);
	positioner.dataset.side = position.side;
	positioner.dataset.align = position.align;
	return position;
}

/**
 * Calls `update` now and whenever the anchor or popup may have moved or
 * resized: any scroll, a window resize, or a size change of either element
 * (Floating UI's autoUpdate). Returns the cleanup.
 */
export function autoUpdate(anchor: Element, floating: Element, update: () => void): () => void {
	update();
	const onChange = () => update();
	window.addEventListener('scroll', onChange, { capture: true, passive: true });
	window.addEventListener('resize', onChange);
	// jsdom has no ResizeObserver.
	const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(onChange);
	observer?.observe(anchor);
	observer?.observe(floating);
	return () => {
		window.removeEventListener('scroll', onChange, { capture: true });
		window.removeEventListener('resize', onChange);
		observer?.disconnect();
	};
}

/**
 * Attachment that moves an element to the end of `document.body`, like Base
 * UI's Portal, and removes it on teardown. Use it on the only element of an
 * `{#if}` block so Svelte's own cleanup never walks a moved node's siblings.
 */
export function portal(node: HTMLElement): () => void {
	document.body.append(node);
	return () => node.remove();
}
