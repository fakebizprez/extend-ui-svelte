<!--
	MIT License — Svelte 5 port of Extend UI pdf-viewer. Upstream: extend-hq/ui (MIT).
	Internal single-page renderer: owns one canvas and re-renders it through
	the shared PDF engine whenever the page, scale, or rotation changes. Above
	the canvas sit PDF.js's selectable text layer and the search highlights.
	Given `visibleRect`, it tiles like upstream's TilingLayer: the page canvas
	is capped at 100% and only the visible 768px tiles draw at full zoom.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import type { PdfEngine } from '../../engines/pdf/index.js';
	import type { PdfTextRect } from './text-search.js';
	import type { PdfViewerPageOverlayProps } from './types.js';
	import { rotatedPageSize, TILE_SIZE, visibleTiles, type PdfTile } from './zoom.js';

	/** Upstream's tile overlap (overlapPx), hiding seams between tiles. */
	const TILE_OVERLAP = 2.5;

	interface Props {
		/** Engine instance, or null before it loads on the client. */
		engine: PdfEngine | null;
		/** 1-based page number to render. */
		pageNumber: number;
		/** Render scale (zoom). */
		scale: number;
		/** Rotation in degrees, added to the page's own rotation. */
		rotation: number;
		/** CSS width of the page in pixels. */
		width: number;
		/** CSS height of the page in pixels. */
		height: number;
		/** Extra class for the page wrapper (from `pageClassName`). */
		pageClass?: string;
		/** Overlay snippet rendered on top of the page. */
		overlay?: Snippet<[PdfViewerPageOverlayProps]>;
		/** Render PDF.js's selectable text layer. */
		textLayer?: boolean;
		/** Search highlights in page space at scale 1; `active` marks the current result. */
		highlights?: readonly { rects: readonly PdfTextRect[]; active: boolean }[];
		/** Part of the page in view, in its CSS px. Set it to render tiles; omit for one full canvas. */
		visibleRect?: { left: number; top: number; right: number; bottom: number } | null;
	}

	let {
		engine,
		pageNumber,
		scale,
		rotation,
		width,
		height,
		pageClass,
		overlay,
		textLayer = true,
		highlights = [],
		visibleRect = null
	}: Props = $props();

	const pixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
	// Upstream draws the page at most at 100% and 1x; tiles add detail only beyond that.
	const tiled = $derived(visibleRect !== null && scale * pixelRatio > Math.min(scale, 1));
	const canvasScale = $derived(tiled ? Math.min(scale, 1) : scale);
	// Scrolling passes a new visibleRect every frame. Reusing the tile objects that
	// did not move keeps each tile's {@attach} from aborting and restarting its render.
	let tileCache = new Map<string, PdfTile>();
	const tiles = $derived.by(() => {
		const next = tiled && visibleRect ? visibleTiles(width, height, visibleRect, TILE_SIZE / pixelRatio) : [];
		const cache = new Map<string, PdfTile>();
		const stable = next.map((tile) => {
			const id = `${tile.key}:${tile.x}:${tile.y}:${tile.width}:${tile.height}`;
			const kept = tileCache.get(id) ?? tile;
			cache.set(id, kept);
			return kept;
		});
		tileCache = cache;
		return stable;
	});

	function tileBox(tile: PdfTile): { width: number; height: number } {
		return {
			width: Math.min(tile.width + TILE_OVERLAP, width - tile.x),
			height: Math.min(tile.height + TILE_OVERLAP, height - tile.y)
		};
	}

	// One render per tile canvas, cancelled when the tile scrolls out of view.
	function renderTile(tile: PdfTile): Attachment<HTMLCanvasElement> {
		return (canvas) => {
			const eng = engine;
			if (!eng) return;
			const box = tileBox(tile);
			const controller = new AbortController();
			eng
				.renderPage(pageNumber, canvas, {
					scale: scale * pixelRatio,
					rotation,
					region: {
						x: tile.x * pixelRatio,
						y: tile.y * pixelRatio,
						width: box.width * pixelRatio,
						height: box.height * pixelRatio
					},
					signal: controller.signal
				})
				.catch(() => {});
			return () => controller.abort();
		};
	}

	// Re-renders when the engine, page, scale or rotation changes. The text layer
	// only adds selection, so a failure leaves the page as it is.
	const renderTextLayer: Attachment<HTMLDivElement> = (target) => {
		const eng = engine;
		const page = pageNumber;
		const options = { scale, rotation };
		if (!eng) return;
		Promise.resolve()
			.then(() => eng.renderTextLayer(page, target, options))
			.catch(() => {});
	};

	let canvas: HTMLCanvasElement | null = $state(null);
	let renderError = $state('');

	$effect(() => {
		const eng = engine;
		const target = canvas;
		const page = pageNumber;
		const pageScale = canvasScale;
		const pageRotation = rotation;
		if (!eng || !target) return;
		let cancelled = false;
		renderError = '';
		eng.renderPage(page, target, { scale: pageScale, rotation: pageRotation }).then(
			() => {},
			(failure: unknown) => {
				if (cancelled) return;
				renderError = failure instanceof Error ? failure.message : 'Could not render page.';
			}
		);
		return () => {
			cancelled = true;
		};
	});

	// Like upstream's <Rotate>, the overlay lives in unrotated page space and turns
	// with the page, so overlay coordinates keep pointing at the same content.
	const unrotated = $derived(rotatedPageSize({ width, height }, rotation));
	const overlayProps: PdfViewerPageOverlayProps = $derived({
		pageNumber,
		pageWidth: scale > 0 ? unrotated.width / scale : unrotated.width,
		pageHeight: scale > 0 ? unrotated.height / scale : unrotated.height,
		scale,
		rotation
	});
