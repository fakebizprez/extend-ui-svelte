// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Modes, tools, colors and defaults of the editor, after upstream's
// pdf-editor-shared.tsx.
import type {
	PdfEditorAnnotation,
	PdfEditorAnnotationTool,
	PdfEditorFeatureFlags,
	PdfEditorFormFieldType,
	PdfEditorMode,
	PdfEditorPoint,
	PdfEditorRect,
	PdfEditorResolvedFeatures
} from './types.js';

export const DEFAULT_FEATURES: PdfEditorResolvedFeatures = {
	annotate: true,
	redact: true,
	forms: true,
	sign: true,
	stamps: true,
	pages: true,
	security: true,
	print: true,
	capture: true,
	outline: true,
	attachments: true,
	comments: true,
	fullscreen: true
};

export function resolveFeatures(flags: PdfEditorFeatureFlags = {}): PdfEditorResolvedFeatures {
	const resolved = { ...DEFAULT_FEATURES };
	for (const key of Object.keys(resolved) as (keyof PdfEditorResolvedFeatures)[]) {
		if (flags[key] === false) resolved[key] = false;
	}
	return resolved;
}

export interface PdfEditorModeSpec {
	id: PdfEditorMode;
	label: string;
	feature?: keyof PdfEditorFeatureFlags;
}

/** Upstream's mode switch, in order. */
export const PDF_EDITOR_MODES: readonly PdfEditorModeSpec[] = [
	{ id: 'view', label: 'View' },
	{ id: 'annotate', label: 'Annotate', feature: 'annotate' },
	{ id: 'sign', label: 'Sign', feature: 'sign' },
	{ id: 'forms', label: 'Forms', feature: 'forms' },
	{ id: 'redact', label: 'Redact', feature: 'redact' }
];

export function availableModes(features: PdfEditorResolvedFeatures): PdfEditorMode[] {
	return PDF_EDITOR_MODES.filter((mode) => !mode.feature || features[mode.feature]).map((mode) => mode.id);
}

/** The requested mode when its feature is on, otherwise view. */
export function resolveMode(mode: PdfEditorMode | undefined, features: PdfEditorResolvedFeatures): PdfEditorMode {
	return mode && availableModes(features).includes(mode) ? mode : 'view';
}

export type PdfEditorPanel = 'properties' | 'comments' | 'stamps' | 'signatures' | 'forms' | 'redactions';

/** The side panel each mode opens with, like upstream. */
export const DEFAULT_PANEL: Record<PdfEditorMode, PdfEditorPanel | null> = {
	view: null,
	annotate: 'properties',
	sign: 'signatures',
	forms: 'forms',
	redact: 'redactions'
};

/** How a tool is used on the page. */
export type PdfEditorToolKind = 'markup' | 'ink' | 'shape' | 'line' | 'text' | 'note' | 'vertices' | 'image' | 'area' | 'caret';

export interface PdfEditorToolSpec {
	id: Exclude<PdfEditorAnnotationTool, 'signature' | 'initials'>;
	label: string;
	hint: string;
	group: 'markup' | 'draw' | 'text' | 'shapes' | 'insert';
	kind: PdfEditorToolKind;
}

