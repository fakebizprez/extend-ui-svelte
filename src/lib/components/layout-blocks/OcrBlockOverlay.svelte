<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/extend/layout-blocks.tsx (OcrBlockOverlay):
	one block's outline on the rendered PDF page, placed with blockToArea and
	colored per block type (BLOCK_STYLES overlay / mutedOverlay).

	Deliberate changes from the React version:
	- Port addition: with `onBlockFocus` the outline is a button, and pointer
	  hover, keyboard focus, or a click on it focuses the block (upstream
	  outlines are pointer-events-none). Without it, it is the upstream inert div.
	- Colors are inline styles from getOcrBlockOverlayColors instead of Tailwind
	  classes; the values match upstream's 500 shades.
-->
<script lang="ts">
	import {
		blockToArea,
		getOcrBlockOverlayColors,
		OCR_BLOCK_TYPE_LABELS,
		type OcrBlock
	} from './layout-blocks.js';

	interface Props {
		block: OcrBlock;
		isActive?: boolean;
		/** Rendered page size in the overlay's page space, for rotation handling. */
		pageHeight?: number;
		pageWidth?: number;
		/** Port addition: makes the outline interactive and reports the block it outlines. */
		onBlockFocus?: (block: OcrBlock) => void;
	}

	let { block, isActive = false, pageHeight, pageWidth, onBlockFocus }: Props = $props();

	const area = $derived(
		blockToArea(
			block,
			pageWidth && pageHeight ? { width: pageWidth, height: pageHeight } : undefined
		)
	);
	const colors = $derived(getOcrBlockOverlayColors(block.type, isActive));
	const style = $derived(
		`${area}border-color:${colors.borderColor};background-color:${colors.backgroundColor};`
	);
</script>

{#if onBlockFocus}
	<button
		type="button"
		class="ocr-block-overlay interactive"
		class:active={isActive}
		data-testid="ocr-block-overlay"
		data-block-id={block.id}
		data-block-type={block.type}
		data-active={isActive}
		aria-label={`${OCR_BLOCK_TYPE_LABELS[block.type]} block, page ${block.page}`}
		aria-pressed={isActive}
		tabindex="-1"
		{style}
		onpointerenter={() => onBlockFocus(block)}
		onfocus={() => onBlockFocus(block)}
		onclick={() => onBlockFocus(block)}
	></button>
{:else}
	<div
		class="ocr-block-overlay"
		class:active={isActive}
		data-testid="ocr-block-overlay"
		data-block-id={block.id}
		data-block-type={block.type}
		data-active={isActive}
		{style}
	></div>
{/if}

<style>
	/* Upstream: pointer-events-none absolute z-10 border. */
	.ocr-block-overlay {
		position: absolute;
		z-index: 10;
		box-sizing: border-box;
		margin: 0;
		padding: 0;
		border-width: 1px;
		border-style: solid;
		pointer-events: none;
	}

	/* The PdfViewer overlay layer disables pointer events; outlines that act opt back in. */
	.ocr-block-overlay.interactive {
		pointer-events: auto;
		cursor: pointer;
		font: inherit;
	}

	.ocr-block-overlay.interactive:focus-visible {
		outline: 2px solid #3b82f6;
		outline-offset: 1px;
	}
</style>
