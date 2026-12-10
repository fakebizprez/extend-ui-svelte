<!--
	MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/extend/docx-editor.tsx (DocxEditorPreview).

	Deliberate changes vs the React version (rewrite, not a line port):
	- No @extend-ai/react-docx dependency (React-only). The .docx is parsed
	  straight from its OOXML into an immutable model (./model.ts), edited by
	  pure commands (./commands.ts) with snapshot undo/redo (./history.ts), and
	  drawn into one contenteditable surface (./render.ts). Typing goes through
	  beforeinput, so the browser never edits the DOM on its own.
	- Export patches the original package (./export.ts): parts the editor does
	  not change are copied byte for byte, untouched blocks are written back
	  verbatim, and edited paragraphs keep the properties the editor does not
	  model. Headers, footers, footnotes, content controls and fields are kept
	  but shown read-only (content controls as a dashed box). The comment parts
	  change only when a comment is added or resolved.
	- Toolbar: upstream's labels for Undo, Redo, Paragraph style, Font family,
	  Font size, Line spacing, Bold, Italic, Underline, Strikethrough,
	  Superscript, Subscript, Text color (a native color input), Highlight
	  color (a native select), Align left/center/right, Justify, Bulleted and
	  Numbered list, Insert image, Insert table, Zoom, Show tracked changes,
	  Show comments, Toggle pages, Link, the Borders menu, Section columns,
	  Import DOCX and Download DOCX.
	- Link: a small URL field with Apply and Clear. Only http(s), mailto: and
	  tel: addresses are accepted; a bare host gets https://. New links are
	  exported as w:hyperlink with an external relationship.
	- Borders: upstream's menu entries. In a table, sides and inside lines
	  apply to the whole table (tblBorders) and diagonals to the caret cell;
	  Horizontal Line inserts an empty paragraph with a bottom border.
	- Show comments draws upstream's comment cards (author, date, a Comment /
	  Reply / Resolved badge, quoted anchor, text) in a margin beside the page,
	  each level with its anchor and pushed down where cards would overlap.
	  Turning it on scrolls the margin into view. Port addition: a "Show in
	  document" button on each card.
	- Comments are editable as far as upstream's engine allows (createComment
	  and setCommentResolved; it has no reply or delete): Add comment anchors a
	  comment by `author` to the selected text, and Resolve / Reopen on a card
	  flips its state. Upstream's shell shows the cards read-only, so these
	  controls are port additions. Export writes new comments to comments.xml
	  and resolved state to commentsExtended.xml (w15:done, keyed by w14:paraId),
	  adding the parts, relationships and content types when missing. The
	  anchor is part of the undo history, so undo removes a new comment;
	  resolving is not an undo step.
	- Section columns is a read-only indicator, as upstream; columns are drawn
	  only when the whole document is one section.
	- Toggle pages opens the thumbnail rail. Pages are page-height slices of
	  the surface, measured with every block laid out (also those never on
	  screen), and a page break, a page-break-before paragraph or a new-page
	  section starts the next page. A slice can still cut through a line or
	  table row, where Word would move it whole. Each thumbnail is a
	  scaled-down copy of the page's rendered blocks rather than upstream's
	  canvas, made only for thumbnails in view (see ./DocxPageRail.svelte).
	- Port additions: a "Track changes" (suggesting) toggle, the `trackChanges`
	  (bindable) and `author` props, a tracked changes panel with Accept and
	  Reject per change and for all, table row/column buttons, image resizing
	  (drag handle or width field), `showToolbar`, `readOnly` and `onExport`.
	- The document is one page-width surface with no page frames or "Page N
	  of M"; blocks off screen skip layout and paint (content-visibility)
	  instead of page virtualization. Tab moves between table cells; outside tables it
	  leaves the editor. Images: PNG, JPEG, GIF and BMP.
	- Also exported as the upstream name DocxEditorPreview; `className` is an
	  alias of `class`. Dark mode stays parent-controlled (isDark +
	  onIsDarkChange) per the repo contract.
-->
<script module lang="ts">
	export const DOCX_MIME_TYPE =
		'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

	/** Upload filter, matching upstream: .docx only (no legacy .doc). */
	export const DOCX_UPLOAD_ACCEPT = ['.docx', DOCX_MIME_TYPE].join(',');

	/** Image formats Word shows without conversion. */
	export const IMAGE_UPLOAD_ACCEPT = 'image/png,image/jpeg,image/gif,image/bmp';

	/** Zoom steps offered by the toolbar, in percent, matching upstream. */
	export const ZOOM_OPTIONS = [50, 75, 90, 100, 110, 125, 150, 175, 200] as const;

	/** Editor zoom when the parent passes no defaultZoomScale, matching upstream. */
	export const DEFAULT_ZOOM_SCALE = 100;

	/** Like upstream: only values on the zoom scale are honored. */
	export function normalizeZoomScale(value: number | undefined): number {
		return typeof value === 'number' && (ZOOM_OPTIONS as readonly number[]).includes(value)
			? value
			: DEFAULT_ZOOM_SCALE;
	}

	/** Prefers an explicit fileName, else the last URL path segment. */
	export function formatDocumentName(fileName: string | undefined, url: string): string {
		if (fileName?.trim()) return fileName;
		const rawName = url.split('?')[0]?.split('/').pop() ?? 'document.docx';
		if (!rawName) return 'document.docx';
		try {
			return decodeURIComponent(rawName);
		} catch {
			return rawName;
		}
	}

	/** Appends .docx unless the name already ends with it. */
	export function ensureDocxExtension(fileName: string): string {
		return fileName.toLowerCase().endsWith('.docx') ? fileName : `${fileName}.docx`;
	}
</script>

