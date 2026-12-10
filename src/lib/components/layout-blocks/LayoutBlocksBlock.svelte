<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/registry/new-york-v4/blocks/layout-blocks-block.tsx
	(OcrBlocksBlock): the PDF with every layout block outlined on its page,
	next to the OcrBlocksPanel list. Focusing a block in the list highlights
	its outline in the block type's color and scrolls the PDF to it.

	Deliberate changes from the React version:
	- Port addition: the outlines are interactive. Hovering, focusing, or
	  clicking a box on the page focuses that block, and the list scrolls to
	  it. Upstream outlines are pointer-events-none.
	- `file` and `output` default to upstream's PDF_URL and ATTENTION_OCR_OUTPUT.
	  `src` is accepted as an alias of `file`.
	- Additions: `bind:activeBlockId`, `onBlockFocus`, `fileName`, `height`
	  (PDF viewport and list px, default 600), `class`/`className`, and the
	  repo-wide dark mode contract (isDark + onIsDarkChange).
	- The panels sit in PdfBlockResizableShell (list 34% wide, resizable 24-52%)
	  sized to their px heights, so below 900px they stack without a vertical
	  resizable split.
-->
<script lang="ts">
	import type { DarkModeProps } from '../../dark-mode.js';
	import PdfViewer from '../pdf-viewer/PdfViewer.svelte';
	import LayoutBlocks from './LayoutBlocks.svelte';
	import OcrBlockOverlay from './OcrBlockOverlay.svelte';
	import PdfBlockResizableShell from './PdfBlockResizableShell.svelte';
	import { ATTENTION_OCR_OUTPUT, PDF_URL } from './sample-data.js';
	import {
		blocksForPage,
		blockToHighlightArea,
		getOcrBlocks,
		type OcrBlock,
		type ParsedOcrOutput
	} from './layout-blocks.js';

	interface Props extends DarkModeProps {
		/** PDF URL. Defaults to upstream's sample PDF_URL. */
		file?: string;
		/** Port alias for `file`. */
		src?: string;
		/** Parsed OCR output whose blocks are listed and outlined. Defaults to ATTENTION_OCR_OUTPUT. */
		output?: ParsedOcrOutput;
		/** Focused block id. Two-way bindable; defaults to the first block. */
		activeBlockId?: string;
		/** Called when a block is focused from the list or the page. */
		onBlockFocus?: (block: OcrBlock) => void;
		/** Download file name for the viewer. */
		fileName?: string;
		/** Height of the PDF viewport and the block list in px. */
		height?: number;
		class?: string;
		className?: string;
	}

	let {
		file,
		src,
		output = ATTENTION_OCR_OUTPUT,
		activeBlockId = $bindable(),
		onBlockFocus,
		fileName,
		height = 600,
		class: classProp,
		className,
		isDark = false,
		onIsDarkChange
	}: Props = $props();

	const pdfSrc = $derived(file ?? src ?? PDF_URL);
	const blocks = $derived(getOcrBlocks(output));
	// Upstream: falls back to the first block when the focused one is gone.
	const activeId = $derived(
		blocks.some((block) => block.id === activeBlockId) ? activeBlockId : blocks[0]?.id
	);

	let viewer = $state<PdfViewer>();

	function setActive(block: OcrBlock): boolean {
		if (block.id === activeId) return false;
		activeBlockId = block.id;
		onBlockFocus?.(block);
		return true;
	}

	/** Focus from the list: highlight the outline and bring it into view, like upstream. */
	function focusFromList(block: OcrBlock): void {
		if (setActive(block)) {
			viewer?.scrollToPageArea(block.page, blockToHighlightArea(block), { behavior: 'auto' });
		}
	}

	/** Focus from the page: the outline is already under the pointer, so only the list follows. */
	function focusFromPage(block: OcrBlock): void {
		setActive(block);
	}
</script>

<div
	data-testid="layout-blocks-block"
	class={['layout-blocks-block', classProp, className]}
	class:dark={isDark}
>
	<!-- The panels have fixed px heights, so the shell sizes to them. -->
	<PdfBlockResizableShell autoSaveId="pdf-block-ocr" height="auto">
		{#snippet left()}
			<PdfViewer bind:this={viewer} src={pdfSrc} {fileName} defaultZoom={1} {isDark} {onIsDarkChange} {height}>
				{#snippet pageOverlay(overlay)}
					{#each blocksForPage(blocks, overlay.pageNumber) as block (block.id)}
						<OcrBlockOverlay
							{block}
							isActive={block.id === activeId}
							pageWidth={overlay.pageWidth}
							pageHeight={overlay.pageHeight}
							onBlockFocus={focusFromPage}
						/>
					{/each}
				{/snippet}
			</PdfViewer>
		{/snippet}
		{#snippet right()}
			<LayoutBlocks
				{blocks}
				activeBlockId={activeId}
				onBlockFocus={focusFromList}
				{height}
				{isDark}
				className="lbb-list"
			/>
		{/snippet}
	</PdfBlockResizableShell>
</div>

<style>
	.layout-blocks-block {
		width: 100%;
	}
</style>
