<!--
	MIT License — Svelte 5 port of Extend UI pdf-viewer. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/extend/pdf-viewer.tsx (PDFViewerThumbnails,
	PDFViewerThumbnailScrollArea): a virtualized listbox of page thumbnails for
	the thumbnail sidebar. Click selects a page, Cmd/Ctrl-click toggles it and
	Shift-click selects a range; arrows, Home, End and Space work from the
	keyboard. Thumbnails render through the shared PDF engine instead of the
	EmbedPDF thumbnail plugin.
-->
<script lang="ts">
	import type { PdfEngine, PdfPageSize } from '../../engines/pdf/index.js';
	import {
		buildThumbnailLayout,
		THUMBNAIL_IMAGE_PADDING,
		THUMBNAIL_LABEL_HEIGHT,
		visibleThumbnailItems,
		type PageSelectionMode
	} from './thumbnails.js';
	import { rotatedPageSize } from './zoom.js';

	interface Props {
		engine: PdfEngine | null;
		/** Page sizes at scale 1 with each page's own rotation. */
		sizes: readonly PdfPageSize[];
		/** Rotation added per page index, in degrees. */
		rotations: ReadonlyMap<number, number>;
		activePage: number;
		/** Selected page indexes (0-based). */
		selected: ReadonlySet<number>;
		onSelectPage: (pageNumber: number, mode: PageSelectionMode) => void;
	}

	let { engine, sizes, rotations, activePage, selected, onSelectPage }: Props = $props();

	const listboxId = $props.id();
	let pane: HTMLDivElement | null = $state(null);
	let scrollTop = $state(0);
	let clientHeight = $state(0);

	const layout = $derived(
		buildThumbnailLayout(sizes.map((size, index) => rotatedPageSize(size, rotations.get(index) ?? 0)))
	);
	const visible = $derived(visibleThumbnailItems(layout.items, scrollTop, clientHeight));
	const activeDescendant = $derived(activePage > 0 ? `${listboxId}-page-${activePage}` : undefined);

	// Keep the active page's thumbnail in view as the document scrolls.
	$effect(() => {
		const element = pane;
		const item = layout.items[activePage - 1];
		if (!element || !item) return;
		const height = element.clientHeight;
		const top = element.scrollTop;
		if (item.top < top) {
			element.scrollTop = item.top - THUMBNAIL_IMAGE_PADDING;
		} else if (height > 0 && item.top + item.wrapperHeight > top + height) {
			element.scrollTop = item.top + item.wrapperHeight - height + THUMBNAIL_IMAGE_PADDING;
		}
		scrollTop = element.scrollTop;
	});

	function handleKeyDown(event: KeyboardEvent): void {
		const count = sizes.length;
		if (count < 1) return;
		const current = activePage > 0 ? activePage : 1;
		let next: number | null = null;
		if (event.key === 'ArrowDown') next = Math.min(count, current + 1);
		else if (event.key === 'ArrowUp') next = Math.max(1, current - 1);
		else if (event.key === 'Home') next = 1;
		else if (event.key === 'End') next = count;
		else if (event.key === ' ') {
			event.preventDefault();
			onSelectPage(current, 'toggle');
			return;
		}
		if (next === null) return;
		event.preventDefault();
		onSelectPage(next, event.shiftKey ? 'range' : 'replace');
	}

	function handleClick(event: MouseEvent, pageNumber: number): void {
		const mode: PageSelectionMode = event.shiftKey
			? 'range'
			: event.metaKey || event.ctrlKey
				? 'toggle'
				: 'replace';
		onSelectPage(pageNumber, mode);
	}

	function thumbnail(pageNumber: number, width: number, rotation: number) {
		return (canvas: HTMLCanvasElement) => {
			const eng = engine;
			const base = sizes[pageNumber - 1];
			if (!eng || !base) return;
			const rotatedWidth = rotatedPageSize(base, rotation).width;
			const scale = rotatedWidth > 0 ? width / rotatedWidth : 1;
			Promise.resolve()
				.then(() => eng.renderPage(pageNumber, canvas, { scale, rotation }))
				.catch(() => {});
		};
	}