<script lang="ts">
	import { flushSync, untrack } from 'svelte';
	import { toggleIsDark } from '../../dark-mode.js';
	import {
		DocumentViewerThumbnailSidebar,
		useElementWidth,
		useInlineThumbnailSidebar
	} from '../document-viewer-sidebar/index.js';
	import DocxChangesPanel from './DocxChangesPanel.svelte';
	import DocxCommentsPanel from './DocxCommentsPanel.svelte';
	import DocxPageRail from './DocxPageRail.svelte';
	import {
		acceptAllChanges,
		addComment,
		acceptChange,
		activeBorderPresets,
		applyBorderPreset,
		borderContext,
		caretAt,
		deleteBackward,
		deleteForward,
		deleteSelection,
		deleteTable,
		deleteTableColumn,
		deleteTableRow,
		getSelectedLink,
		getSelectionRunStyle,
		insertImage,
		insertLineBreak,
		insertParagraphBreak,
		insertTable,
		insertTableColumn,
		insertTableRow,
		insertText,
		isCollapsed,
		listChanges,
		listComments,
		normalizeLinkHref,
		pasteText,
		rangeOf,
		rejectAllChanges,
		rejectChange,
		resizeImage,
		setAlignment,
		setLineSpacing,
		setLink,
		setParagraphStyle,
		setRunStyle,
		tableContext,
		toggleList,
		toggleRunFlag,
		toggleVerticalAlign,
		type BorderPreset,
		type CommandOptions,
		type CommentEntry,
		type EditorSelection,
		type EditorState,
		type RunFlag,
		type SelectionRunStyle,
		type StylePatch,
		type TrackOptions
	} from './commands.js';
	import { exportDocxPackage } from './export.js';
	import {
		createBaseStyle,
		FALLBACK_PARAGRAPH_STYLES,
		FONT_FAMILIES,
		FONT_SIZE_OPTIONS,
		headingLevelOf,
		headingStyleIds,
		HIGHLIGHT_COLORS,
		LINE_SPACING_OPTIONS,
		paragraphStyleOptions,
		type ParagraphStyleOption
	} from './formatting.js';
	import { canRedo, canUndo, createHistory, pushHistory, redo, undo, type History } from './history.js';
	import {
		createId,
		EMU_PER_PX,
		findParagraph,
		firstChild,
		inlineLength,
		listParagraphs,
		onOff,
		paragraphLength,
		wAttr,
		type Alignment,
		type BlockNode,
		type ImageData,
		type ParagraphNode,
		type RunStyle
	} from './model.js';
	import {
		imageMimeType,
		openDocxPackage,
		readColumns,
		sectionColumnsAt,
		type DocxEditorComment,
		type DocxPackage
	} from './package.js';
	import {
		layoutBlocks,
		metricsById,
		scheduleIdle,
		staleBlocks,
		type BlockKey,
		type BlockMetrics,
		type CachedMetrics
	} from './page-measure.js';
	import { pageAt, paginate, type EditorPage } from './pages.js';
	import {
		DocumentRenderer,
		domPointToPosition,
		paragraphElement,
		positionToDomPoint,
		readDomSelection,
		writeDomSelection,
		type RenderOptions
	} from './render.js';

	type Status = 'idle' | 'loading' | 'ready' | 'error';
	type IconName =
		| 'undo'
		| 'redo'
		| 'left'
		| 'center'
		| 'right'
		| 'justify'
		| 'bullets'
		| 'numbers'
		| 'image'
		| 'table'
		| 'import'
		| 'download'
		| 'changes'
		| 'track'
		| 'pages'
		| 'comments'
		| 'add-comment'
		| 'link'
		| 'borders'
		| 'columns';

	interface Props {
		/** DOCX URL to load. Matches the upstream `src` prop. */
		src?: string;
		/** Display name used for the toolbar and the export download. */
		fileName?: string;
		/** Parent-controlled dark mode flag. Required, like upstream. */
		isDark: boolean;
		/** Called when the user toggles dark mode in the toolbar. Required, like upstream. */
		onIsDarkChange: (isDark: boolean) => void;
		/** Initial zoom in percent; must be one of ZOOM_OPTIONS. Defaults to 100, like upstream. */
		defaultZoomScale?: number;
		/** Show the formatting toolbar. */
		showToolbar?: boolean;
		/** Read-only mode: editing is disabled; import and download still work, like upstream's read-only mode. */
		readOnly?: boolean;
		/** Port addition: suggesting mode, where edits become tracked changes. Bindable. */
		trackChanges?: boolean;
		/** Port addition: author recorded on new tracked changes and new comments. */
		author?: string;
		class?: string;
		/** Alias of `class`, matching the upstream React prop. */
		className?: string;
		/** Called with the exported .docx bytes on every successful export. */
		onExport?: (bytes: Uint8Array) => void;
	}

	let {
		src,
		fileName,
		isDark = false,
		onIsDarkChange,
		showToolbar = true,
		readOnly = false,
		trackChanges = $bindable(false),
		author = 'Author',
		defaultZoomScale,
		class: classProp = '',
		className = '',
		onExport
	}: Props = $props();

	const EMPTY: EditorState = { blocks: [], selection: null };
	const ALIGN_BUTTONS: [Alignment, string][] = [
		['left', 'Align left'],
		['center', 'Align center'],
		['right', 'Align right'],
		['justify', 'Justify']
	];
	const TWIPS_PER_PX = 15;
	/** Upstream's BORDER_CONTROL_OPTIONS. */
	const BORDER_OPTIONS: { id: BorderPreset; label: string; tableOnly?: boolean; separatorBefore?: boolean }[] = [
		{ id: 'bottom', label: 'Bottom Border' },
		{ id: 'top', label: 'Top Border' },
		{ id: 'left', label: 'Left Border' },
		{ id: 'right', label: 'Right Border' },
		{ id: 'none', label: 'No Border', separatorBefore: true },
		{ id: 'all', label: 'All Borders' },
		{ id: 'outside', label: 'Outside Borders' },
		{ id: 'inside', label: 'Inside Borders', tableOnly: true },
		{ id: 'inside-horizontal', label: 'Inside Horizontal Border', tableOnly: true },
		{ id: 'inside-vertical', label: 'Inside Vertical Border', tableOnly: true },
		{ id: 'diagonal-down', label: 'Diagonal Down Border', tableOnly: true, separatorBefore: true },
		{ id: 'diagonal-up', label: 'Diagonal Up Border', tableOnly: true },
		{ id: 'horizontal-line', label: 'Horizontal Line', separatorBefore: true }
	];

	let status = $state<Status>('idle');
	let errorMessage = $state('');
	let exportError = $state('');
	let exporting = $state(false);
	let pkg = $state.raw<DocxPackage | null>(null);
	let history = $state.raw<History<EditorState>>(createHistory(EMPTY));
	let selection = $state.raw<EditorSelection | null>(null);
	// Formatting picked with a collapsed caret, applied to the next typed text.
	let storedStyle = $state.raw<StylePatch | null>(null);
	let showTrackedChanges = $state(true);
	let showComments = $state(false);
	let sidebarOpen = $state(false);
	let linkEditorOpen = $state(false);
	let linkDraft = $state('');
	let linkError = $state('');
	// The selection the Link editor applies to (focus moves to its field).
	let linkSelection: EditorSelection | null = null;
	let bordersOpen = $state(false);
	let pages = $state.raw<EditorPage[]>([]);
	let activePage = $state(1);
	let commentAnchors = $state.raw<Record<string, number>>({});
	// Comment edits live outside undo history: the anchors are in the blocks, so
	// undoing an Add comment hides the comment, and redo brings it back.
	let addedComments = $state.raw<DocxEditorComment[]>([]);
	let resolvedById = $state.raw<Record<string, boolean>>({});
	let commentEditorOpen = $state(false);
	let commentDraft = $state('');
	let commentError = $state('');
	let commentSelection: EditorSelection | null = null;
	let commentInputEl = $state<HTMLTextAreaElement | null>(null);
	let railHeight = $state(480);
	// Width of the editing surface, watched while the page rail is open: a new width reflows every block.
	let contentWidth = $state(0);
	let scrollEl = $state<HTMLDivElement | null>(null);
	let bordersEl = $state<HTMLDivElement | null>(null);
	let linkInputEl = $state<HTMLInputElement | null>(null);
	let contentEl = $state<HTMLDivElement | null>(null);
	let pageEl = $state<HTMLDivElement | null>(null);
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let imageInputEl = $state<HTMLInputElement | null>(null);
	let imageBox = $state<{ left: number; top: number; width: number; height: number } | null>(null);

	let renderer: DocumentRenderer | null = null;
	let pendingSelection: EditorSelection | null = null;
	let changeCounter = 0;
	let composing = false;
	let compositionSelection: EditorSelection | null = null;

	// Like upstream's remount on key={src}: an upload applies only while src is
	// unchanged, and a src change discards it for good.
	let upload = $state.raw<{ file: File; sourceUrl: string | undefined } | null>(null);
	const uploadedFile = $derived(upload && upload.sourceUrl === src ? upload.file : null);
	$effect.pre(() => {
		if (upload && upload.sourceUrl !== src) upload = null;
	});
	let zoomScale = $state(untrack(() => normalizeZoomScale(defaultZoomScale)));
	// Like upstream, zoom returns to defaultZoomScale when it or src changes.
	$effect.pre(() => {
		void src;
		zoomScale = normalizeZoomScale(defaultZoomScale);
	});
	const zoomIndex = $derived((ZOOM_OPTIONS as readonly number[]).indexOf(zoomScale));

	const displayFileName = $derived(
		uploadedFile?.name ?? (src ? formatDocumentName(fileName, src) : (fileName ?? 'document.docx'))
	);

	const blocks = $derived(history.present.blocks);
	const editorState = $derived<EditorState>({ blocks, selection });
	const canEdit = $derived(status === 'ready' && !readOnly);
	const ready = $derived(status === 'ready');
	const baseStyle = $derived<(paragraph: ParagraphNode) => RunStyle>(
		pkg ? createBaseStyle(pkg.styles) : () => ({})
	);
	const headingIds = $derived(pkg ? headingStyleIds(pkg.styles) : new Set<string>());
	const renderOptions = $derived<RenderOptions>({
		baseStyle,
		showChanges: showTrackedChanges,
		headingLevel: (styleId) => (pkg ? headingLevelOf(pkg.styles, styleId) : undefined)
	});
	const layout = $derived(pkg?.layout);
	const contentWidthPx = $derived(
		layout ? Math.max(96, layout.widthPx - layout.margins.left - layout.margins.right) : 624
	);

	// Toolbar state.
	const focusParagraph = $derived(
		selection ? (findParagraph(blocks, selection.focus.blockId)?.paragraph ?? null) : null
	);
	const displayStyle = $derived(effectiveStyle(editorState));
	const defaultStyleId = $derived(pkg?.styles.defaultStyleId ?? 'Normal');
	const styleValue = $derived(focusParagraph?.props.styleId ?? defaultStyleId);
	const styleChoices = $derived.by<ParagraphStyleOption[]>(() => {
		const options = pkg ? paragraphStyleOptions(pkg.styles) : FALLBACK_PARAGRAPH_STYLES;
		if (options.some((option) => option.id === styleValue)) return options;
		return [...options, { id: styleValue, label: pkg?.styles.byId.get(styleValue)?.name ?? styleValue }];
	});
	const fontValue = $derived(displayStyle.fontFamily ?? '');
	const fontChoices = $derived<string[]>(
		fontValue && !(FONT_FAMILIES as readonly string[]).includes(fontValue)
			? [...FONT_FAMILIES, fontValue]
			: [...FONT_FAMILIES]
	);
	const sizeValue = $derived(displayStyle.fontSizePt ? String(displayStyle.fontSizePt) : '');
	const sizeChoices = $derived<number[]>(
		[...new Set([...FONT_SIZE_OPTIONS, ...(displayStyle.fontSizePt ? [displayStyle.fontSizePt] : [])])].sort(
			(a, b) => a - b
		)
	);
	const lineValue = $derived(focusParagraph?.props.lineSpacing ? String(focusParagraph.props.lineSpacing) : '');
	const lineChoices = $derived<number[]>(
		[...new Set([...LINE_SPACING_OPTIONS, ...(focusParagraph?.props.lineSpacing ? [focusParagraph.props.lineSpacing] : [])])].sort(
			(a, b) => a - b
		)
	);
	const highlightValue = $derived(displayStyle.highlight ?? '');
	const alignValue = $derived<Alignment>(focusParagraph?.props.align ?? 'left');
	const listValue = $derived(focusParagraph?.props.list?.kind);
	const table = $derived(selection ? tableContext(editorState) : null);
	const changes = $derived(listChanges(blocks));
	// The document's comments as edited: resolved state applied, and added ones only while anchored.
	const editedComments = $derived.by(() => {
		const all = [...(pkg?.comments ?? []), ...addedComments].map((comment) =>
			comment.id in resolvedById ? { ...comment, resolved: resolvedById[comment.id] } : comment
		);
		const added = new Set(addedComments.map((comment) => comment.id));
		return listComments(blocks, all).filter((entry) => !added.has(entry.id) || entry.range);
	});
	const comments = $derived(showComments ? editedComments : []);
	const selectedImage = $derived(imageInSelection(editorState));
	const currentBorderContext = $derived(borderContext(editorState));
	const activeBorders = $derived(activeBorderPresets(editorState));
	const activeBorderOptions = $derived(BORDER_OPTIONS.filter((option) => activeBorders[option.id]));
	// Upstream names the trigger after the one active entry, else "Borders".
	const borderTriggerLabel = $derived(activeBorderOptions.length === 1 ? activeBorderOptions[0].label : 'Borders');
	const activeColumns = $derived.by(() => {
		const index = selection ? (findParagraph(blocks, selection.focus.blockId)?.path[0] ?? 0) : 0;
		return sectionColumnsAt(blocks, index, pkg?.sectPr);
	});
	// Columns are drawn only for a single-section document: the surface has no page or section frames.
	const bodyColumns = $derived(
		pkg && !pkg.blocks.some((block) => block.type === 'paragraph' && firstChild(block.pPr, 'sectPr'))
			? readColumns(pkg.sectPr)
			: undefined
	);
	const pageTextHeight = $derived(layout ? Math.max(96, layout.heightPx - layout.margins.top - layout.margins.bottom) : 864);
	const shell = useElementWidth<HTMLDivElement>();
	const sidebarInline = $derived(useInlineThumbnailSidebar(shell.width));

	/** The selection's formatting, with formatting stored for the next typed text on top. */
	function effectiveStyle(state: EditorState): SelectionRunStyle {
		const style = { ...getSelectionRunStyle(state, baseStyle) } as Record<string, unknown>;
		for (const [key, value] of Object.entries(storedStyle ?? {})) {
			if (value === null || value === undefined) delete style[key];
			else style[key] = value;
		}
		return style as unknown as SelectionRunStyle;
	}

	// --- Loading -------------------------------------------------------------

	async function readSource(source: string | Blob): Promise<ArrayBuffer> {
		if (typeof source !== 'string') return await source.arrayBuffer();
		const response = await fetch(source);
		if (!response.ok) throw new Error(`Could not load ${source} (HTTP ${response.status}).`);
		return await response.arrayBuffer();
	}

	// Client-only: the effect never runs during SSR, and the parsers (DOMParser,
	// jszip through a dynamic import) are only touched inside it.
	$effect(() => {
		const source: string | File | undefined = uploadedFile ?? src;
		pkg = null;
		history = createHistory(EMPTY);
		selection = null;
		storedStyle = null;
		exportError = '';
		linkEditorOpen = false;
		commentEditorOpen = false;
		addedComments = [];
		resolvedById = {};
		bordersOpen = false;
		pages = [];
		activePage = 1;
		if (!source) {
			status = 'idle';
			errorMessage = '';
			return;
		}
		let cancelled = false;
		status = 'loading';
		errorMessage = '';
		readSource(source)
			.then((bytes) => openDocxPackage(bytes))
			.then(
				(opened) => {
					if (cancelled) return;
					pkg = opened;
					changeCounter = opened.maxChangeId;
					history = createHistory({ blocks: opened.blocks, selection: null });
					status = 'ready';
				},
				(failure: unknown) => {
					if (cancelled) return;
					status = 'error';
					errorMessage = failure instanceof Error ? failure.message : String(failure);
				}
			);
		return () => {
			cancelled = true;
		};
	});

	// --- Rendering and selection -----------------------------------------------

	$effect(() => {
		const root = contentEl;
		const options = renderOptions;
		const current = blocks;
		if (!root) return;
		untrack(() => {
			if (!renderer || renderer.root !== root) renderer = new DocumentRenderer(root, options);
			else renderer.setOptions(options);
			renderer.render(current);
			restoreSelection();
		});
	});

	/** Puts the browser selection where the model says, when the editor has focus. */
	function restoreSelection(): void {
		const target = pendingSelection;
		const root = contentEl;
		pendingSelection = null;
		if (!target || !root) return;
		const active = document.activeElement;
		if (!active || !root.contains(active)) return;
		writeDomSelection(root, document.getSelection(), target);
	}

	function sameSelection(a: EditorSelection | null, b: EditorSelection | null): boolean {
		if (!a || !b) return a === b;
		return (
			a.anchor.blockId === b.anchor.blockId &&
			a.anchor.offset === b.anchor.offset &&
			a.focus.blockId === b.focus.blockId &&
			a.focus.offset === b.focus.offset
		);
	}

	function handleSelectionChange(): void {
		const root = contentEl;
		if (!root || composing) return;
		const dom = document.getSelection();
		if (!dom?.anchorNode || !root.contains(dom.anchorNode)) return;
		const next = readDomSelection(root, dom);
		if (!next || sameSelection(next, selection)) return;
		selection = next;
		storedStyle = null;
	}

	/** The model state with the browser's current selection, when it is in the editor. */
	function liveState(): EditorState {
		const root = contentEl;
		const dom = root ? readDomSelection(root, document.getSelection()) : null;
		return { blocks, selection: dom ?? selection };
	}

	function focusEditor(): void {
		contentEl?.focus({ preventScroll: true });
	}

	/** Applies a new editor state: one undo step (or a merge with `key`), then re-render. */
	function commit(next: EditorState, options: { key?: string; focus?: boolean } = {}): void {
		const present = history.present;
		if (next.blocks !== present.blocks) {
			// The step undoes back to where the caret was, not where the last edit left it.
			const base =
				selection && !sameSelection(selection, present.selection)
					? pushHistory(history, { ...present, selection }, { replace: true })
					: history;
			history = pushHistory(base, next, { key: options.key });
		}
		selection = next.selection;
		pendingSelection = next.selection;
		if (options.focus) focusEditor();
		flushSync();
		restoreSelection();
	}

	function afterHistoryMove(): void {
		selection = history.present.selection;
		pendingSelection = selection;
		storedStyle = null;
		focusEditor();
		flushSync();
		restoreSelection();
	}

	function undoEdit(): void {
		if (!canUndo(history)) return;
		history = undo(history);
		afterHistoryMove();
	}

	function redoEdit(): void {
		if (!canRedo(history)) return;
		history = redo(history);
		afterHistoryMove();
	}

	function trackOptions(): TrackOptions {
		return {
			author: author?.trim() || 'Author',
			date: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
			nextId: () => String((changeCounter += 1))
		};
	}

	function commandOptions(): CommandOptions {
		return {
			track: trackChanges ? trackOptions() : null,
			storedStyle,
			baseStyle,
			headingStyleIds: headingIds
		};
	}

	/** Runs a toolbar command on the live selection and returns focus to the document. */
	function run(command: (state: EditorState) => EditorState, options: { needsSelection?: boolean } = {}): void {
		if (!canEdit) return;
		let current = liveState();
		if (!current.selection) {
			if (options.needsSelection !== false) return;
			// No caret yet: work at the end of the last top-level paragraph.
			const refs = listParagraphs(current.blocks);
			const last = (refs.filter((ref) => ref.path.length === 1).pop() ?? refs.pop())?.paragraph;
			if (!last) return;
			current = { ...current, selection: caretAt(last.id, paragraphLength(last)) };
		}
		commit(command(current), { focus: true });
	}

	// --- Input -------------------------------------------------------------------

	function toLineEdge(state: EditorState, edge: 'start' | 'end'): EditorState {
		const focus = state.selection?.focus;
		if (!focus) return state;
		const ref = findParagraph(state.blocks, focus.blockId);
		if (!ref) return state;
		const end = edge === 'start' ? 0 : paragraphLength(ref.paragraph);
		return { ...state, selection: rangeOf(focus.blockId, focus.offset, focus.blockId, end) };
	}

	/** The state with the selection on the event's first target range, when it maps into the document. */
	function withTargetRange(state: EditorState, event: InputEvent): EditorState {
		const root = contentEl;
		const range = typeof event.getTargetRanges === 'function' ? event.getTargetRanges()[0] : undefined;
		if (!root || !range) return state;
		const anchor = domPointToPosition(root, range.startContainer, range.startOffset);
		const focus = domPointToPosition(root, range.endContainer, range.endOffset);
		return anchor && focus ? { ...state, selection: { anchor, focus } } : state;
	}

	function handleBeforeInput(event: InputEvent): void {
		if (!canEdit) {
			event.preventDefault();
			return;
		}
		const type = event.inputType;
		// IME composition is committed on compositionend.
		if (event.isComposing || type === 'insertCompositionText' || type === 'deleteCompositionText' || type === 'insertFromComposition') {
			return;
		}
		event.preventDefault();
		let current = liveState();
		// Spellcheck and autocorrect replace a word that is usually not under the caret.
		if (type === 'insertReplacementText') current = withTargetRange(current, event);
		if (!current.selection) return;
		const options = commandOptions();
		const blockId = current.selection.focus.blockId;
		switch (type) {
			case 'insertText':
			case 'insertReplacementText': {
				const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? '';
				if (text) {
					commit(insertText(current, text, options), { key: `typing:${blockId}` });
					storedStyle = null;
				}
				break;
			}
			case 'insertParagraph':
				commit(insertParagraphBreak(current, options));
				break;
			case 'insertLineBreak':
				commit(insertLineBreak(current, options));
				break;
			case 'insertFromPaste':
			case 'insertFromDrop':
			case 'insertFromYank': {
				const text = event.dataTransfer?.getData('text/plain') ?? '';
				if (text) commit(pasteText(current, text, options));
				break;
			}
			case 'deleteContentBackward':
				commit(deleteBackward(current, options), { key: `delete:${blockId}` });
				break;
			case 'deleteWordBackward':
				commit(deleteBackward(current, options, 'word'));
				break;
			case 'deleteContentForward':
				commit(deleteForward(current, options), { key: `delete-forward:${blockId}` });
				break;
			case 'deleteWordForward':
				commit(deleteForward(current, options, 'word'));
				break;
			case 'deleteSoftLineBackward':
			case 'deleteHardLineBackward':
				commit(deleteSelection(isCollapsed(current.selection) ? toLineEdge(current, 'start') : current, options));
				break;
			case 'deleteSoftLineForward':
			case 'deleteHardLineForward':
				commit(deleteSelection(isCollapsed(current.selection) ? toLineEdge(current, 'end') : current, options));
				break;
			case 'deleteByCut':
			case 'deleteByDrag':
			case 'deleteContent':
				commit(deleteSelection(current, options));
				break;
			case 'historyUndo':
				undoEdit();
				break;
			case 'historyRedo':
				redoEdit();
				break;
			case 'formatBold':
				toggleFlag('bold');
				break;
			case 'formatItalic':
				toggleFlag('italic');
				break;
			case 'formatUnderline':
				toggleFlag('underline');
				break;
			case 'formatStrikeThrough':
				toggleFlag('strike');
				break;
			case 'formatSuperscript':
				toggleScript('superscript');
				break;
			case 'formatSubscript':
				toggleScript('subscript');
				break;
		}
	}

	function handleCompositionStart(): void {
		composing = true;
		compositionSelection = liveState().selection;
	}

	function handleCompositionEnd(event: CompositionEvent): void {
		composing = false;
		const target = compositionSelection;
		compositionSelection = null;
		if (!target) return;
		// The browser drew the composition into the DOM itself: rebuild those paragraphs.
		for (const id of new Set([target.anchor.blockId, target.focus.blockId])) {
			const ref = findParagraph(blocks, id);
			if (ref) renderer?.invalidate(ref.paragraph);
		}
		if (event.data && canEdit) {
			commit(insertText({ blocks, selection: target }, event.data, commandOptions()), {
				key: `typing:${target.focus.blockId}`
			});
			storedStyle = null;
		} else {
			pendingSelection = target;
			renderer?.render(blocks);
			restoreSelection();
		}
	}

	function moveToCell(step: 1 | -1): boolean {
		const context = tableContext(liveState());
		if (!context) return false;
		const cells = context.table.rows.flatMap((row) => row.cells);
		const current = cells.indexOf(context.table.rows[context.rowIndex].cells[context.cellIndex]);
		for (let index = current + step; index >= 0 && index < cells.length; index += step) {
			if (cells[index].vMerge === 'continue') continue;
			const id = listParagraphs(cells[index].blocks)[0]?.paragraph.id;
			if (!id) continue;
			commit({ blocks, selection: caretAt(id, 0) }, { focus: true });
			return true;
		}
		return false;
	}

	function handleKeydown(event: KeyboardEvent): void {
		const mod = event.metaKey || event.ctrlKey;
		const key = event.key.toLowerCase();
		if (mod && !event.altKey) {
			if (key === 'z') {
				event.preventDefault();
				if (event.shiftKey) redoEdit();
				else undoEdit();
				return;
			}
			if (key === 'y' && !event.shiftKey) {
				event.preventDefault();
				redoEdit();
				return;
			}
			const flags: Record<string, RunFlag> = { b: 'bold', i: 'italic', u: 'underline' };
			if (flags[key] && !event.shiftKey) {
				event.preventDefault();
				toggleFlag(flags[key]);
				return;
			}
		}
		if (event.key === 'Tab' && !mod && !event.altKey && canEdit && moveToCell(event.shiftKey ? -1 : 1)) {
			event.preventDefault();
		}
	}

	function handlePaste(event: ClipboardEvent): void {
		event.preventDefault();
		if (!canEdit) return;
		const text = event.clipboardData?.getData('text/plain') ?? '';
		const current = liveState();
		if (text && current.selection) commit(pasteText(current, text, commandOptions()));
	}

	function handleCut(event: ClipboardEvent): void {
		if (!canEdit) return;
		const current = liveState();
		if (!current.selection || isCollapsed(current.selection)) return;
		event.preventDefault();
		event.clipboardData?.setData('text/plain', document.getSelection()?.toString() ?? '');
		commit(deleteSelection(current, commandOptions()));
	}

	function handleContentClick(event: MouseEvent): void {
		const target = event.target as Element | null;
		const atom = target?.closest?.('[data-atom="image"]') as HTMLElement | null;
		const paragraph = atom?.closest('[data-kind="paragraph"]') as HTMLElement | null;
		if (!atom || !paragraph?.dataset.blockId || !contentEl?.contains(atom)) return;
		const start = Number(atom.dataset.start) || 0;
		const id = paragraph.dataset.blockId;
		commit({ blocks, selection: rangeOf(id, start, id, start + 1) }, { focus: true });
	}

	// --- Formatting -----------------------------------------------------------------

	/** With a collapsed caret, formatting is stored for the next typed text. */
	function storeStyle(patch: StylePatch, at: EditorSelection): void {
		storedStyle = { ...storedStyle, ...patch };
		selection = at;
		pendingSelection = at;
		focusEditor();
		restoreSelection();
	}

	function toggleFlag(flag: RunFlag): void {
		if (!canEdit) return;
		const current = liveState();
		if (!current.selection) return;
		if (isCollapsed(current.selection)) storeStyle({ [flag]: !effectiveStyle(current)[flag] }, current.selection);
		else commit(toggleRunFlag(current, flag, { baseStyle }), { focus: true });
	}

	function toggleScript(value: 'superscript' | 'subscript'): void {
		if (!canEdit) return;
		const current = liveState();
		if (!current.selection) return;
		if (isCollapsed(current.selection)) {
			const active = effectiveStyle(current).verticalAlign === value;
			storeStyle({ verticalAlign: active ? null : value }, current.selection);
		} else {
			commit(toggleVerticalAlign(current, value), { focus: true });
		}
	}

	function patchRun(patch: StylePatch): void {
		if (!canEdit) return;
		const current = liveState();
		if (!current.selection) return;
		if (isCollapsed(current.selection)) storeStyle(patch, current.selection);
		else commit(setRunStyle(current, patch), { focus: true });
	}

	function selectValue(event: Event): string {
		return (event.currentTarget as HTMLSelectElement | HTMLInputElement).value;
	}

	// --- Images -------------------------------------------------------------------------

	function imageInSelection(state: EditorState): ImageData | null {
		const range = state.selection;
		if (!range || range.anchor.blockId !== range.focus.blockId) return null;
		const from = Math.min(range.anchor.offset, range.focus.offset);
		if (Math.max(range.anchor.offset, range.focus.offset) - from !== 1) return null;
		const ref = findParagraph(state.blocks, range.focus.blockId);
		let offset = 0;
		for (const inline of ref?.paragraph.inlines ?? []) {
			if (offset === from && inline.type === 'image') return inline.image;
			offset += inlineLength(inline);
			if (offset > from) break;
		}
		return null;
	}

	function toBase64(bytes: Uint8Array): string {
		let binary = '';
		for (let index = 0; index < bytes.length; index += 0x8000) {
			binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
		}
		return btoa(binary);
	}

	function measureImage(url: string): Promise<{ width: number; height: number }> {
		return new Promise((resolve) => {
			let settled = false;
			const finish = (width: number, height: number) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				resolve(width > 0 && height > 0 ? { width, height } : { width: 320, height: 240 });
			};
			const img = new Image();
			img.onload = () => finish(img.naturalWidth, img.naturalHeight);
			img.onerror = () => finish(0, 0);
			// Safety net only for a decode that never settles; large images can take seconds.
			const timer = setTimeout(() => finish(0, 0), 30_000);
			img.src = url;
		});
	}

	async function handleImageFile(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0] ?? null;
		input.value = '';
		if (!file || !canEdit) return;
		const at = selection;
		const contentType = file.type || imageMimeType(file.name) || 'image/png';
		const extension = contentType === 'image/jpeg' ? 'jpeg' : contentType.split('/')[1] || 'png';
		const bytes = new Uint8Array(await file.arrayBuffer());
		const url = `data:${contentType};base64,${toBase64(bytes)}`;
		const natural = await measureImage(url);
		const width = Math.min(natural.width, contentWidthPx);
		const height = natural.height * (width / natural.width);
		const image: ImageData = {
			key: createId('img'),
			bytes,
			contentType,
			extension,
			src: url,
			widthEmu: Math.round(width * EMU_PER_PX),
			heightEmu: Math.round(height * EMU_PER_PX),
			name: file.name
		};
		if (at) selection = at;
		run((state) => insertImage(state, image, commandOptions()), { needsSelection: false });
	}

	function setImageWidth(widthPx: number): void {
		const image = selectedImage;
		if (!image || !canEdit || !Number.isFinite(widthPx) || widthPx <= 0) return;
		const width = Math.min(Math.max(16, Math.round(widthPx)), 4000);
		const ratio = image.heightEmu / image.widthEmu;
		run((state) => resizeImage(state, image.key, width * EMU_PER_PX, width * ratio * EMU_PER_PX));
	}

	// Selection frame and resize handle over the selected image.
	$effect(() => {
		const image = selectedImage;
		const root = contentEl;
		const page = pageEl;
		void blocks;
		void zoomScale;
		if (!image || !root || !page || !canEdit) {
			imageBox = null;
			return;
		}
		const img = root.querySelector(`[data-image-key="${image.key}"] img`);
		if (!img) {
			imageBox = null;
			return;
		}
		const outer = page.getBoundingClientRect();
		const rect = img.getBoundingClientRect();
		imageBox = { left: rect.left - outer.left, top: rect.top - outer.top, width: rect.width, height: rect.height };
	});

	function startResize(event: PointerEvent): void {
		const image = selectedImage;
		const img = contentEl?.querySelector<HTMLImageElement>(`[data-image-key="${image?.key}"] img`);
		if (!image || !img || !canEdit) return;
		event.preventDefault();
		const scale = zoomScale / 100;
		const startX = event.clientX;
		const startWidth = image.widthEmu / EMU_PER_PX;
		const ratio = image.heightEmu / image.widthEmu;
		const startBox = imageBox;
		let width = startWidth;
		const move = (moveEvent: PointerEvent) => {
			width = Math.min(Math.max(16, startWidth + (moveEvent.clientX - startX) / scale), 4000);
			img.style.width = `${width}px`;
			img.style.height = `${width * ratio}px`;
			if (startBox) imageBox = { ...startBox, width: width * scale, height: width * ratio * scale };
		};
		const end = () => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', end);
			window.removeEventListener('pointercancel', end);
			if (Math.round(width) !== Math.round(startWidth)) setImageWidth(width);
		};
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', end);
		window.addEventListener('pointercancel', end);
	}

	// --- Files ---------------------------------------------------------------------------

	function handleUpload(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0] ?? null;
		input.value = '';
		if (!file) return;
		// Like upstream, a new upload starts at defaultZoomScale.
		zoomScale = normalizeZoomScale(defaultZoomScale);
		upload = { file, sourceUrl: src };
	}

	function downloadBlob(blob: Blob, name: string): void {
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = name;
		anchor.rel = 'noopener';
		document.body.append(anchor);
		anchor.click();
		anchor.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
	}

	async function handleExport(): Promise<void> {
		const opened = pkg;
		if (!opened || exporting) return;
		exporting = true;
		exportError = '';
		try {
			const bytes = await exportDocxPackage(opened, blocks, editedComments);
			onExport?.(bytes);
			if (typeof URL.createObjectURL === 'function') {
				downloadBlob(new Blob([bytes as BlobPart], { type: DOCX_MIME_TYPE }), ensureDocxExtension(displayFileName));
			} else if (!onExport) {
				// Nothing would happen: say so instead of failing silently.
				throw new Error('this browser cannot save files.');
			}
		} catch (failure) {
			exportError = failure instanceof Error ? failure.message : String(failure);
		} finally {
			exporting = false;
		}
	}

	function handleToggleDark(): void {
		toggleIsDark(isDark, onIsDarkChange);
	}

	// --- Links ---------------------------------------------------------------------------

	function openLinkEditor(): void {
		if (!canEdit) return;
		const current = liveState();
		linkSelection = current.selection;
		linkDraft = getSelectedLink(current) ?? '';
		linkError = '';
		linkEditorOpen = true;
		bordersOpen = false;
		flushSync();
		linkInputEl?.focus();
	}

	function closeLinkEditor(): void {
		linkEditorOpen = false;
		linkError = '';
		if (linkSelection) selection = linkSelection;
		pendingSelection = selection;
		focusEditor();
		restoreSelection();
	}

	/** Upstream's applyLink: an empty address removes the link. */
	function applyLink(href: string | undefined): void {
		if (href !== undefined && href.trim() && !normalizeLinkHref(href)) {
			linkError = 'Use a web address, mailto: or tel: link.';
			return;
		}
		const at = linkSelection;
		linkEditorOpen = false;
		linkError = '';
		if (!canEdit || !at) return;
		commit(setLink({ blocks, selection: at }, href?.trim() || undefined, commandOptions()), { focus: true });
	}

	// --- Borders --------------------------------------------------------------------------

	function chooseBorder(preset: BorderPreset): void {
		bordersOpen = false;
		run((state) => applyBorderPreset(state, preset));
	}

	function closeBordersOnOutsidePointer(event: PointerEvent): void {
		if (bordersOpen && bordersEl && !bordersEl.contains(event.target as Node)) bordersOpen = false;
	}

	// --- Comments -------------------------------------------------------------------------

	function showComment(comment: CommentEntry): void {
		if (!comment.range) return;
		commit({ blocks, selection: comment.range }, { focus: true });
		contentEl
			?.querySelector(`[data-block-id="${comment.range.anchor.blockId}"]`)
			?.scrollIntoView?.({ block: 'center' });
	}

	/** Shows or hides the comment margin; showing it scrolls it into view when it is past the right edge. */
	function toggleComments(): void {
		showComments = !showComments;
		if (!showComments || !scrollEl) return;
		flushSync();
		const margin = scrollEl.querySelector('.docx-comments');
		if (!margin) return;
		const past = margin.getBoundingClientRect().right - scrollEl.getBoundingClientRect().right + 16;
		if (past > 0) scrollEl.scrollLeft += past;
	}

	function openCommentEditor(): void {
		if (!canEdit) return;
		commentSelection = liveState().selection;
		commentDraft = '';
		commentError = '';
		commentEditorOpen = true;
		linkEditorOpen = false;
		bordersOpen = false;
		flushSync();
		commentInputEl?.focus();
	}

	function closeCommentEditor(): void {
		commentEditorOpen = false;
		commentError = '';
		if (commentSelection) selection = commentSelection;
		pendingSelection = selection;
		focusEditor();
		restoreSelection();
	}

	/** Upstream's createComment: anchors a new comment by `author` to the selected text. */
	function submitComment(): void {
		const text = commentDraft.trim();
		if (!text) {
			commentError = 'Write a comment first.';
			return;
		}
		const at = commentSelection;
		if (!at || isCollapsed(at)) {
			commentError = 'Select the text to comment on.';
			return;
		}
		const ids = [...(pkg?.comments ?? []), ...addedComments].map((comment) => Number(comment.id) || 0);
		const id = String(Math.max(-1, ...ids) + 1);
		const name = author?.trim() || 'Author';
		const initials = name
			.split(/\s+/)
			.map((word) => word[0]?.toUpperCase() ?? '')
			.join('')
			.slice(0, 3);
		addedComments = [
			...addedComments,
			{ id, author: name, initials, date: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'), text, resolved: false }
		];
		commentEditorOpen = false;
		commentError = '';
		commit(addComment({ blocks, selection: at }, id), { focus: true });
		if (!showComments) toggleComments();
	}

	function setResolved(comment: CommentEntry, resolved: boolean): void {
		if (!canEdit) return;
		resolvedById = { ...resolvedById, [comment.id]: resolved };
	}

	/** Measures where each comment's anchor starts, in pixels from the top of the page. */
	function measureCommentAnchors(): void {
		const root = contentEl;
		const page = pageEl;
		if (!root || !page) return;
		const next: Record<string, number> = {};
		withFullLayout(root, () => {
			const pageTop = page.getBoundingClientRect().top;
			for (const comment of comments) {
				if (!comment.range) continue;
				const point = positionToDomPoint(root, comment.range.anchor);
				let box: DOMRect | undefined;
				if (point) {
					const range = document.createRange();
					range.setStart(point.node, point.offset);
					// jsdom has no Range.getBoundingClientRect; a collapsed range can also have no box.
					box = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : undefined;
				}
				if (!box || (box.top === 0 && box.height === 0)) {
					box = paragraphElement(root, comment.range.anchor.blockId)?.getBoundingClientRect();
				}
				if (box) next[comment.id] = box.top - pageTop;
			}
		});
		commentAnchors = next;
	}

	$effect(() => {
		if (!showComments || !ready) return;
		void comments;
		void zoomScale;
		const timer = setTimeout(measureCommentAnchors, 60);
		return () => clearTimeout(timer);
	});

	// --- Pages ----------------------------------------------------------------------------

	/** Top of the text area (inside the top margin) in viewport pixels. */
	function textTop(): number {
		const box = contentEl?.getBoundingClientRect();
		return (box?.top ?? 0) + (layout?.margins.top ?? 16) * (zoomScale / 100);
	}

	/**
	 * Runs `read` with every block laid out. Off-screen blocks normally skip
	 * layout (content-visibility), so their boxes would be placeholders.
	 */
	function withFullLayout<T>(root: HTMLElement, read: () => T): T {
		root.classList.add('docx-measuring');
		try {
			return read();
		} finally {
			root.classList.remove('docx-measuring');
		}
	}

	/** True for a paragraph whose section ends there and the next one starts on a new page. */
	function endsWithPageSection(block: BlockNode | undefined): boolean {
		const sectPr = block?.type === 'paragraph' ? firstChild(block.pPr, 'sectPr') : undefined;
		const type = sectPr ? wAttr(firstChild(sectPr, 'type'), 'val') : null;
		return Boolean(sectPr) && type !== 'continuous' && type !== 'nextColumn';
	}

	/**
	 * Cached per-block metrics of the last page measure, and what they were
	 * measured at. Not reactive: only measurePages reads and writes it.
	 */
	let pageCache: {
		zoom: number;
		width: number;
		doc: DocxPackage | null;
		byId: Map<string, CachedMetrics>;
	} | null = null;

	/** True when the cached metrics no longer hold: a new document, zoom or width, or columns (blocks reflow together). */
	function needsFullMeasure(): boolean {
		return (
			!pageCache ||
			pageCache.zoom !== zoomScale ||
			pageCache.width !== contentWidth ||
			pageCache.doc !== pkg ||
			Boolean(bodyColumns)
		);
	}

	/**
	 * Runs `read` with `targets` laid out (every block when null): off-screen
	 * blocks normally skip layout, so their boxes would be placeholders.
	 */
	function withLayoutOf<T>(root: HTMLElement, targets: readonly HTMLElement[] | null, read: () => T): T {
		if (!targets) return withFullLayout(root, read);
		for (const target of targets) target.setAttribute('data-measuring', '');
		try {
			return read();
		} finally {
			for (const target of targets) target.removeAttribute('data-measuring');
		}
	}

	/**
	 * Measures the pages the rail shows. Blocks whose metrics are cached and
	 * still hold are not measured again, so after an edit only the edited
	 * block and its neighbours are laid out; everything is measured when the
	 * cache is missing or stale (rail opened, document loaded, zoom or width changed).
	 */
	function measurePages(): void {
		const root = contentEl;
		if (!root) return;
		const scale = zoomScale / 100;
		const children = Array.from(root.children) as HTMLElement[];
		const keys = children.map(
			(child, index): BlockKey => ({
				id: blocks[index]?.id ?? child.dataset.blockId ?? `#${index}`,
				block: blocks[index] ?? child,
				element: child,
				hidden: Boolean(child.hidden),
				marker: child.getAttribute('data-marker')
			})
		);
		const cached = needsFullMeasure() ? null : pageCache!.byId;
		const stale = cached ? staleBlocks(keys, cached) : keys.map((_, index) => index);
		// The shown block before each block: its gap is measured from that block's bottom.
		const previousShown: number[] = [];
		let lastShown = -1;
		keys.forEach((key, index) => {
			previousShown.push(lastShown);
			if (!key.hidden) lastShown = index;
		});
		const fresh: (CachedMetrics | undefined)[] = [];
		if (stale.length > 0) {
			// Each stale shown block, and the shown block its gap is measured from.
			const isTarget: boolean[] = [];
			for (const index of stale) {
				if (keys[index].hidden) continue;
				isTarget[index] = true;
				if (previousShown[index] >= 0) isTarget[previousShown[index]] = true;
			}
			const targets = children.filter((_, index) => isTarget[index]);
			withLayoutOf(root, cached ? targets : null, () => {
				const top = textTop();
				const boxes: (DOMRect | undefined)[] = [];
				const boxOf = (index: number) => (boxes[index] ??= children[index].getBoundingClientRect());
				for (const index of stale) {
					const key = keys[index];
					if (key.hidden) {
						fresh[index] = { key, prevId: null, hidden: true, gap: 0, height: 0, innerBreaks: [] };
						continue;
					}
					const box = boxOf(index);
					const previous = previousShown[index];
					const previousBottom = previous >= 0 ? boxOf(previous).bottom : top;
					const innerBreaks = Array.from(
						children[index].querySelectorAll<HTMLElement>('[data-break="page"]'),
						(pageBreak) => (pageBreak.getBoundingClientRect().bottom - box.top) / scale
					);
					fresh[index] = {
						key,
						prevId: previous >= 0 ? keys[previous].id : null,
						hidden: false,
						gap: (box.top - previousBottom) / scale,
						height: box.height / scale,
						innerBreaks
					};
				}
			});
		}
		const entries = keys.map((key, index) => fresh[index] ?? cached!.get(key.id)!);
		const metrics = entries.map((entry, index): BlockMetrics => {
			const block = blocks[index];
			const breakBefore =
				(block?.type === 'paragraph' && onOff(firstChild(block.pPr, 'pageBreakBefore'))) ||
				endsWithPageSection(blocks[index - 1]);
			return { ...entry, breakBefore };
		});
		pageCache = { zoom: zoomScale, width: contentWidth, doc: pkg, byId: metricsById(entries) };
		const { measured, breaks } = layoutBlocks(metrics);
		pages = paginate(measured, pageTextHeight, breaks);
		railHeight = Math.max(160, (scrollEl?.clientHeight || 480) - 8);
		updateActivePage();
	}

	function updateActivePage(): void {
		if (!sidebarOpen || !scrollEl) return;
		const box = scrollEl.getBoundingClientRect();
		const middle = box.top + scrollEl.clientHeight / 2;
		activePage = pageAt((middle - textTop()) / (zoomScale / 100), pages);
	}

	function scrollToPage(pageNumber: number): void {
		activePage = pageNumber;
		const viewport = scrollEl;
		if (!viewport) return;
		const offset = textTop() - viewport.getBoundingClientRect().top;
		const pageTop = pages[pageNumber - 1]?.top ?? 0;
		viewport.scrollTop = Math.max(0, viewport.scrollTop + offset + pageTop * (zoomScale / 100) - 16);
	}

	// Pages are measured only while the rail is open. Opening it, a new
	// document, zoom or width lays out the whole document shortly after; an edit
	// measures only the changed blocks, when the browser is idle.
	$effect(() => {
		if (!sidebarOpen || !ready) {
			pageCache = null;
			return;
		}
		// Read every input up front: needsFullMeasure() can return before reading them.
		void blocks;
		void zoomScale;
		void contentWidth;
		void pkg;
		void bodyColumns;
		if (needsFullMeasure()) {
			const timer = setTimeout(measurePages, 120);
			return () => clearTimeout(timer);
		}
		return scheduleIdle(measurePages, 300);
	});

	// A new surface width (the page follows the container when the file sets
	// no page size) reflows every block, so it invalidates the cached metrics.
	$effect(() => {
		const root = contentEl;
		if (!root || !sidebarOpen || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver((entries) => {
			const width = entries.at(-1)?.contentRect.width;
			if (width !== undefined) contentWidth = Math.round(width);
		});
		observer.observe(root);
		return () => observer.disconnect();
	});

	const keepSelection = (event: MouseEvent) => event.preventDefault();
</script>

<svelte:window onpointerdown={closeBordersOnOutsidePointer} />

<svelte:document onselectionchange={handleSelectionChange} />

{#snippet icon(name: IconName)}
	<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" class="docx-icon">
		{#if name === 'undo'}
			<path d="M5 3 2 6l3 3M2 6h8a4 4 0 0 1 0 8H7" />
		{:else if name === 'redo'}
			<path d="m11 3 3 3-3 3m3-3H6a4 4 0 0 0 0 8h3" />
		{:else if name === 'left'}
			<path d="M2 4h12M2 7h8M2 10h12M2 13h8" />
		{:else if name === 'center'}
			<path d="M2 4h12M4 7h8M2 10h12M4 13h8" />
		{:else if name === 'right'}
			<path d="M2 4h12M6 7h8M2 10h12M6 13h8" />
		{:else if name === 'justify'}
			<path d="M2 4h12M2 7h12M2 10h12M2 13h12" />
		{:else if name === 'bullets'}
			<path d="M6 4h8M6 8h8M6 12h8M2.5 4h.5M2.5 8h.5M2.5 12h.5" stroke-width="2" />
		{:else if name === 'numbers'}
			<path d="M6 4h8M6 8h8M6 12h8M2 2.5h1V6M2 9h2l-2 3h2" />
		{:else if name === 'image'}
			<path d="M2 3h12v10H2zM2 11l4-4 3 3 2-2 3 3" />
		{:else if name === 'table'}
			<path d="M2 3h12v10H2zM2 6.5h12M2 10h12M6 3v10M10 3v10" />
		{:else if name === 'import'}
			<path d="M8 11V3M5 6l3-3 3 3M3 13h10" />
		{:else if name === 'download'}
			<path d="M8 3v8M5 8l3 3 3-3M3 13h10" />
		{:else if name === 'changes'}
			<path d="M3 2h7l3 3v9H3zM6 8h4M8 6v4M6 11.5h4" />
		{:else if name === 'track'}
			<path d="M3 13v-2.5L10.5 3 13 5.5 5.5 13zM9 4.5 11.5 7" />
		{:else if name === 'pages'}
			<path d="M2 3h12v10H2zM6 3v10" />
		{:else if name === 'comments'}
			<path d="M2 3h12v8H6l-3 2.5V11H2z" />
		{:else if name === 'add-comment'}
			<path d="M2 3h12v8H6l-3 2.5V11H2zM8 5v4M6 7h4" />
		{:else if name === 'link'}
			<path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5L8 4.5M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l1-1" />
		{:else if name === 'borders'}
			<path d="M2 2h12v12H2zM2 8h12M8 2v12" stroke-dasharray="1.5 1.5" />
		{:else if name === 'columns'}
			<path d="M2 3h12v10H2zM6 3v10M10 3v10" />
		{/if}
	</svg>
{/snippet}

<div
	data-testid="docx-editor"
	data-dark={isDark ? 'true' : 'false'}
	class={['docx-editor', isDark && 'dark', classProp, className].filter(Boolean).join(' ')}
>
	{#if showToolbar}
		<div class="docx-editor-toolbar" role="toolbar" aria-label="Document formatting">
			<button
				type="button"
				class="icon"
				aria-label="Toggle pages"
				title="Toggle pages"
				aria-expanded={sidebarOpen}
				disabled={!ready}
				onclick={() => (sidebarOpen = !sidebarOpen)}
			>
				{@render icon('pages')}
			</button>
			<button
				type="button"
				role="switch"
				aria-checked={isDark}
				disabled={!ready}
				onclick={handleToggleDark}
			>
				Toggle dark mode
			</button>
			<button
				type="button"
				class="icon"
				aria-label="Show tracked changes"
				title="Show tracked changes"
				aria-pressed={showTrackedChanges}
				disabled={!ready}
				onclick={() => (showTrackedChanges = !showTrackedChanges)}
			>
				{@render icon('changes')}
			</button>
			<button
				type="button"
				class="icon"
				aria-label="Show comments"
				title="Show comments"
				aria-pressed={showComments}
				disabled={!ready}
				onclick={toggleComments}
			>
				{@render icon('comments')}
			</button>
			<button
				type="button"
				class="icon"
				aria-label="Add comment"
				title="Add comment"
				aria-haspopup="dialog"
				aria-expanded={commentEditorOpen}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={openCommentEditor}
			>
				{@render icon('add-comment')}
			</button>
			<button
				type="button"
				class="icon"
				aria-label="Track changes"
				title="Track changes (suggesting mode)"
				aria-pressed={trackChanges}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() => (trackChanges = !trackChanges)}
			>
				{@render icon('track')}
			</button>
			<!-- Like upstream's Import DOCX: disabled only while a document is importing. -->
			<button
				type="button"
				class="icon"
				aria-label="Import DOCX"
				title="Import DOCX"
				disabled={status === 'loading'}
				onclick={() => fileInputEl?.click()}
			>
				{@render icon('import')}
			</button>
			<button
				type="button"
				class="icon"
				aria-label="Download DOCX"
				title="Download DOCX"
				aria-busy={exporting}
				disabled={!ready || exporting}
				onclick={handleExport}
			>
				{@render icon('download')}
			</button>
			<span class="docx-separator" aria-hidden="true"></span>
			<button
				type="button"
				class="icon"
				aria-label="Undo"
				title="Undo"
				disabled={!canEdit || !canUndo(history)}
				onmousedown={keepSelection}
				onclick={undoEdit}
			>
				{@render icon('undo')}
			</button>
			<button
				type="button"
				class="icon"
				aria-label="Redo"
				title="Redo"
				disabled={!canEdit || !canRedo(history)}
				onmousedown={keepSelection}
				onclick={redoEdit}
			>
				{@render icon('redo')}
			</button>
			<span class="docx-separator" aria-hidden="true"></span>
			<select
				aria-label="Paragraph style"
				title="Paragraph style"
				value={styleValue}
				disabled={!canEdit}
				onchange={(event) => {
					const value = selectValue(event);
					run((state) => setParagraphStyle(state, value === defaultStyleId ? undefined : value));
				}}
			>
				{#each styleChoices as option (option.id)}
					<option value={option.id}>{option.label}</option>
				{/each}
			</select>
			<select
				aria-label="Font family"
				title="Font family"
				value={fontValue}
				disabled={!canEdit}
				onchange={(event) => patchRun({ fontFamily: selectValue(event) || null })}
			>
				{#if !fontValue}
					<option value="">Font</option>
				{/if}
				{#each fontChoices as family (family)}
					<option value={family}>{family}</option>
				{/each}
			</select>
			<select
				aria-label="Font size"
				title="Font size"
				value={sizeValue}
				disabled={!canEdit}
				onchange={(event) => patchRun({ fontSizePt: Number(selectValue(event)) || null })}
			>
				{#if !sizeValue}
					<option value="">Size</option>
				{/if}
				{#each sizeChoices as size (size)}
					<option value={String(size)}>{size} pt</option>
				{/each}
			</select>
			<select
				aria-label="Line spacing"
				title="Line spacing"
				value={lineValue}
				disabled={!canEdit}
				onchange={(event) => {
					const value = Number(selectValue(event));
					if (value > 0) run((state) => setLineSpacing(state, value));
				}}
			>
				{#if !lineValue}
					<option value="">Spacing</option>
				{/if}
				{#each lineChoices as spacing (spacing)}
					<option value={String(spacing)}>{spacing}x</option>
				{/each}
			</select>
			<span class="docx-separator" aria-hidden="true"></span>
			<button
				type="button"
				class="icon"
				aria-label="Bold"
				title="Bold"
				aria-pressed={displayStyle.bold}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() => toggleFlag('bold')}><b>B</b></button
			>
			<button
				type="button"
				class="icon"
				aria-label="Italic"
				title="Italic"
				aria-pressed={displayStyle.italic}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() => toggleFlag('italic')}><i>I</i></button
			>
			<button
				type="button"
				class="icon"
				aria-label="Underline"
				title="Underline"
				aria-pressed={displayStyle.underline}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() => toggleFlag('underline')}><u>U</u></button
			>
			<button
				type="button"
				class="icon"
				aria-label="Strikethrough"
				title="Strikethrough"
				aria-pressed={displayStyle.strike}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() => toggleFlag('strike')}><s>S</s></button
			>
			<button
				type="button"
				class="icon"
				aria-label="Superscript"
				title="Superscript"
				aria-pressed={displayStyle.verticalAlign === 'superscript'}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() => toggleScript('superscript')}>x<sup>2</sup></button
			>
			<button
				type="button"
				class="icon"
				aria-label="Subscript"
				title="Subscript"
				aria-pressed={displayStyle.verticalAlign === 'subscript'}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() => toggleScript('subscript')}>x<sub>2</sub></button
			>
			<span class="docx-separator" aria-hidden="true"></span>
			<input
				type="color"
				class="docx-color"
				aria-label="Text color"
				title="Text color"
				value={displayStyle.color ?? '#000000'}
				disabled={!canEdit}
				onchange={(event) => patchRun({ color: selectValue(event).toLowerCase() })}
			/>
			<select
				aria-label="Highlight color"
				title="Highlight color"
				value={highlightValue}
				disabled={!canEdit}
				onchange={(event) => patchRun({ highlight: selectValue(event) || null })}
			>
				<option value="">No highlight</option>
				{#each HIGHLIGHT_COLORS as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
				{#if highlightValue && !HIGHLIGHT_COLORS.some((option) => option.value === highlightValue)}
					<option value={highlightValue}>{highlightValue}</option>
				{/if}
			</select>
			<button
				type="button"
				class="icon"
				aria-label="Link"
				title="Link"
				aria-haspopup="dialog"
				aria-expanded={linkEditorOpen}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={openLinkEditor}
			>
				{@render icon('link')}
			</button>
			<span class="docx-separator" aria-hidden="true"></span>
			{#each ALIGN_BUTTONS as [value, label] (value)}
				<button
					type="button"
					class="icon"
					aria-label={label}
					title={label}
					aria-pressed={alignValue === value}
					disabled={!canEdit}
					onmousedown={keepSelection}
					onclick={() => run((state) => setAlignment(state, value))}
				>
					{@render icon(value)}
				</button>
			{/each}
			<span class="docx-separator" aria-hidden="true"></span>
			<button
				type="button"
				class="icon"
				aria-label="Bulleted list"
				title="Bulleted list"
				aria-pressed={listValue === 'bullet'}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() =>
					run((state) =>
						toggleList(state, 'bullet', { bulletNumId: pkg?.numbering.bulletNumId })
					)}
			>
				{@render icon('bullets')}
			</button>
			<button
				type="button"
				class="icon"
				aria-label="Numbered list"
				title="Numbered list"
				aria-pressed={listValue === 'number'}
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() =>
					run((state) =>
						toggleList(state, 'number')
					)}
			>
				{@render icon('numbers')}
			</button>
			<span class="docx-separator" aria-hidden="true"></span>
			<div class="docx-menu" bind:this={bordersEl}>
				<button
					type="button"
					aria-haspopup="menu"
					aria-expanded={bordersOpen}
					disabled={!canEdit}
					onmousedown={keepSelection}
					onclick={() => (bordersOpen = !bordersOpen)}
				>
					{@render icon('borders')}
					{borderTriggerLabel}
				</button>
				{#if bordersOpen && canEdit}
					<div
						class="docx-menu-list"
						role="menu"
						aria-label="Borders"
						tabindex="-1"
						onkeydown={(event) => {
							if (event.key === 'Escape') bordersOpen = false;
						}}
					>
						{#each BORDER_OPTIONS as option (option.id)}
							{#if option.separatorBefore}
								<span class="docx-menu-separator" role="separator"></span>
							{/if}
							<button
								type="button"
								role="menuitemcheckbox"
								aria-checked={activeBorders[option.id]}
								disabled={option.tableOnly && currentBorderContext !== 'table'}
								onmousedown={keepSelection}
								onclick={() => chooseBorder(option.id)}
							>
								<span class="docx-menu-check" aria-hidden="true">{activeBorders[option.id] ? '✓' : ''}</span>
								{option.label}
							</button>
						{/each}
					</div>
				{/if}
			</div>
			<span class="docx-separator" aria-hidden="true"></span>
			<button
				type="button"
				class="icon"
				aria-label="Insert image"
				title="Insert image"
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() => imageInputEl?.click()}
			>
				{@render icon('image')}
			</button>
			<button
				type="button"
				class="icon"
				aria-label="Insert table"
				title="Insert table"
				disabled={!canEdit}
				onmousedown={keepSelection}
				onclick={() =>
					run((state) => insertTable(state, 3, 3, { widthTwips: contentWidthPx * TWIPS_PER_PX }), {
						needsSelection: false
					})}
			>
				{@render icon('table')}
			</button>
			<!-- Like upstream, a read-only indicator of the caret section's columns. -->
			<span class="docx-columns" title="Section columns" class:disabled={!ready}>
				{@render icon('columns')}
				{activeColumns ? `${activeColumns.count} cols` : '1 col'}
			</span>
			<span class="docx-separator" aria-hidden="true"></span>
			<button
				type="button"
				aria-label="Zoom out"
				title="Zoom out"
				disabled={!ready || zoomIndex <= 0}
				onclick={() => (zoomScale = ZOOM_OPTIONS[zoomIndex - 1])}
			>
				−
			</button>
			<select aria-label="Zoom level" disabled={!ready} bind:value={zoomScale}>
				{#each ZOOM_OPTIONS as value (value)}
					<option {value}>{value}%</option>
				{/each}
			</select>
			<button
				type="button"
				aria-label="Zoom in"
				title="Zoom in"
				disabled={!ready || zoomIndex >= ZOOM_OPTIONS.length - 1}
				onclick={() => (zoomScale = ZOOM_OPTIONS[zoomIndex + 1])}
			>
				+
			</button>
			{#if table && canEdit}
				<div class="docx-context" role="group" aria-label="Table">
					<span class="docx-context-label">Table</span>
					<button type="button" onmousedown={keepSelection} onclick={() => run((state) => insertTableRow(state, 'above'))}>
						Insert row above
					</button>
					<button type="button" onmousedown={keepSelection} onclick={() => run((state) => insertTableRow(state, 'below'))}>
						Insert row below
					</button>
					<button type="button" onmousedown={keepSelection} onclick={() => run((state) => insertTableColumn(state, 'left'))}>
						Insert column left
					</button>
					<button type="button" onmousedown={keepSelection} onclick={() => run((state) => insertTableColumn(state, 'right'))}>
						Insert column right
					</button>
					<button type="button" onmousedown={keepSelection} onclick={() => run(deleteTableRow)}>Delete row</button>
					<button type="button" onmousedown={keepSelection} onclick={() => run(deleteTableColumn)}>Delete column</button>
					<button type="button" onmousedown={keepSelection} onclick={() => run(deleteTable)}>Delete table</button>
				</div>
			{/if}
			{#if selectedImage && canEdit}
				<div class="docx-context" role="group" aria-label="Image">
					<span class="docx-context-label">Image</span>
					<label class="docx-field">
						Width
						<input
							type="number"
							aria-label="Image width"
							min="16"
							max="4000"
							value={Math.round(selectedImage.widthEmu / EMU_PER_PX)}
							onchange={(event) => setImageWidth(Number(selectValue(event)))}
						/>
						px
					</label>
				</div>
			{/if}
		</div>
		{#if exportError}
			<p class="docx-editor-notice" role="alert">Download failed: {exportError}</p>
		{/if}
	{/if}
	<input
		bind:this={fileInputEl}
		data-testid="docx-editor-upload-input"
		type="file"
		accept={DOCX_UPLOAD_ACCEPT}
		hidden
		onchange={handleUpload}
	/>
	<input
		bind:this={imageInputEl}
		data-testid="docx-editor-image-input"
		type="file"
		accept={IMAGE_UPLOAD_ACCEPT}
		hidden
		onchange={handleImageFile}
	/>
	{#if status === 'idle'}
		<div class="docx-editor-empty">
			<p>Upload a DOCX to edit</p>
			<p class="docx-state-hint">
				Pass a DOCX URL with the <code>src</code> prop or upload a file.
			</p>
			<button type="button" onclick={() => fileInputEl?.click()}>Upload DOCX</button>
		</div>
	{:else if status === 'loading'}
		<div class="docx-editor-empty" data-testid="docx-editor-loading">
			<p>Loading document…</p>
		</div>
	{:else if status === 'error'}
		<div class="docx-editor-empty" data-testid="docx-editor-error" role="alert">
			<p>Unable to edit DOCX</p>
			<p class="docx-state-hint">{errorMessage}</p>
		</div>
	{/if}
	<div class="docx-editor-body" hidden={!ready}>
		<div class="docx-editor-shell" {@attach shell.ref}>
			<DocumentViewerThumbnailSidebar inline={sidebarInline} open={sidebarOpen && ready} {isDark}>
				{#if sidebarOpen && ready}
					<DocxPageRail
						{pages}
						{activePage}
						{displayFileName}
						source={contentEl}
						pageWidth={layout?.widthPx ?? 816}
						pageHeight={layout?.heightPx ?? 1056}
						margins={layout?.margins ?? { top: 16, right: 16, bottom: 16, left: 16 }}
						height={railHeight}
						{isDark}
						onSelect={scrollToPage}
					/>
				{/if}
			</DocumentViewerThumbnailSidebar>
			{#if linkEditorOpen}
				<div class="docx-link-editor" role="dialog" aria-label="Edit link">
					<input
						bind:this={linkInputEl}
						type="url"
						aria-label="Link URL"
						placeholder="https://example.com"
						aria-invalid={linkError ? 'true' : undefined}
						aria-describedby={linkError ? 'docx-link-error' : undefined}
						bind:value={linkDraft}
						onkeydown={(event) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								applyLink(linkDraft);
							} else if (event.key === 'Escape') {
								event.preventDefault();
								closeLinkEditor();
							}
						}}
					/>
					<button type="button" onclick={() => applyLink(linkDraft)}>Apply</button>
					<button type="button" onclick={() => applyLink(undefined)}>Clear</button>
					{#if linkError}
						<p id="docx-link-error" class="docx-link-error" role="alert">{linkError}</p>
					{/if}
				</div>
			{/if}
			{#if commentEditorOpen}
				<div class="docx-link-editor" role="dialog" aria-label="Add comment">
					<textarea
						bind:this={commentInputEl}
						aria-label="Comment text"
						placeholder="Add a comment"
						rows="3"
						aria-invalid={commentError ? 'true' : undefined}
						aria-describedby={commentError ? 'docx-comment-error' : undefined}
						bind:value={commentDraft}
						onkeydown={(event) => {
							if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
								event.preventDefault();
								submitComment();
							} else if (event.key === 'Escape') {
								event.preventDefault();
								closeCommentEditor();
							}
						}}
					></textarea>
					<button type="button" onclick={submitComment}>Comment</button>
					<button type="button" onclick={closeCommentEditor}>Cancel</button>
					{#if commentError}
						<p id="docx-comment-error" class="docx-link-error" role="alert">{commentError}</p>
					{/if}
				</div>
			{/if}
			<div class="docx-editor-scroll" bind:this={scrollEl} onscroll={updateActivePage}>
				<div class="docx-editor-page" bind:this={pageEl}>
					<div
						bind:this={contentEl}
						data-testid="docx-editor-content"
						class="docx-editor-content"
						style={`zoom: ${zoomScale}%;` +
							(layout
								? ` width: ${layout.widthPx}px; min-height: ${layout.heightPx}px; padding: ${layout.margins.top}px ${layout.margins.right}px ${layout.margins.bottom}px ${layout.margins.left}px;`
								: '') +
							(bodyColumns ? ` column-count: ${bodyColumns.count}; column-gap: ${bodyColumns.gapPx}px;` : '')}
						contenteditable={canEdit ? 'true' : 'false'}
						spellcheck="true"
						role="textbox"
						tabindex="0"
						aria-label="Document editor"
						aria-multiline="true"
						aria-readonly={!canEdit}
						onbeforeinput={handleBeforeInput}
						oncompositionstart={handleCompositionStart}
						oncompositionend={handleCompositionEnd}
						onkeydown={handleKeydown}
						onpaste={handlePaste}
						oncut={handleCut}
						onclick={handleContentClick}
						ondrop={(event) => event.preventDefault()}
						ondragstart={(event) => event.preventDefault()}
					></div>
					{#if imageBox}
						<div
							class="docx-image-frame"
							style={`left: ${imageBox.left}px; top: ${imageBox.top}px; width: ${imageBox.width}px; height: ${imageBox.height}px;`}
							aria-hidden="true"
						>
							<span class="docx-image-handle" role="presentation" onpointerdown={startResize}></span>
						</div>
					{/if}
					{#if showComments}
						<DocxCommentsPanel
							{comments}
							anchors={commentAnchors}
							onSelect={showComment}
							onResolve={canEdit ? setResolved : undefined}
						/>
					{/if}
				</div>
			</div>
		</div>
		{#if showTrackedChanges}
			<DocxChangesPanel
				{changes}
				disabled={!canEdit}
				onAccept={(id) => run((state) => acceptChange(state, id), { needsSelection: false })}
				onReject={(id) => run((state) => rejectChange(state, id), { needsSelection: false })}
				onAcceptAll={() => run(acceptAllChanges, { needsSelection: false })}
				onRejectAll={() => run(rejectAllChanges, { needsSelection: false })}
			/>
		{/if}
	</div>
</div>

<style>
	.docx-editor {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		color: #111827;
		background: #ffffff;
		border: 1px solid #e5e7eb;
		border-radius: 0.5rem;
		padding: 0.75rem;
	}
	.docx-editor.dark {
		color: #f3f4f6;
		background: #111827;
		border-color: #374151;
	}
	.docx-editor-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem;
	}
	.docx-editor-toolbar button,
	.docx-editor-toolbar select,
	.docx-field input {
		font: inherit;
		font-size: 0.8125rem;
		height: 1.875rem;
		padding: 0 0.5rem;
		border: 1px solid #d1d5db;
		border-radius: 0.375rem;
		background: #f9fafb;
		color: inherit;
	}
	.docx-editor-toolbar button.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.875rem;
		padding: 0 0.375rem;
	}
	.docx-editor-toolbar button[aria-pressed='true'] {
		background: #dbeafe;
		border-color: #93c5fd;
	}
	.docx-editor.dark .docx-editor-toolbar button,
	.docx-editor.dark .docx-editor-toolbar select,
	.docx-editor.dark .docx-field input {
		background: #1f2937;
		border-color: #4b5563;
	}
	.docx-editor.dark .docx-editor-toolbar button[aria-pressed='true'] {
		background: #1e3a8a;
		border-color: #3b82f6;
	}
	.docx-editor-toolbar button:disabled,
	.docx-editor-toolbar select:disabled,
	.docx-color:disabled {
		opacity: 0.5;
	}
	.docx-icon {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.docx-separator {
		width: 1px;
		height: 1.25rem;
		margin: 0 0.25rem;
		background: #d1d5db;
	}
	.docx-editor.dark .docx-separator {
		background: #4b5563;
	}
	.docx-color {
		width: 2rem;
		height: 1.875rem;
		padding: 0.125rem;
		border: 1px solid #d1d5db;
		border-radius: 0.375rem;
		background: transparent;
	}
	.docx-menu {
		position: relative;
	}
	.docx-menu > button {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
	}
	.docx-menu-list {
		position: absolute;
		top: calc(100% + 0.25rem);
		left: 0;
		z-index: 40;
		display: flex;
		flex-direction: column;
		width: 14rem;
		padding: 0.25rem;
		border: 1px solid #e5e7eb;
		border-radius: 0.5rem;
		background: #ffffff;
		box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1);
	}
	.docx-editor.dark .docx-menu-list {
		background: #1f2937;
		border-color: #374151;
	}
	.docx-editor-toolbar .docx-menu-list button {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		border: 0;
		background: transparent;
		text-align: left;
	}
	.docx-editor-toolbar .docx-menu-list button:hover:not(:disabled) {
		background: rgb(0 0 0 / 6%);
	}
	.docx-editor.dark .docx-editor-toolbar .docx-menu-list button:hover:not(:disabled) {
		background: rgb(255 255 255 / 8%);
	}
	.docx-menu-check {
		width: 1rem;
	}
	.docx-menu-separator {
		height: 1px;
		margin: 0.25rem 0;
		background: #e5e7eb;
	}
	.docx-editor.dark .docx-menu-separator {
		background: #374151;
	}
	.docx-columns {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0 0.375rem;
		font-size: 0.75rem;
		opacity: 0.75;
		white-space: nowrap;
	}
	.docx-columns.disabled {
		opacity: 0.4;
	}
	.docx-link-editor {
		position: absolute;
		top: 0.75rem;
		left: 50%;
		z-index: 50;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		width: min(420px, calc(100% - 2rem));
		padding: 0.5rem;
		border: 1px solid #e5e7eb;
		border-radius: 0.5rem;
		background: #ffffff;
		box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1);
		translate: -50% 0;
	}
	.docx-editor.dark .docx-link-editor {
		background: #1f2937;
		border-color: #374151;
	}
	.docx-link-editor input {
		flex: 1 1 12rem;
		min-width: 0;
		height: 1.875rem;
		padding: 0 0.5rem;
		border: 1px solid #d1d5db;
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 0.8125rem;
	}
	.docx-link-editor button {
		height: 1.875rem;
		padding: 0 0.625rem;
		border: 1px solid #d1d5db;
		border-radius: 0.375rem;
		background: #f9fafb;
		color: inherit;
		font: inherit;
		font-size: 0.8125rem;
	}
	.docx-editor.dark .docx-link-editor button,
	.docx-editor.dark .docx-link-editor input {
		background: #111827;
		border-color: #4b5563;
	}
	.docx-link-editor textarea {
		flex: 1 1 100%;
		padding: 0.375rem 0.5rem;
		border: 1px solid #d1d5db;
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 0.8125rem;
		resize: vertical;
	}
	.docx-editor.dark .docx-link-editor textarea {
		background: #111827;
		border-color: #4b5563;
	}
	.docx-link-error {
		flex-basis: 100%;
		margin: 0;
		font-size: 0.75rem;
		color: #b91c1c;
	}
	.docx-editor.dark .docx-link-error {
		color: #f87171;
	}
	.docx-context {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem;
		flex-basis: 100%;
		padding-top: 0.25rem;
	}
	.docx-context-label {
		font-size: 0.75rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		opacity: 0.7;
		margin-right: 0.25rem;
	}
	.docx-field {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		font-size: 0.8125rem;
	}
	.docx-field input {
		width: 5rem;
	}
	.docx-editor-notice {
		margin: 0;
		font-size: 0.8125rem;
		color: #b91c1c;
	}
	.docx-editor.dark .docx-editor-notice {
		color: #f87171;
	}
	.docx-editor-empty {
		padding: 2rem 1rem;
		text-align: center;
	}
	.docx-state-hint {
		font-size: 0.875rem;
		opacity: 0.75;
	}
	.docx-editor-body {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0.75rem;
	}
	.docx-editor-body[hidden] {
		display: none;
	}
	.docx-editor-shell {
		position: relative;
		display: flex;
		flex: 1 1 32rem;
		min-width: 0;
		overflow: hidden;
		border-radius: 0.375rem;
	}
	.docx-editor-scroll {
		flex: 1 1 auto;
		min-width: 0;
		max-height: 80vh;
		overflow: auto;
		padding: 1rem;
		border-radius: 0.375rem;
		background: #f3f4f6;
	}
	.docx-editor.dark .docx-editor-scroll {
		background: #030712;
	}
	/* The page, and the comment margin beside it when comments are shown. */
	.docx-editor-page {
		position: relative;
		display: flex;
		align-items: flex-start;
		gap: 1rem;
		width: max-content;
		max-width: none;
		margin: 0 auto;
	}
	.docx-editor-content {
		box-sizing: border-box;
		min-height: 16rem;
		padding: 1rem;
		background: #ffffff;
		color: #111827;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
		font-family: Calibri, Carlito, sans-serif;
		font-size: 11pt;
		line-height: 1.25;
		overflow-wrap: break-word;
	}
	.docx-editor-content:focus {
		outline: 2px solid #3b82f6;
		outline-offset: 2px;
	}
	.docx-editor.dark .docx-editor-content {
		background: #111827;
		color: #f3f4f6;
	}
	/* Blocks are created by render.ts, outside Svelte's scoping. */
	.docx-editor-content > :global([data-block-id]) {
		content-visibility: auto;
		contain-intrinsic-size: auto 1.5em;
	}
	/* Set while the page rail measures the whole document, or just the blocks an edit changed. */
	.docx-editor-content:global(.docx-measuring) > :global([data-block-id]),
	.docx-editor-content > :global([data-block-id][data-measuring]) {
		content-visibility: visible;
	}
	.docx-editor-content :global(p[data-kind='paragraph']) {
		position: relative;
		margin: 0 0 0.5em;
		white-space: pre-wrap;
		tab-size: 4;
	}
	.docx-editor-content :global(p[data-heading]) {
		margin-top: 0.75em;
	}
	.docx-editor-content :global(p[data-marker]::before) {
		content: attr(data-marker);
		display: inline-block;
		width: 1.5em;
		margin-left: -1.5em;
	}
	.docx-editor-content :global(p[data-mark-change]::after) {
		content: '¶';
		margin-left: 0.15em;
		padding: 0 0.1em;
		user-select: none;
	}
	.docx-editor-content :global(p[data-mark-change='insertion']::after) {
		color: #15803d;
		background-color: rgb(34 197 94 / 0.16);
	}
	.docx-editor-content :global(p[data-mark-change='deletion']::after) {
		color: #dc2626;
		background-color: rgb(239 68 68 / 0.14);
		text-decoration: line-through;
	}
	.docx-editor-content :global(table[data-kind='table']) {
		border-collapse: collapse;
		table-layout: fixed;
		margin: 0 0 0.5em;
	}
	.docx-editor-content :global(td) {
		border: 1px solid #9ca3af;
		padding: 2px 6px;
		vertical-align: top;
	}
	.docx-editor-content :global(td p[data-kind='paragraph']) {
		margin: 0;
	}
	.docx-editor-content :global(div[data-kind='opaque']) {
		margin: 0 0 0.5em;
		padding: 0.25rem 0.5rem;
		border: 1px dashed #9ca3af;
		border-radius: 0.25rem;
		color: #4b5563;
		background: #f9fafb;
		cursor: default;
	}
	.docx-editor.dark .docx-editor-content :global(div[data-kind='opaque']) {
		color: #d1d5db;
		background: #1f2937;
	}
	.docx-editor-content :global([data-atom='image'] img) {
		vertical-align: bottom;
		max-width: none;
		cursor: pointer;
	}
	.docx-editor-content :global([data-atom='image'][data-placeholder]) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px dashed #9ca3af;
		font-size: 0.75rem;
	}
	.docx-editor-content :global([data-atom='opaque']) {
		padding: 0 0.125rem;
		border-radius: 0.125rem;
		background: rgb(107 114 128 / 0.15);
		font-size: 0.85em;
	}
	.docx-editor-content :global([data-opaque='footnoteReference']),
	.docx-editor-content :global([data-opaque='endnoteReference']) {
		vertical-align: super;
		font-size: 0.7em;
		background: none;
	}
	.docx-editor-content :global([data-opaque='br']) {
		display: block;
		margin: 0.5em 0;
		border-top: 1px dashed #9ca3af;
		background: none;
		text-align: center;
		font-size: 0.7em;
		opacity: 0.7;
	}
	.docx-editor-content :global([data-link]) {
		color: #0563c1;
		text-decoration-line: underline;
	}
	.docx-editor-content :global([data-change='insertion']) {
		background-color: rgb(34 197 94 / 0.16);
		text-decoration-color: #15803d;
	}
	.docx-editor-content :global([data-change='deletion']) {
		background-color: rgb(239 68 68 / 0.14);
		text-decoration-color: #dc2626;
	}
	.docx-image-frame {
		position: absolute;
		box-sizing: border-box;
		border: 2px solid #3b82f6;
		pointer-events: none;
	}
	.docx-image-handle {
		position: absolute;
		right: -6px;
		bottom: -6px;
		width: 10px;
		height: 10px;
		border: 2px solid #ffffff;
		border-radius: 2px;
		background: #3b82f6;
		cursor: nwse-resize;
		pointer-events: auto;
		touch-action: none;
	}
</style>
