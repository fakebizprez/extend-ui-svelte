<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	The editing layer over the previewed page. Upstream draws annotations with
	EmbedPDF's annotation plugin; this port draws them as SVG in page space
	(the overlay turns with the page) and handles the pointer itself: drawing
	with the active tool, text selection for markup and redaction, and
	selecting, moving and resizing annotations. Each annotation gets an
	invisible button so it can be picked with the keyboard too.
-->
<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import {
		annotationLabel,
		formToolSpec,
		SELECTION_COLOR,
		TEXT_BOX_SIZE,
		toolGesture,
		type PdfEditorLayerShape,
		type PdfEditorTool,
		type PdfEditorToolStyle
	} from './constants.js';
	import {
		annotationBounds,
		boundingRect,
		boundingRectOfPoints,
		caretPoints,
		caretRect,
		clientToPagePoint,
		inflateRect,
		rectFromPoints,
		selectionPageRects
	} from './geometry.js';
	import { FORM_FIELD_SIZES } from './form-design.js';
	import type { PdfEditorAnnotation, PdfEditorPoint, PdfEditorRect, PdfEditorRedaction } from './types.js';

	interface Props {
		/** Page size in page space at scale 1. */
		pageSize: { width: number; height: number };
		scale: number;
		/** Extra clockwise rotation the page is shown with. */
		rotation: number;
		/** Annotations of this page, in paint order. */
		annotations: readonly PdfEditorAnnotation[];
		selectedIds?: readonly string[];
		/** Active tool; 'select' picks and moves annotations. */
		tool?: PdfEditorTool;
		/** Style of the active tool, for the drawing preview and new text boxes. */
		toolStyle?: PdfEditorToolStyle;
		/** Whether annotations can be picked, moved and resized. */
		editable?: boolean;
		/** Pending redaction marks of this page. */
		redactions?: readonly PdfEditorRedaction[];
		/** The mark picked in the Redactions panel. */
		activeRedactionId?: string | null;
		/** Applied redaction boxes of this page: shown as solid black. */
		redactedRects?: readonly PdfEditorRect[];
		onShape?: (shape: PdfEditorLayerShape) => void;
		onSelect?: (ids: string[]) => void;
		onMove?: (id: string, dx: number, dy: number) => void;
		onResize?: (id: string, rect: PdfEditorRect) => void;
		onTextChange?: (id: string, text: string) => void;
	}

	let {
		pageSize,
		scale,
		rotation,
		annotations,
		selectedIds = [],
		tool = 'select',
		toolStyle = { color: '#111827', opacity: 1, strokeWidth: 2, fontSize: 14 },
		editable = false,
		redactions = [],
		activeRedactionId = null,
		redactedRects = [],
		onShape,
		onSelect,
		onMove,
		onResize,
		onTextChange
	}: Props = $props();

	type Corner = 'nw' | 'ne' | 'sw' | 'se';
	type Gesture =
		| { type: 'draw'; start: PdfEditorPoint; current: PdfEditorPoint; points: PdfEditorPoint[] }
		| { type: 'move'; id: string; start: PdfEditorPoint; dx: number; dy: number }
		| { type: 'resize'; id: string; fixed: PdfEditorPoint; rect: PdfEditorRect };

	const RESIZABLE = new Set(['square', 'circle', 'freeText', 'signature', 'initials', 'ink', 'inkHighlighter', 'textComment', 'stamp', 'link']);
	const MIN_HIT = 8;

	let layer: HTMLDivElement | null = $state(null);
	let gesture: Gesture | null = $state(null);
	let textDraft: { id?: string; rect: PdfEditorRect; value: string; fontSize: number; color: string } | null =
		$state(null);

	const gestureKind = $derived(toolGesture(tool));
	const drawing = $derived(
		gestureKind === 'freehand' ||
			gestureKind === 'box' ||
			gestureKind === 'line' ||
			gestureKind === 'text' ||
			gestureKind === 'point' ||
			gestureKind === 'vertices' ||
			gestureKind === 'text-or-box'
	);

	// Combined Redact: while the pointer hovers text, the draw surface lets presses through to the text layer.
	let overText = $state(false);

	function isOverText(x: number, y: number): boolean {
		const hits = document.elementsFromPoint?.(x, y) ?? [];
		return hits.some((element) => element.tagName === 'SPAN' && !!element.closest('.pdf-text-layer'));
	}

	$effect(() => {
		if (gestureKind !== 'text-or-box') {
			overText = false;
			return;
		}
		const handle = (event: PointerEvent) => {
			// Keep the choice made at the press until the button is released.
			if (event.buttons === 0 && !gesture) overText = isOverText(event.clientX, event.clientY);
		};
		document.addEventListener('pointermove', handle);
		return () => document.removeEventListener('pointermove', handle);
	});

	// Polyline and polygon: clicks add vertices, a double-click or Enter finishes, Escape cancels.
	let vertices: PdfEditorPoint[] = $state([]);
	let hover: PdfEditorPoint | null = $state(null);

	$effect.pre(() => {
		void tool;
		vertices = [];
		hover = null;
	});

	function addVertex(event: PointerEvent): void {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).focus({ preventScroll: true });
		const point = toPage(event);
		const last = vertices[vertices.length - 1];
		// The second press of a double-click lands on the same spot.
		if (last && Math.abs(last.x - point.x) < 1 && Math.abs(last.y - point.y) < 1) return;
		vertices = [...vertices, point];
	}

	function finishVertices(): void {
		const done = vertices;
		vertices = [];
		hover = null;
		if (done.length < (tool === 'polygon' ? 3 : 2)) return;
		onShape?.({ tool, rect: boundingRectOfPoints(done), vertices: done });
	}

	function handleSurfaceKeyDown(event: KeyboardEvent): void {
		if (gestureKind !== 'vertices') return;
		if (event.key === 'Enter') {
			event.preventDefault();
			event.stopPropagation();
			finishVertices();
		} else if (event.key === 'Escape' && vertices.length) {
			event.preventDefault();
			event.stopPropagation();
			vertices = [];
			hover = null;
		}
	}
	const picking = $derived(editable && tool === 'select');
	const selected = $derived(new Set(selectedIds));
	const single = $derived(
		selectedIds.length === 1 ? annotations.find((item) => item.id === selectedIds[0]) : undefined
	);

	function toPage(event: { clientX: number; clientY: number }): PdfEditorPoint {
		const box = layer?.getBoundingClientRect() ?? { left: 0, top: 0 };
		const point = clientToPagePoint({ x: event.clientX, y: event.clientY }, box, scale, rotation, pageSize);
		return {
			x: Math.min(Math.max(point.x, 0), pageSize.width),
			y: Math.min(Math.max(point.y, 0), pageSize.height)
		};
	}

	let stopTracking: (() => void) | null = null;

	/** Follow the pointer on the window until it is released. */
	function track(): void {
		stopTracking?.();
		const move = (event: PointerEvent) => updateGesture(toPage(event));
		const up = (event: PointerEvent) => {
			stop();
			finishGesture(toPage(event));
		};
		const cancel = () => {
			stop();
			gesture = null;
		};
		const stop = () => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', cancel);
			stopTracking = null;
		};
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', cancel);
		stopTracking = stop;
	}

	$effect(() => () => stopTracking?.());

	function startDraw(event: PointerEvent): void {
		if (event.button !== 0) return;
		event.preventDefault();
		commitText();
		const point = toPage(event);
		gesture = { type: 'draw', start: point, current: point, points: [point] };
		track();
	}

	function startMove(event: PointerEvent, item: PdfEditorAnnotation): void {
		if (event.button !== 0 || !picking) return;
		event.stopPropagation();
		if (!event.shiftKey && !selected.has(item.id)) onSelect?.([item.id]);
		gesture = { type: 'move', id: item.id, start: toPage(event), dx: 0, dy: 0 };
		track();
	}

	function startResize(event: PointerEvent, item: PdfEditorAnnotation, corner: Corner): void {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		const rect = item.rect;
		const fixed = {
			x: corner === 'nw' || corner === 'sw' ? rect.x + rect.width : rect.x,
			y: corner === 'nw' || corner === 'ne' ? rect.y + rect.height : rect.y
		};
		gesture = { type: 'resize', id: item.id, fixed, rect };
		track();
	}

	function updateGesture(point: PdfEditorPoint): void {
		const current = gesture;
		if (!current) return;
		if (current.type === 'draw') {
			const last = current.points[current.points.length - 1];
			const points = last && last.x === point.x && last.y === point.y ? current.points : [...current.points, point];
			gesture = { ...current, current: point, points };
		} else if (current.type === 'move') {
			gesture = { ...current, dx: point.x - current.start.x, dy: point.y - current.start.y };
		} else {
			const rect = rectFromPoints(current.fixed, point);
			gesture = { ...current, rect: { ...rect, width: Math.max(rect.width, 4), height: Math.max(rect.height, 4) } };
		}
	}

	function finishGesture(point: PdfEditorPoint): void {
		updateGesture(point);
		const done = gesture;
		gesture = null;
		if (!done) return;
		if (done.type === 'move') {
			if (Math.abs(done.dx) + Math.abs(done.dy) > 0.5) onMove?.(done.id, done.dx, done.dy);
			return;
		}
		if (done.type === 'resize') {
			onResize?.(done.id, done.rect);
			return;
		}
		finishDraw(done);
	}

	function finishDraw(done: Extract<Gesture, { type: 'draw' }>): void {
		const { start, current: end, points } = done;
		const tiny = Math.abs(end.x - start.x) < 2 && Math.abs(end.y - start.y) < 2;
		switch (gestureKind) {
			case 'freehand':
				onShape?.({ tool, rect: boundingRectOfPoints(points), paths: [points] });
				break;
			case 'text-or-box':
				if (!tiny) onShape?.({ tool: 'redactArea', rect: rectFromPoints(start, end) });
				break;
			case 'box': {
				if (tiny && (tool === 'redactArea' || tool === 'capture')) return;
				// A click drops a default-size shape, or a field of its type's size.
				const form = formToolSpec(tool);
				const size = form ? FORM_FIELD_SIZES[form.type] : { width: 120, height: 80 };
				const rect = tiny ? { x: start.x, y: start.y, ...size } : rectFromPoints(start, end);
				onShape?.({ tool, rect });
				break;
			}
			case 'line':
				if (tiny) return;
				onShape?.({ tool, rect: rectFromPoints(start, end), points: [start, end] });
				break;
			case 'text':
				textDraft = {
					rect: {
						x: Math.min(end.x, Math.max(0, pageSize.width - TEXT_BOX_SIZE.width)),
						y: Math.min(end.y, Math.max(0, pageSize.height - TEXT_BOX_SIZE.height)),
						...TEXT_BOX_SIZE
					},
					value: '',
					fontSize: toolStyle.fontSize,
					color: toolStyle.color
				};
				break;
			case 'point':
				onShape?.({ tool, rect: { x: end.x, y: end.y, width: 0, height: 0 } });
				break;
		}
	}

	// Markup and text redaction act on the browser's text selection when the pointer is released.
	$effect(() => {
		if (gestureKind !== 'text-select' && gestureKind !== 'text-or-box') return;
		const selectionTool = gestureKind === 'text-or-box' ? 'redactText' : tool;
		const handle = () => {
			const selection = window.getSelection();
			if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !layer) return;
			const box = layer.getBoundingClientRect();
			const clientRects: DOMRect[] = [];
			for (let index = 0; index < selection.rangeCount; index += 1) {
				clientRects.push(...Array.from(selection.getRangeAt(index).getClientRects()));
			}
			const rects = selectionPageRects(clientRects, box, scale, rotation, pageSize);
			if (!rects.length) return;
			const text = selection.toString().trim();
			selection.removeAllRanges();
			onShape?.({ tool: selectionTool, rect: boundingRect(rects), rects, text });
		};
		document.addEventListener('pointerup', handle);
		return () => document.removeEventListener('pointerup', handle);
	});

	let textCancelled = false;

	function commitText(): void {
		const draft = textDraft;
		if (!draft) return;
		textDraft = null;
		if (textCancelled) {
			textCancelled = false;
			return;
		}
		const lines = Math.max(1, draft.value.split('\n').length);
		const height = Math.max(TEXT_BOX_SIZE.height, Math.ceil(lines * draft.fontSize * 1.25 + 8));
		if (draft.id) {
			onTextChange?.(draft.id, draft.value);
		} else if (draft.value.trim()) {
			onShape?.({ tool: 'freeText', rect: { ...draft.rect, height }, text: draft.value });
		}
	}

	function editText(item: PdfEditorAnnotation): void {
		if (item.tool !== 'freeText' || !picking) return;
		textDraft = {
			id: item.id,
			rect: item.rect,
			value: item.contents,
			fontSize: item.fontSize ?? toolStyle.fontSize,
			color: item.color
		};
	}

	function handleTextKeyDown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			textCancelled = true;
			commitText();
		} else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			commitText();
		}
	}

	const focusOnMount: Attachment<HTMLTextAreaElement> = (element) => {
		element.focus();
	};

	function handleHitClick(event: MouseEvent, item: PdfEditorAnnotation): void {
		if (event.shiftKey) {
			onSelect?.(selected.has(item.id) ? selectedIds.filter((id) => id !== item.id) : [...selectedIds, item.id]);
		} else {
			onSelect?.([item.id]);
		}
	}

	function offsetOf(id: string): { dx: number; dy: number } | null {
		const current = gesture;
		return current?.type === 'move' && current.id === id ? { dx: current.dx, dy: current.dy } : null;
	}

	function hitBox(item: PdfEditorAnnotation): PdfEditorRect {
		const bounds = annotationBounds(item);
		const growX = Math.max(0, (MIN_HIT - bounds.width) / 2);
		const growY = Math.max(0, (MIN_HIT - bounds.height) / 2);
		return { x: bounds.x - growX, y: bounds.y - growY, width: bounds.width + growX * 2, height: bounds.height + growY * 2 };
	}

	const px = (value: number) => `${value * scale}px`;
	const pointsAttr = (points: readonly PdfEditorPoint[]) => points.map((p) => `${p.x},${p.y}`).join(' ');

	function arrowHead(from: PdfEditorPoint, to: PdfEditorPoint, width: number): string {
		const angle = Math.atan2(to.y - from.y, to.x - from.x);
		const size = Math.max(8, width * 4);
		const wing = (offset: number) => ({
			x: to.x - size * Math.cos(angle + offset),
			y: to.y - size * Math.sin(angle + offset)
		});
		return pointsAttr([wing(Math.PI / 6), to, wing(-Math.PI / 6)]);
	}

	function squigglePoints(rect: PdfEditorRect): string {
		const amplitude = Math.max(1, rect.height * 0.08);
		const base = rect.y + rect.height - amplitude;
		const points: PdfEditorPoint[] = [];
		for (let x = rect.x, up = true; x <= rect.x + rect.width; x += amplitude * 2, up = !up) {
			points.push({ x, y: base + (up ? -amplitude : amplitude) * 0.5 });
		}
		return pointsAttr(points);
	}

	const draftShape = $derived.by(() => {
		const current = gesture;
		if (current?.type !== 'draw') return null;
		return { ...current, rect: rectFromPoints(current.start, current.current) };
	});
