<!--
	MIT License — Svelte 5 port of Extend UI pptx-viewer. Upstream: extend-hq/ui (MIT).
	One deck slide on a canvas, drawn by the pptx-browser engine wrapper. The
	parent mounts only the visible window, so large decks never render at once.
	`width` and `height` are the CSS size at the current zoom; the bitmap is
	drawn at device resolution in 64 px steps. A new size is drawn on a hidden
	second canvas and swapped in when done, so zooming never flashes blank.
-->
<script lang="ts">
	import type { PptxDeck } from '../../engines/pptx/index.js';
	import { renderWidthFor } from './slide-layout.js';

	interface Props {
		/** Loaded deck; rendering runs on the client only. */
		deck: PptxDeck;
		/** Zero-based slide index to render. */
		index: number;
		/** Total slides in the deck, for the label. */
		slideCount: number;
		/** CSS width in px. Defaults to the slide's natural width (100% zoom). */
		width?: number;
		/** CSS height in px. Defaults to `width` at the slide's aspect ratio. */
		height?: number;
		class?: string;
	}

	let { deck, index, slideCount, width, height, class: classProp = '' }: Props = $props();

	const cssWidth = $derived(width ?? deck.slideSize.width);
	const cssHeight = $derived(
		height ?? (cssWidth * deck.slideSize.height) / Math.max(1, deck.slideSize.width)
	);
	const renderWidth = $derived(
		renderWidthFor(cssWidth, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)
	);

	const canvases: (HTMLCanvasElement | null)[] = $state([null, null]);
	/** Canvas on screen; the other one takes the next render. */
	let front = $state(0);
	let painted = $state(false);
	let error = $state<string | null>(null);

	// Renders run one at a time: the engine cannot be cancelled, and two renders
	// drawing on the same canvas would mix their pixels.
	let queue: Promise<void> = Promise.resolve();

	// $effect never runs on the server, so canvas rendering stays client-only.
	$effect(() => {
		const slide = index;
		const target = renderWidth;
		const activeDeck = deck;
		const pair = [canvases[0], canvases[1]];
		if (!pair[0] || !pair[1]) return;
		let cancelled = false;
		// The callback runs later, so reading `front` and `painted` there does not
		// make this effect depend on them.
		queue = queue.then(async () => {
			if (cancelled) return;
			// The first render goes straight to the visible canvas; later ones go behind it.
			const buffer = painted ? 1 - front : front;
			try {
				await activeDeck.renderSlide(slide, pair[buffer] as HTMLCanvasElement, target);
				if (cancelled) return;
				front = buffer;
				painted = true;
				error = null;
			} catch (failure: unknown) {
				if (cancelled) return;
				error = failure instanceof Error ? failure.message : 'Could not render slide.';
			}
		});
		return () => {
			cancelled = true;
		};
	});
</script>

<figure
	class={['pptx-slide', classProp]}
	style:width={`${cssWidth}px`}
	style:height={`${cssHeight}px`}
	aria-label={`Slide ${index + 1} of ${slideCount}`}
	data-slide-index={index}
>
	{#each [0, 1] as buffer (buffer)}
		<canvas
			bind:this={canvases[buffer]}
			class="pptx-slide-canvas"
			hidden={buffer !== front}
			data-testid={buffer === front ? 'slide-canvas' : undefined}
			data-slide-index={buffer === front ? index : undefined}
			data-rendered={buffer === front && painted ? 'true' : undefined}
			aria-hidden="true"
		></canvas>
	{/each}
	{#if error}
		<p class="pptx-slide-error" role="alert">{error}</p>
	{/if}
	<figcaption class="pptx-slide-caption">Slide {index + 1} of {slideCount}</figcaption>
</figure>

<style>
	.pptx-slide {
		position: relative;
		margin: 0;
		overflow: hidden;
		background: #ffffff;
		box-shadow:
			0 0 0 1px var(--pptx-slide-ring, rgb(0 0 0 / 8%)),
			0 1px 2px rgb(0 0 0 / 6%);
	}

	.pptx-slide-canvas {
		display: block;
		width: 100%;
		height: 100%;
	}

	.pptx-slide-canvas[hidden] {
		display: none;
	}

	/* Read by assistive tech; the slide itself is the visual. */
	.pptx-slide-caption {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.pptx-slide-error {
		position: absolute;
		inset: auto 0 0;
		margin: 0;
		padding: 0.25rem;
		text-align: center;
		font-size: 12px;
		color: #b91c1c;
		background: rgb(255 255 255 / 90%);
	}
</style>
