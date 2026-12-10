<!--
	MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
	Page thumbnails for the editor's "Toggle pages" rail, after upstream's
	DocxSidebarThumbnail (a FileThumbnail per page, the page number below).
	Upstream paints each page onto a canvas through @extend-ai/react-docx
	(React-only); here each thumbnail is a scaled-down copy of the blocks the
	page shows (see ./pages.ts), cut to the page's slice. The list is
	virtualized, so only the thumbnails in view hold a copy.
-->
<script lang="ts">
	import { FileThumbnail } from '../file-thumbnail/index.js';
	import { VirtualList } from '../../virtual-list/index.js';
	import type { EditorPage } from './pages.js';

	interface Props {
		pages: EditorPage[];
		activePage: number;
		displayFileName: string;
		/** The editor's content element; thumbnails copy its rendered blocks. */
		source: HTMLElement | null;
		/** Page size and margins in CSS pixels. */
		pageWidth: number;
		pageHeight: number;
		margins: { top: number; right: number; bottom: number; left: number };
		/** Height of the rail's scroll area in pixels. */
		height: number;
		isDark?: boolean;
		onSelect: (pageNumber: number) => void;
	}

	let {
		pages,
		activePage,
		displayFileName,
		source,
		pageWidth,
		pageHeight,
		margins,
		height,
		isDark = false,
		onSelect
	}: Props = $props();

	const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
	/** Thumbnail width in pixels, matching upstream's DOCX_THUMBNAIL_WIDTH. */
	const THUMBNAIL_WIDTH = 92;

	const aspectRatio = $derived(pageWidth / Math.max(1, pageHeight));
	// Thumbnail, label and padding.
	const itemHeight = $derived(Math.round(THUMBNAIL_WIDTH / Math.max(0.1, aspectRatio)) + 48);

	/** Paints a page: a page-sized sheet with copies of its blocks, scaled to the thumbnail. */
	function paint(page: EditorPage) {
		return (target: HTMLElement) => {
			const root = source;
			if (!root) return;
			const doc = target.ownerDocument;
			const sheet = doc.createElement('div');
			// The content element's classes carry the editor's block styles.
			sheet.className = root.className;
			sheet.dataset.pageSheet = '';
			sheet.setAttribute('inert', '');
			Object.assign(sheet.style, {
				boxSizing: 'border-box',
				width: `${pageWidth}px`,
				height: `${pageHeight}px`,
				minHeight: '0',
				padding: `${margins.top}px ${margins.right}px ${margins.bottom}px ${margins.left}px`,
				overflow: 'hidden',
				boxShadow: 'none',
				transform: `scale(${THUMBNAIL_WIDTH / Math.max(1, pageWidth)})`,
				transformOrigin: '0 0'
			});
			const text = doc.createElement('div');
			Object.assign(text.style, { height: `${page.height}px`, overflow: 'hidden' });
			const flow = doc.createElement('div');
			Object.assign(flow.style, { position: 'relative', display: 'flow-root' });
			const blocks = Array.from(root.children).slice(page.firstBlock, page.lastBlock + 1);
			flow.append(...blocks.map((block) => block.cloneNode(true)));
			text.append(flow);
			sheet.append(text);
			target.replaceChildren(sheet);
			// Line the first block up with where it sits relative to the page's top.
			const first = flow.firstElementChild as HTMLElement | null;
			flow.style.top = `${page.firstBlockTop - page.top - (first?.offsetTop ?? 0)}px`;
			return () => target.replaceChildren();
		};
	}
</script>

<div class="docx-page-rail" data-testid="docx-editor-pages" data-page-count={pages.length}>
	<VirtualList items={pages} {itemHeight} {height} tabindex={null}>
		{#snippet children(page: EditorPage)}
			<div class="docx-page-row" style:height={`${itemHeight}px`}>
				<button
					type="button"
					class={['docx-page', { active: page.pageNumber === activePage }]}
					aria-label={`Page ${page.pageNumber}`}
					aria-current={page.pageNumber === activePage ? 'page' : undefined}
					onclick={() => onSelect(page.pageNumber)}
				>
					<FileThumbnail
						file={{ name: `${displayFileName} page ${page.pageNumber}`, type: DOCX_MIME_TYPE }}
						previewAspectRatio={aspectRatio}
						class="docx-page-card"
						{isDark}
					>
						{#snippet previewContent()}
							<span class="docx-page-paint" aria-hidden="true" {@attach paint(page)}></span>
						{/snippet}
					</FileThumbnail>
					<span class="docx-page-number">{page.pageNumber}</span>
				</button>
			</div>
		{/snippet}
	</VirtualList>
</div>

<style>
	.docx-page-rail {
		padding: 0.5rem 0.5rem 0;
	}
	.docx-page-row {
		box-sizing: border-box;
		padding-bottom: 0.5rem;
	}
	.docx-page {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		width: 100%;
		padding: 0.5rem;
		border: 0;
		border-radius: 0.375rem;
		background: transparent;
		color: #6b7280;
		font: inherit;
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
		cursor: pointer;
	}
	.docx-page:hover,
	.docx-page.active {
		background: rgb(0 0 0 / 6%);
	}
	.docx-page.active {
		color: #111827;
	}
	.docx-page:focus-visible {
		outline: 2px solid #3b82f6;
		outline-offset: -2px;
	}
	:global(.docx-editor.dark) .docx-page {
		color: #9ca3af;
	}
	:global(.docx-editor.dark) .docx-page:hover,
	:global(.docx-editor.dark) .docx-page.active {
		background: rgb(255 255 255 / 8%);
		color: #f3f4f6;
	}
	.docx-page :global(.docx-page-card) {
		width: 92px;
		border: 0;
		border-radius: 0.375rem;
		box-shadow: 0 1px 2px rgb(0 0 0 / 8%);
	}
	.docx-page.active :global(.docx-page-card) {
		box-shadow: 0 1px 3px rgb(0 0 0 / 16%);
	}
	.docx-page-paint {
		display: block;
		width: 100%;
		height: 100%;
		overflow: hidden;
		background: #ffffff;
		pointer-events: none;
		text-align: left;
	}
	:global(.docx-editor.dark) .docx-page-paint {
		background: #111827;
	}
	.docx-page-number {
		height: 1rem;
	}
</style>
