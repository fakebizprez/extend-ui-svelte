// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Toolbar options and paragraph style resolution. The option lists copy
// upstream's constants (apps/v4/components/extend/docx-editor.tsx:
// FONT_FAMILIES, FONT_SIZE_OPTIONS, line spacing steps, HIGHLIGHT_COLORS and
// DEFAULT_HEADING_PREVIEW_RUN_STYLES).

import type { ParagraphNode, RunStyle } from './model.js';
import type { DocxStyles, ParagraphStyleInfo } from './package.js';

export const FONT_FAMILIES = [
	'Calibri',
	'Arial',
	'Times New Roman',
	'Georgia',
	'Helvetica',
	'Courier New'
] as const;

export const FONT_SIZE_OPTIONS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48] as const;

/** Shown when the document does not say (upstream defaults). */
export const DEFAULT_FONT_FAMILY = 'Calibri';
export const DEFAULT_FONT_SIZE_PT = 12;

export const LINE_SPACING_OPTIONS = [1, 1.15, 1.2, 1.5, 2, 2.5, 3] as const;

/** Word highlight names offered by the toolbar, with upstream's preview colors. */
export const HIGHLIGHT_COLORS = [
	{ label: 'Yellow', value: 'yellow', color: '#fff59d' },
	{ label: 'Green', value: 'green', color: '#bbf7d0' },
	{ label: 'Cyan', value: 'cyan', color: '#a5f3fc' },
	{ label: 'Magenta', value: 'magenta', color: '#f5d0fe' },
	{ label: 'Red', value: 'red', color: '#fecaca' },
	{ label: 'Blue', value: 'blue', color: '#bfdbfe' }
] as const;

/** Display colors for every Word highlight name (w:highlight/@w:val). */
export const HIGHLIGHT_PREVIEW_COLORS: Record<string, string> = {
	black: '#111827',
	white: '#ffffff',
	darkBlue: '#1e3a8a',
	darkCyan: '#155e75',
	darkGreen: '#166534',
	darkMagenta: '#86198f',
	darkRed: '#991b1b',
	darkYellow: '#a16207',
	darkGray: '#4b5563',
	lightGray: '#d1d5db',
	...Object.fromEntries(HIGHLIGHT_COLORS.map((option) => [option.value, option.color]))
};

/** Heading formatting used when the document has no style of that name (upstream). */
export const DEFAULT_HEADING_PREVIEW_RUN_STYLES: Record<number, RunStyle> = {
	1: { fontFamily: 'Calibri Light', fontSizePt: 16, bold: true, color: '#2f5496' },
	2: { fontFamily: 'Calibri Light', fontSizePt: 13, bold: true, color: '#2f5496' },
	3: { fontFamily: 'Calibri', fontSizePt: 12, bold: true, color: '#1f3763' },
	4: { fontFamily: 'Calibri', fontSizePt: 11, bold: true, color: '#1f3763' },
	5: { fontFamily: 'Calibri', fontSizePt: 11, bold: true, color: '#1f3763' },
	6: { fontFamily: 'Calibri', fontSizePt: 11, bold: true, color: '#1f3763' }
};

export interface ParagraphStyleOption {
	/** w:styleId; empty for the default paragraph style when the document has none. */
	id: string;
	label: string;
	headingLevel?: number;
}

/** Style options when the document defines no quick styles (upstream's fallback list). */
export const FALLBACK_PARAGRAPH_STYLES: ParagraphStyleOption[] = [
	{ id: 'Normal', label: 'Body' },
	{ id: 'Heading1', label: 'Heading 1', headingLevel: 1 },
	{ id: 'Heading2', label: 'Heading 2', headingLevel: 2 },
	{ id: 'Heading3', label: 'Heading 3', headingLevel: 3 }
];

const FALLBACK_BY_ID = new Map(FALLBACK_PARAGRAPH_STYLES.map((option) => [option.id, option]));

/**
 * Paragraph styles for the style picker: the document's gallery styles
 * (w:qFormat) and headings, default style first. Falls back to Body and
 * Heading 1-3 when the document has none.
 */
export function paragraphStyleOptions(styles: DocxStyles): ParagraphStyleOption[] {
	const listed = styles.paragraphStyles.filter(
		(style) => style.isDefault || style.quick || style.headingLevel !== undefined
	);
	if (listed.length === 0) return FALLBACK_PARAGRAPH_STYLES;
	const rank = (style: ParagraphStyleInfo) =>
		style.isDefault ? 0 : style.headingLevel !== undefined ? style.headingLevel : 10;
	return [...listed]
		.sort((a, b) => rank(a) - rank(b))
		.map((style) => ({
			id: style.id,
			label: style.isDefault && style.name === 'Normal' ? 'Body' : style.name,
			...(style.headingLevel !== undefined ? { headingLevel: style.headingLevel } : {})
		}));
}

/** Heading level (1-9) of a paragraph style, from the document or the fallback list. */
export function headingLevelOf(styles: DocxStyles, styleId: string | undefined): number | undefined {
	if (!styleId) return undefined;
	return styles.byId.get(styleId)?.headingLevel ?? FALLBACK_BY_ID.get(styleId)?.headingLevel;
}

/**
 * The run formatting a paragraph's style gives its text: docDefaults, then the
 * style chain. Unknown heading styles use upstream's preview formatting.
 */
export function createBaseStyle(styles: DocxStyles): (paragraph: ParagraphNode) => RunStyle {
	const cache = new Map<string, RunStyle>();
	return (paragraph) => {
		const id = paragraph.props.styleId ?? styles.defaultStyleId ?? '';
		let style = cache.get(id);
		if (!style) {
			const info = styles.byId.get(id);
			const level = info ? undefined : FALLBACK_BY_ID.get(id)?.headingLevel;
			style = {
				...styles.defaults,
				...(info?.runStyle ?? (level ? DEFAULT_HEADING_PREVIEW_RUN_STYLES[level] : {}))
			};
			cache.set(id, style);
		}
		return style;
	};
}

/** Paragraph styles that are headings (Enter after one starts a body paragraph). */
export function headingStyleIds(styles: DocxStyles): Set<string> {
	const ids = new Set<string>();
	for (const style of styles.paragraphStyles) if (style.headingLevel !== undefined) ids.add(style.id);
	for (const option of FALLBACK_PARAGRAPH_STYLES) if (option.headingLevel) ids.add(option.id);
	// Title and Subtitle behave like headings in Word.
	ids.add('Title');
	ids.add('Subtitle');
	return ids;
}
