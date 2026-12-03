// MIT License — Svelte 5 port of Extend UI pdf-viewer. Upstream: extend-hq/ui (MIT).
// Framework-free text search over PDF.js text content. Upstream searches with
// the EmbedPDF search plugin (PDFium character boxes); this port matches on
// PDF.js text items and slices each item's box in proportion to its
// characters, which is exact for the start and end of an item and close
// enough in between to highlight and scroll to a result.

import type { PdfTextItem } from '../../engines/pdf/index.js';

export type { PdfTextItem };

export interface PdfTextRect {
	left: number;
	top: number;
	width: number;
	height: number;
}

export interface PdfTextMatch {
	/** 0-based page index. */
	pageIndex: number;
	/** Highlight boxes in unrotated page space at scale 1; one per text item the match covers. */
	rects: PdfTextRect[];
}

/** Share of the font height above the baseline; the rest sits below it. */
const ASCENT = 0.8;

/** Axis-aligned box around characters [from, to) of an item, in page space. */
export function textItemSliceRect(item: PdfTextItem, from: number, to: number): PdfTextRect {
	const length = item.str.length || 1;
	const start = Math.max(0, Math.min(from, length)) / length;
	const end = Math.max(0, Math.min(to, length)) / length;
	const cos = Math.cos(item.angle);
	const sin = Math.sin(item.angle);
	// Up is perpendicular to the baseline, towards the top of the glyphs.
	const upX = sin;
	const upY = -cos;
	const ascent = item.height * ASCENT;
	const descent = item.height - ascent;
	const xs: number[] = [];
	const ys: number[] = [];
	for (const fraction of [start, end]) {
		const baseX = item.x + cos * item.width * fraction;
		const baseY = item.y + sin * item.width * fraction;
		xs.push(baseX + upX * ascent, baseX - upX * descent);
		ys.push(baseY + upY * ascent, baseY - upY * descent);
	}
	const left = Math.min(...xs);
	const top = Math.min(...ys);
	return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/** Trim, collapse whitespace and lower-case a query the way page text is normalized. */
export function normalizeSearchQuery(query: string): string {
	return query.trim().replace(/\s+/g, ' ').toLowerCase();
}

interface PageChar {
	/** Item index, or -1 for a line break PDF.js reported between items. */
	item: number;
	offset: number;
}

/** Lower-cased page text with runs of whitespace collapsed, plus where each character came from. */
function normalizePage(items: readonly PdfTextItem[]): { text: string; chars: PageChar[] } {
	let text = '';
	const chars: PageChar[] = [];
	const push = (value: string, item: number, offset: number) => {
		for (const unit of value) {
			text += unit;
			chars.push({ item, offset });
		}
	};
	items.forEach((entry, item) => {
		for (let offset = 0; offset < entry.str.length; offset += 1) {
			const char = entry.str[offset];
			if (/\s/.test(char)) {
				if (!text.endsWith(' ')) push(' ', item, offset);
			} else {
				push(char.toLowerCase(), item, offset);
			}
		}
		if (entry.hasEOL && text && !text.endsWith(' ')) push(' ', -1, 0);
	});
	return { text, chars };
}

/**
 * Every case-insensitive, whitespace-insensitive match of `query`, in page
 * order. Matches may span text items and line breaks; they never overlap.
 */
export function findTextMatches(
	pages: readonly (readonly PdfTextItem[])[],
	query: string
): PdfTextMatch[] {
	const needle = normalizeSearchQuery(query);
	if (!needle) return [];
	const matches: PdfTextMatch[] = [];
	pages.forEach((items, pageIndex) => {
		const { text, chars } = normalizePage(items);
		let from = text.indexOf(needle);
		while (from !== -1) {
			const to = from + needle.length;
			// Group the matched characters by text item, keeping their order.
			const spans = new Map<number, { start: number; end: number }>();
			for (let index = from; index < to; index += 1) {
				const { item, offset } = chars[index];
				if (item < 0) continue;
				const span = spans.get(item);
				if (span) {
					span.start = Math.min(span.start, offset);
					span.end = Math.max(span.end, offset + 1);
				} else {
					spans.set(item, { start: offset, end: offset + 1 });
				}
			}
			const rects = [...spans].map(([item, span]) =>
				textItemSliceRect(items[item], span.start, span.end)
			);
			if (rects.length) matches.push({ pageIndex, rects });
			from = text.indexOf(needle, to);
		}
	});
	return matches;
}
