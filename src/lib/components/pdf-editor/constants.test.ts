// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	ANNOTATION_TOOLS,
	availableModes,
	DEFAULT_COLOR_PRESETS,
	DEFAULT_PANEL,
	annotationLabel,
	resolveFeatures,
	resolveMode,
	toolButtonLabel
} from './constants.js';

describe('features and modes', () => {
	it('enables every feature by default, like upstream', () => {
		const features = resolveFeatures();
		expect(Object.values(features).every(Boolean)).toBe(true);
		expect(resolveFeatures({ redact: false }).redact).toBe(false);
	});

	it('lists the modes in upstream order, without disabled features', () => {
		expect(availableModes(resolveFeatures())).toEqual(['view', 'annotate', 'sign', 'forms', 'redact']);
		expect(availableModes(resolveFeatures({ sign: false, forms: false }))).toEqual([
			'view',
			'annotate',
			'redact'
		]);
	});

	it('falls back to view for a disabled or unknown mode', () => {
		const features = resolveFeatures({ redact: false });
		expect(resolveMode('redact', features)).toBe('view');
		expect(resolveMode('annotate', features)).toBe('annotate');
		expect(resolveMode('nope' as never, features)).toBe('view');
	});

	it('opens upstream\'s default side panel for each mode', () => {
		expect(DEFAULT_PANEL).toEqual({
			view: null,
			annotate: 'properties',
			sign: 'signatures',
			forms: 'forms',
			redact: 'redactions'
		});
	});
});

describe('tools', () => {
	it('labels tool buttons as upstream does: label · hint', () => {
		const pen = ANNOTATION_TOOLS.find((tool) => tool.id === 'ink')!;
		expect(pen.label).toBe('Pen');
		expect(toolButtonLabel(pen)).toBe(`Pen · ${pen.hint}`);
	});

	it('uses upstream\'s tool names', () => {
		expect(Object.fromEntries(ANNOTATION_TOOLS.map((tool) => [tool.id, tool.label]))).toMatchObject({
			highlight: 'Highlight',
			underline: 'Underline',
			strikeout: 'Strikethrough',
			squiggly: 'Squiggly',
			ink: 'Pen',
			inkHighlighter: 'Highlighter pen',
			freeText: 'Text box',
			textComment: 'Sticky note',
			square: 'Rectangle',
			circle: 'Ellipse',
			line: 'Line',
			lineArrow: 'Arrow'
		});
	});

	it('names annotations by their tool', () => {
		expect(annotationLabel({ tool: 'square' })).toBe('Rectangle');
		expect(annotationLabel({ tool: 'signature' })).toBe('Signature');
		expect(annotationLabel({ tool: 'initials' })).toBe('Initials');
	});

	it('ships upstream\'s color presets', () => {
		expect(DEFAULT_COLOR_PRESETS).toEqual([
			'#111827',
			'#e11d48',
			'#f97316',
			'#facc15',
			'#22c55e',
			'#0ea5e9',
			'#2563eb',
			'#8b5cf6',
			'#ec4899',
			'#64748b',
			'#ffffff'
		]);
	});
});