</script>

<div
	class={`pdf-page${pageClass ? ` ${pageClass}` : ''}`}
	data-page-number={pageNumber}
	data-rotation={rotation}
	data-testid="pdf-page"
	style={`width: ${width}px; height: ${height}px;`}
>
	<canvas
		bind:this={canvas}
		class="pdf-page-canvas"
		style={`width: ${width}px; height: ${height}px;`}
		aria-label={`Page ${pageNumber}`}
	></canvas>
	{#each tiles as tile (`${scale}:${rotation}:${tile.key}`)}
		{@const box = tileBox(tile)}
		<canvas
			{@attach renderTile(tile)}
			class="pdf-page-tile"
			data-testid="pdf-tile"
			data-tile={tile.key}
			aria-hidden="true"
			style={`left: ${tile.x}px; top: ${tile.y}px; width: ${box.width}px; height: ${box.height}px;`}
		></canvas>
	{/each}
	{#if textLayer}
		<div
			{@attach renderTextLayer}
			class="pdf-text-layer"
			data-testid="pdf-text-layer"
			style={`--total-scale-factor: ${scale};`}
		></div>
	{/if}
	{#if highlights.length}
		<div
			class="pdf-page-highlights"
			style={`width: ${unrotated.width}px; height: ${unrotated.height}px; transform: translate(-50%, -50%) rotate(${rotation}deg);`}
		>
			{#each highlights as highlight, matchIndex (matchIndex)}
				{#each highlight.rects as rect, rectIndex (rectIndex)}
					<div
						class="pdf-search-highlight"
						class:active={highlight.active}
						data-testid="pdf-search-highlight"
						data-active={String(highlight.active)}
						style={`left: ${rect.left * scale}px; top: ${rect.top * scale}px; width: ${rect.width * scale}px; height: ${rect.height * scale}px;`}
					></div>
				{/each}
			{/each}
		</div>
	{/if}
	{#if renderError}
		<div class="pdf-page-error" role="alert">{renderError}</div>
	{/if}
	{#if overlay}
		<div
			class="pdf-page-overlay"
			style={`width: ${unrotated.width}px; height: ${unrotated.height}px; transform: translate(-50%, -50%) rotate(${rotation}deg);`}
		>
			{@render overlay(overlayProps)}
		</div>
	{/if}
</div>

<style>
	.pdf-page {
		position: relative;
		margin: 0 auto;
		background: #ffffff;
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.2);
		overflow: hidden;
	}

	.pdf-page-canvas {
		display: block;
	}

	.pdf-page-tile {
		position: absolute;
		pointer-events: none;
	}

	.pdf-page-error {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		padding: 1rem;
		text-align: center;
		font-size: 12px;
		color: #b91c1c;
		background: #ffffff;
	}

	/* PDF.js's .textLayer rules (pdfjs-dist/web/pdf_viewer.css), scoped to this layer. */
	.pdf-text-layer {
		--scale-round-x: 1px;
		--scale-round-y: 1px;
		--min-font-size: 1;
		--text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
		--min-font-size-inv: calc(1 / var(--min-font-size));
		position: absolute;
		top: 0;
		left: 0;
		overflow: clip;
		text-align: initial;
		line-height: 1;
		letter-spacing: normal;
		word-spacing: normal;
		text-size-adjust: none;
		forced-color-adjust: none;
		transform-origin: 0 0;
		caret-color: CanvasText;
		z-index: 0;
	}

	.pdf-text-layer:global([data-main-rotation='90']) {
		transform: rotate(90deg) translateY(-100%);
	}

	.pdf-text-layer:global([data-main-rotation='180']) {
		transform: rotate(180deg) translate(-100%, -100%);
	}

	.pdf-text-layer:global([data-main-rotation='270']) {
		transform: rotate(270deg) translateX(-100%);
	}

	.pdf-text-layer :global(:is(span, br)) {
		color: transparent;
		position: absolute;
		white-space: pre;
		cursor: text;
		transform-origin: 0% 0%;
		user-select: text;
	}

	.pdf-text-layer :global(> :not(.markedContent)),
	.pdf-text-layer :global(.markedContent span:not(.markedContent)) {
		z-index: 1;
		--font-height: 0;
		font-size: calc(var(--text-scale-factor) * var(--font-height));
		--scale-x: 1;
		--rotate: 0deg;
		transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
	}

	.pdf-text-layer :global(.markedContent) {
		display: contents;
	}

	.pdf-text-layer :global(span[role='img']) {
		user-select: none;
		cursor: default;
	}

	/* Upstream's TEXT_SELECTION_BACKGROUND. */
	.pdf-text-layer :global(::selection) {
		background: rgb(59 130 246 / 0.28);
		color: transparent;
	}

	.pdf-text-layer :global(br::selection) {
		background: transparent;
	}

	.pdf-text-layer :global(.endOfContent) {
		display: block;
		position: absolute;
		inset: 100% 0 0;
		z-index: 0;
		cursor: default;
		user-select: none;
	}

	.pdf-page-highlights {
		position: absolute;
		left: 50%;
		top: 50%;
		pointer-events: none;
	}

	.pdf-search-highlight {
		position: absolute;
		border-radius: 2px;
		background: rgb(250 204 21 / 0.4);
		mix-blend-mode: multiply;
	}

	.pdf-search-highlight.active {
		background: rgb(249 115 22 / 0.55);
		outline: 1px solid rgb(234 88 12);
	}

	.pdf-page-overlay {
		position: absolute;
		left: 50%;
		top: 50%;
		pointer-events: none;
	}
</style>