</script>

<div
	bind:this={layer}
	class="pdf-editor-page-layer"
	data-testid="pdf-editor-page-layer"
	style:width={px(pageSize.width)}
	style:height={px(pageSize.height)}
>
	<svg
		class="pdf-editor-annotations"
		viewBox={`0 0 ${pageSize.width} ${pageSize.height}`}
		width={pageSize.width * scale}
		height={pageSize.height * scale}
		aria-hidden="true"
	>
		{#each redactedRects as rect, index (index)}
			<rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} fill="#000000" data-testid="pdf-editor-redacted" />
		{/each}
		{#each annotations as item (item.id)}
			{@const offset = offsetOf(item.id)}
			{@const width = item.strokeWidth ?? 2}
			{#if item.tool !== 'freeText'}
				<g
					data-testid="pdf-editor-annotation"
					data-tool={item.tool}
					opacity={item.opacity}
					transform={offset ? `translate(${offset.dx} ${offset.dy})` : undefined}
				>
					{#if item.tool === 'highlight'}
						{#each item.rects ?? [item.rect] as rect, index (index)}
							<rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} fill={item.color} class="pdf-editor-multiply" />
						{/each}
					{:else if item.tool === 'underline' || item.tool === 'strikeout'}
						{#each item.rects ?? [item.rect] as rect, index (index)}
							{@const y = item.tool === 'underline' ? rect.y + rect.height * 0.95 : rect.y + rect.height / 2}
							<line x1={rect.x} y1={y} x2={rect.x + rect.width} y2={y} stroke={item.color} stroke-width={Math.max(1, rect.height * 0.07)} />
						{/each}
					{:else if item.tool === 'squiggly'}
						{#each item.rects ?? [item.rect] as rect, index (index)}
							<polyline points={squigglePoints(rect)} fill="none" stroke={item.color} stroke-width={Math.max(1, rect.height * 0.07)} />
						{/each}
					{:else if item.tool === 'ink' || item.tool === 'inkHighlighter'}
						{#each item.paths ?? [] as path, index (index)}
							<polyline
								points={pointsAttr(path.length === 1 ? [path[0]!, { x: path[0]!.x + 0.01, y: path[0]!.y }] : path)}
								fill="none"
								stroke={item.color}
								stroke-width={width}
								stroke-linecap="round"
								stroke-linejoin="round"
								class:pdf-editor-multiply={item.tool === 'inkHighlighter'}
							/>
						{/each}
					{:else if item.tool === 'square'}
						<rect
							x={item.rect.x + width / 2}
							y={item.rect.y + width / 2}
							width={Math.max(0, item.rect.width - width)}
							height={Math.max(0, item.rect.height - width)}
							fill="none"
							stroke={item.color}
							stroke-width={width}
						/>
					{:else if item.tool === 'circle'}
						<ellipse
							cx={item.rect.x + item.rect.width / 2}
							cy={item.rect.y + item.rect.height / 2}
							rx={Math.max(0, item.rect.width / 2 - width / 2)}
							ry={Math.max(0, item.rect.height / 2 - width / 2)}
							fill="none"
							stroke={item.color}
							stroke-width={width}
						/>
					{:else if (item.tool === 'line' || item.tool === 'lineArrow') && item.points}
						{@const [from, to] = item.points}
						<line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={item.color} stroke-width={width} stroke-linecap="round" />
						{#if item.tool === 'lineArrow'}
							<polyline points={arrowHead(from, to, width)} fill="none" stroke={item.color} stroke-width={width} stroke-linecap="round" stroke-linejoin="round" />
						{/if}
					{:else if item.tool === 'textComment'}
						<rect x={item.rect.x} y={item.rect.y} width={item.rect.width} height={item.rect.height} rx="2" fill={item.color} stroke="#333333" stroke-width="0.75" />
						{#each [0.3, 0.5, 0.7] as fraction (fraction)}
							<line
								x1={item.rect.x + item.rect.width * 0.2}
								x2={item.rect.x + item.rect.width * 0.8}
								y1={item.rect.y + item.rect.height * fraction}
								y2={item.rect.y + item.rect.height * fraction}
								stroke="#ffffff"
								stroke-width="1"
							/>
						{/each}
					{:else if item.tool === 'polyline' && item.vertices}
						<polyline points={pointsAttr(item.vertices)} fill="none" stroke={item.color} stroke-width={width} stroke-linecap="round" stroke-linejoin="round" />
					{:else if item.tool === 'polygon' && item.vertices}
						<polygon points={pointsAttr(item.vertices)} fill="none" stroke={item.color} stroke-width={width} stroke-linejoin="round" />
					{:else if item.tool === 'link'}
						<rect x={item.rect.x} y={item.rect.y} width={item.rect.width} height={item.rect.height} class="pdf-editor-link-area" />
					{:else if item.tool === 'insertText'}
						<polyline points={pointsAttr(caretPoints(item.rect))} fill="none" stroke={item.color} stroke-width="1.25" stroke-linejoin="round" />
					{:else if item.tool === 'replaceText'}
						{#each item.rects ?? [item.rect] as rect, index (index)}
							<line x1={rect.x} y1={rect.y + rect.height / 2} x2={rect.x + rect.width} y2={rect.y + rect.height / 2} stroke={item.color} stroke-width={Math.max(1, rect.height * 0.07)} />
						{/each}
						<polyline points={pointsAttr(caretPoints(caretRect(item.rects ?? [item.rect])))} fill="none" stroke={item.color} stroke-width="1.25" stroke-linejoin="round" />
					{:else if (item.tool === 'signature' || item.tool === 'initials' || item.tool === 'stamp') && item.imageDataUrl}
						<image href={item.imageDataUrl} x={item.rect.x} y={item.rect.y} width={item.rect.width} height={item.rect.height} preserveAspectRatio="none" />
					{/if}
				</g>
			{/if}
		{/each}
		{#each redactions as mark (mark.id)}
			{#each mark.rects as rect, index (index)}
				<rect
					x={rect.x}
					y={rect.y}
					width={rect.width}
					height={rect.height}
					class="pdf-editor-redaction-mark"
					class:active={mark.id === activeRedactionId}
					data-testid="pdf-editor-redaction-mark"
					data-active={mark.id === activeRedactionId}
				/>
			{/each}
		{/each}
		{#if vertices.length}
			<polyline
				points={pointsAttr(hover ? [...vertices, hover] : vertices)}
				fill="none"
				stroke={toolStyle.color}
				stroke-width={toolStyle.strokeWidth}
				opacity={toolStyle.opacity}
				stroke-linejoin="round"
				data-testid="pdf-editor-vertex-draft"
			/>
		{/if}
		{#if draftShape}
			{@const style = toolStyle}
			{#if gestureKind === 'freehand'}
				<polyline points={pointsAttr(draftShape.points)} fill="none" stroke={style.color} stroke-width={style.strokeWidth} opacity={style.opacity} stroke-linecap="round" stroke-linejoin="round" />
			{:else if (gestureKind === 'box' && tool === 'redactArea') || gestureKind === 'text-or-box'}
				<rect {...draftShape.rect} class="pdf-editor-redaction-mark" />
			{:else if gestureKind === 'box' && tool === 'capture'}
				<rect {...draftShape.rect} class="pdf-editor-capture-marquee" data-testid="pdf-editor-capture-marquee" />
			{:else if gestureKind === 'box' && tool === 'circle'}
				<ellipse
					cx={draftShape.rect.x + draftShape.rect.width / 2}
					cy={draftShape.rect.y + draftShape.rect.height / 2}
					rx={draftShape.rect.width / 2}
					ry={draftShape.rect.height / 2}
					fill="none"
					stroke={style.color}
					stroke-width={style.strokeWidth}
				/>
			{:else if gestureKind === 'box'}
				<rect {...draftShape.rect} fill="none" stroke={style.color} stroke-width={style.strokeWidth} />
			{:else if gestureKind === 'line'}
				<line x1={draftShape.start.x} y1={draftShape.start.y} x2={draftShape.current.x} y2={draftShape.current.y} stroke={style.color} stroke-width={style.strokeWidth} stroke-linecap="round" />
			{/if}
		{/if}
		{#each annotations as item (item.id)}
			{#if selected.has(item.id)}
				{@const offset = offsetOf(item.id)}
				{@const box = gesture?.type === 'resize' && gesture.id === item.id ? gesture.rect : inflateRect(annotationBounds(item), 2)}
				<rect
					x={box.x + (offset?.dx ?? 0)}
					y={box.y + (offset?.dy ?? 0)}
					width={box.width}
					height={box.height}
					fill="none"
					stroke={SELECTION_COLOR}
					stroke-width={1 / (scale || 1)}
					stroke-dasharray={`${4 / (scale || 1)} ${3 / (scale || 1)}`}
				/>
			{/if}
		{/each}
	</svg>

	{#each annotations as item (item.id)}
		{#if item.tool === 'freeText' && textDraft?.id !== item.id}
			{@const offset = offsetOf(item.id)}
			<div
				class="pdf-editor-free-text"
				data-testid="pdf-editor-annotation"
				data-tool="freeText"
				style:left={px(item.rect.x + (offset?.dx ?? 0))}
				style:top={px(item.rect.y + (offset?.dy ?? 0))}
				style:width={px(item.rect.width)}
				style:min-height={px(item.rect.height)}
				style:font-size={px(item.fontSize ?? 14)}
				style:color={item.color}
				style:opacity={item.opacity}
				style:padding={px(2)}
			>
				{item.contents}
			</div>
		{/if}
	{/each}

	{#if drawing}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex: the surface takes focus so Enter and Escape finish a polyline. -->
		<div
			class="pdf-editor-draw-surface"
			class:passthrough={overText}
			data-testid="pdf-editor-draw-surface"
			role="presentation"
			tabindex={gestureKind === 'vertices' ? -1 : undefined}
			onpointerdown={gestureKind === 'vertices' ? addVertex : startDraw}
			onpointermove={gestureKind === 'vertices' && vertices.length ? (event) => (hover = toPage(event)) : undefined}
			ondblclick={gestureKind === 'vertices' ? finishVertices : undefined}
			onkeydown={handleSurfaceKeyDown}
		></div>
	{/if}

	{#if picking}
		{#each annotations as item (item.id)}
			{@const box = hitBox(item)}
			{@const offset = offsetOf(item.id)}
			<button
				type="button"
				class="pdf-editor-annotation-hit"
				aria-label={`${annotationLabel(item)} by ${item.author}`}
				aria-pressed={selected.has(item.id)}
				style:left={px(box.x + (offset?.dx ?? 0))}
				style:top={px(box.y + (offset?.dy ?? 0))}
				style:width={px(box.width)}
				style:height={px(box.height)}
				onpointerdown={(event) => startMove(event, item)}
				onclick={(event) => handleHitClick(event, item)}
				ondblclick={() => editText(item)}
			></button>
		{/each}
		{#if single && RESIZABLE.has(single.tool) && gesture?.type !== 'move'}
			{@const box = gesture?.type === 'resize' && gesture.id === single.id ? gesture.rect : single.rect}
			{#each ['nw', 'ne', 'sw', 'se'] as const as corner (corner)}
				<span
					class="pdf-editor-resize-handle"
					data-corner={corner}
					aria-hidden="true"
					style:left={px(corner === 'nw' || corner === 'sw' ? box.x : box.x + box.width)}
					style:top={px(corner === 'nw' || corner === 'ne' ? box.y : box.y + box.height)}
					onpointerdown={(event) => startResize(event, single, corner)}
				></span>
			{/each}
		{/if}
	{/if}

	{#if textDraft}
		<textarea
			{@attach focusOnMount}
			class="pdf-editor-text-editor"
			aria-label="Text box text"
			style:left={px(textDraft.rect.x)}
			style:top={px(textDraft.rect.y)}
			style:width={px(textDraft.rect.width)}
			style:min-height={px(textDraft.rect.height)}
			style:font-size={px(textDraft.fontSize)}
			style:color={textDraft.color}
			style:padding={px(2)}
			bind:value={textDraft.value}
			onblur={commitText}
			onkeydown={handleTextKeyDown}
		></textarea>
	{/if}
</div>

<style>
	.pdf-editor-page-layer {
		position: relative;
		pointer-events: none;
	}

	.pdf-editor-annotations {
		position: absolute;
		inset: 0;
		overflow: visible;
	}

	.pdf-editor-multiply {
		mix-blend-mode: multiply;
	}

	.pdf-editor-redaction-mark {
		fill: rgb(220 38 38 / 0.18);
		stroke: #dc2626;
		stroke-width: 1;
		stroke-dasharray: 4 2;
	}

	.pdf-editor-capture-marquee {
		fill: rgb(37 99 235 / 0.08);
		stroke: var(--pdf-editor-accent, #2563eb);
		stroke-width: 1;
		stroke-dasharray: 4 3;
	}

	.pdf-editor-redaction-mark.active {
		fill: rgb(220 38 38 / 0.3);
		stroke-width: 2;
		stroke-dasharray: none;
	}

	.pdf-editor-free-text {
		position: absolute;
		box-sizing: border-box;
		line-height: 1.25;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-family: Helvetica, Arial, sans-serif;
	}

	.pdf-editor-draw-surface {
		position: absolute;
		inset: 0;
		pointer-events: auto;
		cursor: crosshair;
		touch-action: none;
	}

	.pdf-editor-draw-surface.passthrough {
		pointer-events: none;
	}

	.pdf-editor-annotation-hit {
		position: absolute;
		padding: 0;
		border: none;
		background: transparent;
		pointer-events: auto;
		cursor: move;
		touch-action: none;
	}

	.pdf-editor-annotation-hit:focus-visible {
		outline: 2px solid #2563eb;
		outline-offset: 2px;
	}

	.pdf-editor-resize-handle {
		position: absolute;
		width: 9px;
		height: 9px;
		margin: -5px 0 0 -5px;
		border: 1px solid #2563eb;
		border-radius: 2px;
		background: #ffffff;
		pointer-events: auto;
		touch-action: none;
	}

	.pdf-editor-resize-handle[data-corner='nw'],
	.pdf-editor-resize-handle[data-corner='se'] {
		cursor: nwse-resize;
	}

	.pdf-editor-resize-handle[data-corner='ne'],
	.pdf-editor-resize-handle[data-corner='sw'] {
		cursor: nesw-resize;
	}

	.pdf-editor-text-editor {
		position: absolute;
		box-sizing: border-box;
		margin: 0;
		border: 1px dashed #2563eb;
		background: rgb(255 255 255 / 0.85);
		line-height: 1.25;
		font-family: Helvetica, Arial, sans-serif;
		resize: none;
		pointer-events: auto;
	}
</style>