/** Upstream's annotation tools that this port implements. */
export const ANNOTATION_TOOLS: readonly PdfEditorToolSpec[] = [
	{ id: 'highlight', label: 'Highlight', hint: 'Select text to highlight', group: 'markup', kind: 'markup' },
	{ id: 'underline', label: 'Underline', hint: 'Select text to underline', group: 'markup', kind: 'markup' },
	{ id: 'strikeout', label: 'Strikethrough', hint: 'Select text to strike out', group: 'markup', kind: 'markup' },
	{ id: 'squiggly', label: 'Squiggly', hint: 'Select text to underline with a wave', group: 'markup', kind: 'markup' },
	{ id: 'ink', label: 'Pen', hint: 'Draw freehand', group: 'draw', kind: 'ink' },
	{ id: 'inkHighlighter', label: 'Highlighter pen', hint: 'Draw a translucent stroke', group: 'draw', kind: 'ink' },
	{ id: 'freeText', label: 'Text box', hint: 'Click to add text', group: 'text', kind: 'text' },
	{ id: 'textComment', label: 'Sticky note', hint: 'Click to add a note', group: 'text', kind: 'note' },
	{ id: 'square', label: 'Rectangle', hint: 'Drag to draw', group: 'shapes', kind: 'shape' },
	{ id: 'circle', label: 'Ellipse', hint: 'Drag to draw', group: 'shapes', kind: 'shape' },
	{ id: 'line', label: 'Line', hint: 'Drag to draw', group: 'shapes', kind: 'line' },
	{ id: 'lineArrow', label: 'Arrow', hint: 'Drag to draw', group: 'shapes', kind: 'line' },
	{ id: 'polyline', label: 'Polyline', hint: 'Click to add points, double-click to finish', group: 'shapes', kind: 'vertices' },
	{ id: 'polygon', label: 'Polygon', hint: 'Click to add points, double-click to finish', group: 'shapes', kind: 'vertices' },
	{ id: 'stamp', label: 'Image', hint: 'Click the page to place an image', group: 'insert', kind: 'image' },
	{ id: 'link', label: 'Link area', hint: 'Drag to add a link rectangle', group: 'insert', kind: 'area' },
	{ id: 'insertText', label: 'Insert text mark', hint: 'Select text to mark an insertion point', group: 'insert', kind: 'caret' },
	{ id: 'replaceText', label: 'Replace text mark', hint: 'Select text to mark it for replacement', group: 'insert', kind: 'caret' }
];

export function toolSpec(id: string): PdfEditorToolSpec | undefined {
	return ANNOTATION_TOOLS.find((tool) => tool.id === id);
}

/** Every ribbon tool: annotation tools plus the Sign and Redact tools. */
/** Upstream's PDF_EDITOR_FORM_TOOLS, plus signature and button fields. */
export const FORM_TOOLS = [
	{ id: 'formTextField', type: 'text', label: 'Text field', hint: 'Click or drag to add a text field' },
	{ id: 'formCheckbox', type: 'checkbox', label: 'Checkbox', hint: 'Click to add a checkbox' },
	{ id: 'formRadioButton', type: 'radio', label: 'Radio button', hint: 'Click to add a radio button' },
	{ id: 'formCombobox', type: 'combobox', label: 'Dropdown', hint: 'Click or drag to add a dropdown' },
	{ id: 'formListbox', type: 'listbox', label: 'List box', hint: 'Click or drag to add a list box' },
	{ id: 'formSignature', type: 'signature', label: 'Signature field', hint: 'Click or drag to add a signature field' },
	{ id: 'formButton', type: 'button', label: 'Button', hint: 'Click or drag to add a button' }
] as const satisfies readonly { id: string; type: PdfEditorFormFieldType; label: string; hint: string }[];

export type PdfEditorFormTool = (typeof FORM_TOOLS)[number]['id'];

export function formToolSpec(tool: string): (typeof FORM_TOOLS)[number] | undefined {
	return FORM_TOOLS.find((spec) => spec.id === tool);
}

export type PdfEditorTool =
	| 'select'
	| PdfEditorToolSpec['id']
	| PdfEditorFormTool
	| 'date'
	| 'signature'
	| 'rubberStamp'
	| 'redact'
	| 'redactText'
	| 'redactArea'
	| 'capture';

/**
 * How the pointer makes something with a tool. `text-or-box` is upstream's
 * combined Redact tool: a press on text selects text, anywhere else drags an area.
 */
export type PdfEditorGesture =
	| 'select'
	| 'text-select'
	| 'text-or-box'
	| 'freehand'
	| 'box'
	| 'line'
	| 'text'
	| 'point'
	| 'vertices';

export function toolGesture(tool: PdfEditorTool): PdfEditorGesture {
	if (tool === 'select') return 'select';
	if (tool === 'redactText') return 'text-select';
	if (tool === 'redact') return 'text-or-box';
	if (tool === 'redactArea' || tool === 'capture' || formToolSpec(tool)) return 'box';
	if (tool === 'date' || tool === 'signature' || tool === 'rubberStamp') return 'point';
	const kind = toolSpec(tool)?.kind;
	if (kind === 'markup' || kind === 'caret') return 'text-select';
	if (kind === 'vertices') return 'vertices';
	if (kind === 'area') return 'box';
	if (kind === 'ink') return 'freehand';
	if (kind === 'shape') return 'box';
	if (kind === 'line') return 'line';
	if (kind === 'text') return 'text';
	return 'point';
}

