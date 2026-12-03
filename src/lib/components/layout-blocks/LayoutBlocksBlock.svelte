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
	- PdfViewer exposes no scrollToPageArea handle. The block measures the
	  rendered outline and scrolls the PDF viewport itself, with upstream's
	  alignment (box top 25% down the viewport) and `behavior: 'auto'`. Pages
	  outside the viewer's render window are reached in two steps.
	- `file` and `output` have no sample defaults (ATTENTION_OCR_OUTPUT and
	  PDF_URL are not ported). `src` is accepted as an alias of `file`.
	- Additions: `bind:activeBlockId`, `onBlockFocus`, `fileName`, `height`
	  (PDF viewport and list px, default 600), `class`/`className`, and the
	  repo-wide dark mode contract (isDark + onIsDarkChange).
	- The split is fixed (list 34% wide) and stacks below 900px instead of
	  upstream's resizable PdfBlockResizableShell.
-->
<script lang="ts">
	import type { DarkModeProps } from '../../dark-mode.js';
	import PdfViewer from '../pdf-viewer/PdfViewer.svelte';
	import LayoutBlocks from './LayoutBlocks.svelte';
	import OcrBlockOverlay from './OcrBlockOverlay.svelte';
	import {
		blocksForPage,
		getOcrBlocks,
		pageAreaScrollTarget,
		type OcrBlock,
		type ParsedOcrOutput
	} from './layout-blocks.js';

	interface Props extends DarkModeProps {
		/** PDF URL. Empty renders the viewer's upload prompt. */
		file?: string;
		/** Port alias for `file`. */
		src?: string;
		/** Parsed OCR output whose blocks are listed and outlined. */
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
		output,
		activeBlockId = $bindable(),
		onBlockFocus,
		fileName,
		height = 600,
		class: classProp,
		className,
		isDark = false,
		onIsDarkChange
	}: Props = $props();

	const pdfSrc = $derived(file ?? src ?? '');
	const blocks = $derived(output ? getOcrBlocks(output) : []);
	// Upstream: falls back to the first block when the focused one is gone.
	const activeId = $derived(
		blocks.some((block) => block.id === activeBlockId) ? activeBlockId : blocks[0]?.id
	);

	let root = $state<HTMLElement>();

	function setActive(block: OcrBlock): boolean {
		if (block.id === activeId) return false;
		activeBlockId = block.id;
		onBlockFocus?.(block);
		return true;
	}

	/** Viewport-relative top of an element, in the viewport's scroll space. */
	function topInViewport(viewport: HTMLElement, element: HTMLElement): number {
		return (
			viewport.scrollTop +
			element.getBoundingClientRect().top -
			viewport.getBoundingClientRect().top
		);
	}

	/**
	 * Scrolls the PDF so the block's outline sits 25% down the viewport
	 * (upstream scrollToPageArea). When its page is outside the viewer's
	 * render window, jumps to an estimate first and aims again once it renders.
	 */
	function scrollToBlock(block: OcrBlock, retry = true): void {
		const viewport = root?.querySelector<HTMLElement>('[data-testid="pdf-viewport"]');
		if (!viewport) return;
		const page = viewport.querySelector<HTMLElement>(`[data-page-number="${block.page}"]`);
		const box = page
			? [...page.querySelectorAll<HTMLElement>('[data-testid="ocr-block-overlay"]')].find(
					(element) => element.dataset.blockId === block.id
				)
			: undefined;
		if (box) {
			const viewportRect = viewport.getBoundingClientRect();
			const boxRect = box.getBoundingClientRect();
			viewport.scrollTo?.({
				...pageAreaScrollTarget({
					viewport: {
						top: viewportRect.top,
						left: viewportRect.left,
						scrollTop: viewport.scrollTop,
						scrollLeft: viewport.scrollLeft,
						clientWidth: viewport.clientWidth,
						clientHeight: viewport.clientHeight
					},
					area: { top: boxRect.top, left: boxRect.left }
				}),
				behavior: 'auto'
			});
			return;
		}

		const rendered = [...viewport.querySelectorAll<HTMLElement>('[data-page-number]')];
		if (!retry || !rendered.length) return;
		const first = rendered[0]!;
		const last = rendered[rendered.length - 1]!;
		const firstNumber = Number(first.dataset.pageNumber);
		const lastNumber = Number(last.dataset.pageNumber);
		const pitch =
			lastNumber > firstNumber
				? (topInViewport(viewport, last) - topInViewport(viewport, first)) /
					(lastNumber - firstNumber)
				: first.offsetHeight;
		viewport.scrollTo?.({
			top: Math.max(0, topInViewport(viewport, first) + (block.page - firstNumber) * pitch),
			behavior: 'auto'
		});
		if (typeof requestAnimationFrame === 'function') {
			requestAnimationFrame(() => requestAnimationFrame(() => scrollToBlock(block, false)));
		}
	}

	/** Focus from the list: highlight the outline and bring it into view. */
	function focusFromList(block: OcrBlock): void {
		if (setActive(block)) scrollToBlock(block);
	}

	/** Focus from the page: the outline is already under the pointer, so only the list follows. */
	function focusFromPage(block: OcrBlock): void {
		setActive(block);
	}
</script>

<div
	bind:this={root}
	data-testid="layout-blocks-block"
	class={['layout-blocks-block', classProp, className]}
	class:dark={isDark}
>
	<div class="lbb-shell">
		<div class="lbb-viewer">
			<PdfViewer src={pdfSrc} {fileName} defaultZoom={1} {isDark} {onIsDarkChange} {height}>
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
		</div>
		<div class="lbb-panel">
			<LayoutBlocks
				{blocks}
				activeBlockId={activeId}
				onBlockFocus={focusFromList}
				{height}
				{isDark}
				className="lbb-list"
			/>
		</div>
	</div>
</div>

<style>
	.layout-blocks-block {
		container-type: inline-size;
		width: 100%;
	}

	/* Upstream PdfBlockResizableShell: list panel 34% wide beside the viewer. */
	.lbb-shell {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 34%);
		gap: 0.75rem;
		align-items: start;
	}

	.lbb-viewer,
	.lbb-panel {
		min-width: 0;
	}

	/* Upstream switches to a vertical split below 900px. */
	@container (max-width: 899px) {
		.lbb-shell {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
