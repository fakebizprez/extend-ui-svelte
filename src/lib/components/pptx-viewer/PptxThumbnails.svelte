<!--
	MIT License — Svelte 5 port of Extend UI pptx-viewer. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/extend/pptx-viewer.tsx (PptxThumbnailSidebarList,
	PptxSidebarThumbnail): the thumbnail sidebar's virtualized listbox of slides.
	Click or ArrowUp, ArrowDown, Home and End pick a slide. Only the visible rows
	render, as upstream (no prefetch). Thumbnails are drawn by the pptx-browser
	engine instead of react-pptx's thumbnail hook, inside the shared FileThumbnail.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { SvelteMap } from 'svelte/reactivity';
	import type { PptxDeck } from '../../engines/pptx/index.js';
	import { FileThumbnail } from '../file-thumbnail/index.js';
	import {
		renderWidthFor,
		revealThumbnailScrollTop,
		THUMBNAIL_LIST_PADDING,
		THUMBNAIL_ROW_INSET,
		thumbnailImageWidth,
		thumbnailRowHeight,
		thumbnailWindow
	} from './slide-layout.js';

	const PPTX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

	interface Props {
		/** Loaded deck, or null while it loads. */
		deck: PptxDeck | null;
		slideCount: number;
		/** Highlighted slide (0-based). The viewer passes it with upstream's 250 ms delay. */
		activeSlideIndex: number;
		displayFileName: string;
		isLoading: boolean;
		/**
	 * Whether the sidebar is showing. The list stays mounted while closed so it slides
	 * away with its thumbnails, so it is inert then; the active thumbnail is only
	 * scrolled to while open.
	 */
		open: boolean;
		isDark?: boolean;
		onSelectSlide: (index: number) => void;
	}

	let {
		deck,
		slideCount,
		activeSlideIndex,
		displayFileName,
		isLoading,
		open,
		isDark = false,
		onSelectSlide
	}: Props = $props();

	const listboxId = $props.id();
	let pane = $state<HTMLDivElement | null>(null);
	let paneWidth = $state(0);
	let paneHeight = $state(0);
	let scrollTop = $state(0);
	/** Per-slide thumbnail render result; reset for each deck. */
	const statuses = new SvelteMap<number, 'ready' | 'error'>();

	const slideSize = $derived(deck?.slideSize ?? { width: 960, height: 540 });
	const imageWidth = $derived(thumbnailImageWidth(paneWidth > 0 ? paneWidth : 160));
	const rowHeight = $derived(thumbnailRowHeight(imageWidth, slideSize));
	const count = $derived(isLoading ? 0 : slideCount);
	const rows = $derived(thumbnailWindow(count, rowHeight, scrollTop, paneHeight));
	const activeDescendant = $derived(count > 0 ? `${listboxId}-slide-${activeSlideIndex + 1}` : undefined);

	$effect(() => {
		void deck;
		untrack(() => statuses.clear());
	});

	// Keep the active thumbnail in view, a frame after it changes, as upstream.
	$effect(() => {
		const element = pane;
		const index = Math.min(activeSlideIndex, count - 1);
		const height = rowHeight;
		if (!element || !open || index < 0) return;
		const frame = requestAnimationFrame(() => {
			element.scrollTop = revealThumbnailScrollTop(index, height, element.scrollTop, element.clientHeight);
			scrollTop = element.scrollTop;
		});
		return () => cancelAnimationFrame(frame);
	});

	// Measured by hand rather than bind:clientWidth so it also runs where
	// ResizeObserver is missing (jsdom): it then keeps the first measurement.
	const measurePane: Attachment<HTMLDivElement> = (element) => {
		const measure = () => {
			paneWidth = element.clientWidth;
			paneHeight = element.clientHeight;
		};
		measure();
		if (typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	};

	function handleKeyDown(event: KeyboardEvent): void {
		if (count < 1) return;
		let next: number | null = null;
		if (event.key === 'ArrowDown') next = Math.min(count - 1, activeSlideIndex + 1);
		else if (event.key === 'ArrowUp') next = Math.max(0, activeSlideIndex - 1);
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = count - 1;
		if (next === null) return;
		event.preventDefault();
		onSelectSlide(next);
	}

	function thumbnail(index: number, width: number) {
		return (canvas: HTMLCanvasElement) => {
			const activeDeck = deck;
			if (!activeDeck) return;
			let cancelled = false;
			const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
			activeDeck.renderSlide(index, canvas, renderWidthFor(width, dpr, 1024)).then(
				() => {
					if (!cancelled) statuses.set(index, 'ready');
				},
				() => {
					if (!cancelled) statuses.set(index, 'error');
				}
			);
			return () => {
				cancelled = true;
			};
		};
	}
</script>

<div
	bind:this={pane}
	{@attach measurePane}
	class="pptx-thumbnails"
	role="listbox"
	tabindex="0"
	aria-label="PowerPoint slides"
	aria-activedescendant={activeDescendant}
	aria-busy={isLoading || undefined}
	inert={!open}
	data-testid="pptx-thumbnails"
	onkeydown={handleKeyDown}
	onmousedown={(event) => {
		// Keep focus on the listbox (aria-activedescendant), not the clicked option.
		event.preventDefault();
		event.currentTarget.focus({ preventScroll: true });
	}}
	onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}
