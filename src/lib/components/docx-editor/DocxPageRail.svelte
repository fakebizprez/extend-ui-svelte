<!--
	MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
	Page thumbnails for the editor's "Toggle pages" rail, after upstream's
	DocxSidebarThumbnail (a FileThumbnail per page, the page number below).
	Upstream paints each page onto a canvas through @extend-ai/react-docx
	(React-only); here a thumbnail is a page-shaped card with the text that
	starts on that page (see ./pages.ts). The list is virtualized.
-->
<script lang="ts">
	import { FileThumbnail } from '../file-thumbnail/index.js';
	import { VirtualList } from '../../virtual-list/index.js';
	import type { EditorPage } from './pages.js';

	interface Props {
		pages: EditorPage[];
		activePage: number;
		displayFileName: string;
		/** Page width / height. */
		aspectRatio: number;
		/** Height of the rail's scroll area in pixels. */
		height: number;
		isDark?: boolean;
		onSelect: (pageNumber: number) => void;
	}

	let { pages, activePage, displayFileName, aspectRatio, height, isDark = false, onSelect }: Props = $props();

	const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
	/** Thumbnail width in pixels, matching upstream's DOCX_THUMBNAIL_WIDTH. */
	const THUMBNAIL_WIDTH = 92;

	// Thumbnail, label and padding.
	const itemHeight = $derived(Math.round(THUMBNAIL_WIDTH / Math.max(0.1, aspectRatio)) + 48);
</script>

<div class="docx-page-rail" data-testid="docx-editor-pages">
	<VirtualList items={pages} {itemHeight} {height} tabindex={null}>
		{#snippet children(page: EditorPage)}
			<div class="docx-page-row" style:height={`${itemHeight}px`}>
				<button
					type="button"
					class="docx-page"
					class:active={page.pageNumber === activePage}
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
							<span class="docx-page-text" aria-hidden="true">{page.excerpt}</span>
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
	.docx-page-text {
		display: block;
		box-sizing: border-box;
		width: 100%;
		height: 100%;
		overflow: hidden;
		padding: 6px;
		background: #ffffff;
		color: #374151;
		font-size: 5px;
		line-height: 1.35;
		text-align: left;
		word-break: break-word;
	}
	.docx-page-number {
		height: 1rem;
	}
</style>
