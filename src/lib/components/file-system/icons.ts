// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// File-type icons. Upstream renders the @pierre/trees "complete" sprite; the
// port draws a small built-in set and keeps upstream's light/dark palette per
// icon token (see FILE_ICON_COLORS in apps/v4/components/extend/file-system.tsx).

import { fileExtension } from './format.js';

export type FileIconGlyph = 'archive' | 'code' | 'document' | 'image' | 'slides' | 'table' | 'text';

export type FileIcon = {
	glyph: FileIconGlyph;
	/** Upstream palette token (`--fs-file-icon-<token>`). */
	token: string;
};

/** `[light, dark]` colors per token, from upstream's palette. */
export const FILE_ICON_COLORS: Record<string, [light: string, dark: string]> = {
	bash: ['#199f43', '#5ecc71'],
	css: ['#693acf', '#9d6afb'],
	database: ['#a631be', '#d568ea'],
	default: ['#84848a', '#adadb1'],
	go: ['#1ca1c7', '#68cdf2'],
	html: ['#d47628', '#ffa359'],
	image: ['#d32a61', '#ff678d'],
	javascript: ['#d5a910', '#ffd452'],
	json: ['#d47628', '#ffa359'],
	markdown: ['#199f43', '#5ecc71'],
	pdf: ['#d52c36', '#ff6762'],
	python: ['#1a85d4', '#69b1ff'],
	rust: ['#d47628', '#ffa359'],
	slides: ['#d47628', '#ffa359'],
	svg: ['#d47628', '#ffa359'],
	table: ['#17a5af', '#64d1db'],
	text: ['#84848a', '#adadb1'],
	typescript: ['#1a85d4', '#69b1ff'],
	word: ['#1a85d4', '#69b1ff'],
	yml: ['#d52c36', '#ff6762'],
	zip: ['#d47628', '#ffa359']
};

const BY_EXTENSION: Record<string, FileIcon> = {
	avif: { glyph: 'image', token: 'image' },
	css: { glyph: 'code', token: 'css' },
	csv: { glyph: 'table', token: 'table' },
	doc: { glyph: 'document', token: 'word' },
	docx: { glyph: 'document', token: 'word' },
	gif: { glyph: 'image', token: 'image' },
	go: { glyph: 'code', token: 'go' },
	html: { glyph: 'code', token: 'html' },
	jpeg: { glyph: 'image', token: 'image' },
	jpg: { glyph: 'image', token: 'image' },
	js: { glyph: 'code', token: 'javascript' },
	json: { glyph: 'code', token: 'json' },
	jsx: { glyph: 'code', token: 'javascript' },
	md: { glyph: 'text', token: 'markdown' },
	mdx: { glyph: 'text', token: 'markdown' },
	pdf: { glyph: 'document', token: 'pdf' },
	png: { glyph: 'image', token: 'image' },
	ppt: { glyph: 'slides', token: 'slides' },
	pptx: { glyph: 'slides', token: 'slides' },
	py: { glyph: 'code', token: 'python' },
	rs: { glyph: 'code', token: 'rust' },
	sh: { glyph: 'code', token: 'bash' },
	sql: { glyph: 'table', token: 'database' },
	svg: { glyph: 'image', token: 'svg' },
	ts: { glyph: 'code', token: 'typescript' },
	tsv: { glyph: 'table', token: 'table' },
	tsx: { glyph: 'code', token: 'typescript' },
	txt: { glyph: 'text', token: 'text' },
	webp: { glyph: 'image', token: 'image' },
	xls: { glyph: 'table', token: 'table' },
	xlsx: { glyph: 'table', token: 'table' },
	yaml: { glyph: 'code', token: 'yml' },
	yml: { glyph: 'code', token: 'yml' },
	zip: { glyph: 'archive', token: 'zip' }
};

export function fileIconFor(fileName: string): FileIcon {
	return BY_EXTENSION[fileExtension(fileName)] ?? { glyph: 'document', token: 'default' };
}

/** CSS custom properties for every token in one mode (0 light, 1 dark). */
export function fileIconColorVariables(mode: 0 | 1): string {
	return Object.entries(FILE_ICON_COLORS)
		.map(([token, colors]) => `--fs-file-icon-${token}: ${colors[mode]};`)
		.join(' ');
}

/** Upstream's folder glyph, shared by every view. */
export const FOLDER_GLYPH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 50" width="64" height="50"><defs><linearGradient id="fs-folder-back" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3dabf5"/><stop offset="1" stop-color="#1d84dd"/></linearGradient><linearGradient id="fs-folder-front" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7accfb"/><stop offset="1" stop-color="#37a0ef"/></linearGradient></defs><path d="M5 10c0-3.31 2.69-6 6-6h10.9c1.6 0 3.13.7 4.18 1.9l1.5 1.73a3.5 3.5 0 0 0 2.64 1.22H54c2.76 0 5 2.24 5 5V40c0 3.87-3.13 7-7 7H12c-3.87 0-7-3.13-7-7V10Z" fill="url(#fs-folder-back)"/><path d="M5 15.5h54V40c0 3.87-3.13 7-7 7H12c-3.87 0-7-3.13-7-7V15.5Z" fill="url(#fs-folder-front)"/></svg>`;

export const FOLDER_GLYPH_DATA_URL = `data:image/svg+xml,${encodeURIComponent(FOLDER_GLYPH_SVG)}`;