</script>

<div
	bind:this={pane}
	bind:clientHeight
	class="pdf-thumbnails"
	role="listbox"
	tabindex="0"
	aria-label="Pages"
	aria-multiselectable="true"
	aria-activedescendant={activeDescendant}
	data-testid="pdf-thumbnails"
	onkeydown={handleKeyDown}
	onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}
>
	<div class="pdf-thumbnails-spacer" style={`height: ${layout.totalHeight}px;`}>
		{#each visible as item (item.pageIndex)}
			{@const pageNumber = item.pageIndex + 1}
			{@const isActive = pageNumber === activePage}
			{@const isSelected = selected.has(item.pageIndex)}
			{@const rotation = rotations.get(item.pageIndex) ?? 0}
			<div
				class="pdf-thumbnail-slot"
				style={`top: ${item.top}px; height: ${item.wrapperHeight}px;`}
				data-pdf-viewer-thumbnail={pageNumber}
			>
				<!-- svelte-ignore a11y_click_events_have_key_events (The listbox handles arrows, Home, End and Space for every option.) -->
				<div
					id={`${listboxId}-page-${pageNumber}`}
					role="option"
					tabindex="-1"
					class="pdf-thumbnail"
					class:active={isActive}
					class:selected={isSelected}
					aria-current={isActive ? 'page' : undefined}
					aria-label={`Page ${pageNumber}`}
					aria-posinset={pageNumber}
					aria-setsize={sizes.length}
					aria-selected={isSelected}
					data-testid="pdf-thumbnail"
					onclick={(event) => handleClick(event, pageNumber)}
				>
					<span
						class="pdf-thumbnail-frame"
						style={`width: ${item.width + THUMBNAIL_IMAGE_PADDING * 2}px; height: ${item.height + THUMBNAIL_IMAGE_PADDING * 2}px; padding: ${THUMBNAIL_IMAGE_PADDING}px;`}
					>
						{#key `${engine ? 1 : 0}-${item.width}-${item.height}-${rotation}`}
							<canvas
								{@attach thumbnail(pageNumber, item.width, rotation)}
								class="pdf-thumbnail-canvas"
								style={`width: ${item.width}px; height: ${item.height}px;`}
								aria-hidden="true"
							></canvas>
						{/key}
					</span>
					<span class="pdf-thumbnail-label" style={`height: ${THUMBNAIL_LABEL_HEIGHT}px;`}>
						{pageNumber}
					</span>
				</div>
			</div>
		{/each}
	</div>
</div>

<style>
	.pdf-thumbnails {
		position: relative;
		height: 100%;
		overflow-y: auto;
		overflow-x: hidden;
		outline: none;
	}

	.pdf-thumbnails-spacer {
		position: relative;
		width: 100%;
	}

	.pdf-thumbnail-slot {
		position: absolute;
		left: 0;
		right: 0;
		display: flex;
		justify-content: center;
		padding-inline: 0.5rem;
	}

	.pdf-thumbnail {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		height: 100%;
		border-radius: 6px;
		font-size: 12px;
		font-variant-numeric: tabular-nums;
		color: var(--pdf-muted, #525252);
		cursor: default;
		user-select: none;
	}

	.pdf-thumbnail:hover,
	.pdf-thumbnail.active,
	.pdf-thumbnail.selected {
		background: var(--pdf-accent, rgb(0 0 0 / 6%));
		color: var(--pdf-fg, #171717);
	}

	.pdf-thumbnails:focus-visible .pdf-thumbnail.active {
		box-shadow: inset 0 0 0 2px var(--pdf-ring, #3b82f6);
	}

	.pdf-thumbnail-frame {
		display: flex;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
		overflow: hidden;
	}

	.pdf-thumbnail-canvas {
		display: block;
		border-radius: 2px;
		background: #ffffff;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.2);
	}

	.pdf-thumbnail-label {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 1.25rem;
	}
</style>