>
	{#if isLoading}
		<div class="pptx-thumbnails-loading" aria-hidden="true">
			<div class="pptx-thumbnails-skeleton"></div>
			<div class="pptx-thumbnails-skeleton-label"></div>
		</div>
	{:else if count > 0}
		<div
			class="pptx-thumbnails-spacer"
			style:height={`${count * rowHeight + THUMBNAIL_LIST_PADDING * 2}px`}
		>
			{#each { length: rows.end - rows.start } as _, offset (rows.start + offset)}
				{@const index = rows.start + offset}
				{@const slideNumber = index + 1}
				{@const isActive = index === activeSlideIndex}
				{@const status = statuses.get(index)}
				<div
					class="pptx-thumbnail-row"
					style:top={`${THUMBNAIL_LIST_PADDING + index * rowHeight}px`}
					style:left={`${THUMBNAIL_ROW_INSET}px`}
					style:right={`${THUMBNAIL_ROW_INSET}px`}
				>
					<!-- svelte-ignore a11y_click_events_have_key_events (The listbox handles the arrows, Home and End for every option.) -->
					<div
						id={`${listboxId}-slide-${slideNumber}`}
						role="option"
						tabindex="-1"
						class="pptx-thumbnail"
						class:active={isActive}
						aria-current={isActive ? 'page' : undefined}
						aria-label={`Slide ${slideNumber}`}
						aria-posinset={slideNumber}
						aria-setsize={slideCount}
						aria-selected={isActive}
						data-testid="pptx-thumbnail"
						data-slide-index={index}
						data-status={status ?? 'loading'}
						onclick={() => onSelectSlide(index)}
					>
						<FileThumbnail
							file={{ name: `${displayFileName} slide ${slideNumber}`, type: PPTX_MIME_TYPE }}
							previewAspectRatio={slideSize.width / Math.max(1, slideSize.height)}
							isLoading={status === undefined}
							hasError={status === 'error'}
							class="pptx-thumbnail-card"
							{isDark}
						>
							{#snippet previewContent()}
								{#key `${index}-${imageWidth}`}
									<canvas
										{@attach thumbnail(index, imageWidth)}
										class="pptx-thumbnail-canvas"
										aria-hidden="true"
									></canvas>
								{/key}
							{/snippet}
						</FileThumbnail>
						<span class="pptx-thumbnail-label">{slideNumber}</span>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.pptx-thumbnails {
		position: relative;
		height: 100%;
		overflow-x: hidden;
		overflow-y: auto;
		outline: none;
	}

	.pptx-thumbnails-spacer {
		position: relative;
		width: 100%;
	}

	.pptx-thumbnail-row {
		position: absolute;
		padding-bottom: 8px;
		contain: layout paint style;
	}

	.pptx-thumbnail {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		padding: 8px;
		border-radius: 6px;
		font-size: 12px;
		line-height: 16px;
		font-variant-numeric: tabular-nums;
		color: var(--pptx-muted, #525252);
		cursor: default;
		user-select: none;
		transition: background-color 150ms;
	}

	.pptx-thumbnail:hover,
	.pptx-thumbnail.active {
		background: var(--pptx-accent, rgb(0 0 0 / 6%));
	}

	.pptx-thumbnail.active {
		color: var(--pptx-fg, #171717);
	}

	.pptx-thumbnails:focus-visible .pptx-thumbnail.active {
		box-shadow:
			0 0 0 1px var(--pptx-bg, #ffffff),
			0 0 0 3px var(--pptx-ring, #3b82f6);
	}

	.pptx-thumbnail :global(.pptx-thumbnail-card) {
		width: 100%;
		border-radius: 2px;
		border: 0;
		box-shadow: 0 1px 2px rgb(0 0 0 / 8%);
	}

	.pptx-thumbnail.active :global(.pptx-thumbnail-card) {
		box-shadow: 0 1px 3px rgb(0 0 0 / 16%);
	}

	.pptx-thumbnail-canvas {
		display: block;
		width: 100%;
		height: 100%;
		background: #ffffff;
	}

	.pptx-thumbnail-label {
		height: 16px;
	}

	.pptx-thumbnails-loading {
		padding: 1rem;
	}

	.pptx-thumbnails-skeleton {
		width: 7rem;
		margin: 0 auto;
		aspect-ratio: 16 / 9;
		border-radius: 2px;
		background: var(--pptx-accent, rgb(0 0 0 / 6%));
		animation: pptx-pulse 1.5s ease-in-out infinite;
	}

	.pptx-thumbnails-skeleton-label {
		width: 2.5rem;
		height: 0.75rem;
		margin: 0.75rem auto 0;
		border-radius: 999px;
		background: var(--pptx-accent, rgb(0 0 0 / 6%));
	}

	@keyframes pptx-pulse {
		50% {
			opacity: 0.5;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.pptx-thumbnails-skeleton {
			animation: none;
		}

		.pptx-thumbnail {
			transition: none;
		}
	}
</style>