/** What the page layer hands back when a tool finishes on the page. */
export interface PdfEditorLayerShape {
	tool: PdfEditorTool;
	/** Bounds in page space; for point tools, a zero-size rect at the click. */
	rect: PdfEditorRect;
	rects?: PdfEditorRect[];
	paths?: PdfEditorPoint[][];
	points?: [PdfEditorPoint, PdfEditorPoint];
	/** Polyline and polygon vertices. */
	vertices?: PdfEditorPoint[];
	/** Selected text (text-select tools) or typed text (text boxes). */
	text?: string;
}

/** Upstream's tool button label: `${label} · ${hint}`. */
export function toolButtonLabel(tool: { label: string; hint: string }): string {
	return `${tool.label} · ${tool.hint}`;
}

/** A readable name for an annotation, from its tool. */
export function annotationLabel(annotation: Pick<PdfEditorAnnotation, 'tool'>): string {
	if (annotation.tool === 'signature') return 'Signature';
	if (annotation.tool === 'initials') return 'Initials';
	return toolSpec(annotation.tool)?.label ?? 'Annotation';
}

/** Upstream's color presets. */
export const DEFAULT_COLOR_PRESETS: readonly string[] = [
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
];

/** Upstream's selection outline color. */
export const SELECTION_COLOR = '#2563eb';

export const DEFAULT_ANNOTATION_AUTHOR = 'Guest';

export interface PdfEditorToolStyle {
	color: string;
	opacity: number;
	strokeWidth: number;
	fontSize: number;
}

/** Starting style of each tool; the Properties panel changes it. */
export const TOOL_DEFAULTS: Record<PdfEditorAnnotationTool, PdfEditorToolStyle> = {
	highlight: { color: '#facc15', opacity: 0.5, strokeWidth: 1, fontSize: 14 },
	underline: { color: '#2563eb', opacity: 1, strokeWidth: 1, fontSize: 14 },
	strikeout: { color: '#e11d48', opacity: 1, strokeWidth: 1, fontSize: 14 },
	squiggly: { color: '#e11d48', opacity: 1, strokeWidth: 1, fontSize: 14 },
	ink: { color: '#111827', opacity: 1, strokeWidth: 2, fontSize: 14 },
	inkHighlighter: { color: '#facc15', opacity: 0.4, strokeWidth: 12, fontSize: 14 },
	freeText: { color: '#111827', opacity: 1, strokeWidth: 1, fontSize: 14 },
	textComment: { color: '#facc15', opacity: 1, strokeWidth: 1, fontSize: 14 },
	square: { color: '#e11d48', opacity: 1, strokeWidth: 2, fontSize: 14 },
	circle: { color: '#e11d48', opacity: 1, strokeWidth: 2, fontSize: 14 },
	line: { color: '#e11d48', opacity: 1, strokeWidth: 2, fontSize: 14 },
	lineArrow: { color: '#e11d48', opacity: 1, strokeWidth: 2, fontSize: 14 },
	polyline: { color: '#e11d48', opacity: 1, strokeWidth: 2, fontSize: 14 },
	polygon: { color: '#e11d48', opacity: 1, strokeWidth: 2, fontSize: 14 },
	stamp: { color: '#111827', opacity: 1, strokeWidth: 1, fontSize: 14 },
	link: { color: '#2563eb', opacity: 1, strokeWidth: 1, fontSize: 14 },
	insertText: { color: '#2563eb', opacity: 1, strokeWidth: 1, fontSize: 14 },
	replaceText: { color: '#e11d48', opacity: 1, strokeWidth: 1, fontSize: 14 },
	signature: { color: '#111827', opacity: 1, strokeWidth: 1, fontSize: 14 },
	initials: { color: '#111827', opacity: 1, strokeWidth: 1, fontSize: 14 }
};

/** Size of a new text box and of a sticky-note icon, in page points. */
export const TEXT_BOX_SIZE = { width: 180, height: 28 };
export const NOTE_SIZE = { width: 20, height: 20 };

/** Upstream debounces onAnnotationsChange by 400 ms. */
export const ANNOTATIONS_CHANGE_DEBOUNCE_MS = 400;
