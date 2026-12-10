<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemFileVisual: a file's thumbnail (its preview image, a custom
	preview snippet, or a generic file-type preview) with an optional hover
	pager over multi-page previews. Ported from
	apps/v4/components/extend/file-system.tsx (FileVisual). Upstream wraps
	FileThumbnail; the port draws the frame itself to keep the bundle small.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import FileSystemIcon from './FileSystemIcon.svelte';
	import { fileExtension } from './format.js';
	import type { FileEntry, FileSystemFileItem } from './types.js';

	interface Props {
		file: FileEntry;
		/** CSS width of the thumbnail, e.g. `"3rem"`. */
		width?: string;
		class?: string;
		/** Show a hover pager over multi-page thumbnails. */
		pageable?: boolean;
		/** Shared `"path#pageIndex"` → URL cache so every pager reuses fetched pages. */
		pageUrlCache?: Map<string, string>;
		/** Fallback aspect ratio (width / height) when the file has none. */
		previewAspectRatio?: number;
		loadPreviewImageUrl?: (file: FileSystemFileItem, pageIndex: number) => Promise<string | null>;
		renderFilePreview?: Snippet<[FileSystemFileItem]>;
	}

	let {
		file,
		width = '100%',
		class: className = '',
		pageable = false,
		pageUrlCache,
		previewAspectRatio = 0.78,
		loadPreviewImageUrl,
		renderFilePreview
	}: Props = $props();

	// Page state is keyed by path, so a different file starts on its cover.
	let pageState = $state<{ path: string; index: number; lazy: Record<number, string> }>({
		path: '',
		index: 0,
		lazy: {}
	});

	const previewUrls = $derived.by(() => {
		if (file.previewImageUrls?.length) return file.previewImageUrls;
		return file.previewImageUrl ? [file.previewImageUrl] : [];
	});
	const canLoadLazily = $derived(pageable && Boolean(loadPreviewImageUrl));
	const totalPages = $derived(
		Math.max(previewUrls.length, canLoadLazily ? (file.previewPageCount ?? 0) : 0)
	);
	const ownState = $derived(pageState.path === file.path);
	const pageIndex = $derived(
		Math.min(ownState ? pageState.index : 0, Math.max(totalPages - 1, 0))
	);
	const previewUrl = $derived(
		previewUrls[pageIndex] ??
			(ownState ? pageState.lazy[pageIndex] : undefined) ??
			pageUrlCache?.get(`${file.path}#${pageIndex}`) ??
			null
	);
	const isLazyPagePending = $derived(canLoadLazily && !previewUrl && pageIndex < totalPages);
	const aspectRatio = $derived(file.previewAspectRatio ?? previewAspectRatio);
	const showPager = $derived(pageable && totalPages > 1);
	const extension = $derived(fileExtension(file.name));

	function setPage(index: number): void {
		pageState = { path: file.path, index, lazy: ownState ? pageState.lazy : {} };
	}

	// Pages past the eager previews load on demand; the cache keeps them for
	// every other pager and for revisits.
	$effect(() => {
		if (!isLazyPagePending || !loadPreviewImageUrl) return;
		const path = file.path;
		const page = pageIndex;
		let isCurrent = true;
		void loadPreviewImageUrl(file, page)
			.then((url) => {
				if (!url) return;
				pageUrlCache?.set(`${path}#${page}`, url);
				if (isCurrent) {
					const lazy = pageState.path === path ? pageState.lazy : {};
					pageState = {
						path,
						index: pageState.path === path ? pageState.index : page,
						lazy: { ...lazy, [page]: url }
					};
				}
			})
			.catch(() => {});
		return () => {
			isCurrent = false;
		};
	});
</script>

{#snippet thumbnail()}
	<span class="fs-thumb" style:aspect-ratio={aspectRatio} data-file-system-on-light="" aria-hidden="true">
		{#if previewUrl}
			<img src={previewUrl} alt="" draggable="false" />
		{:else if isLazyPagePending}
			<span class="fs-thumb-loading" aria-hidden="true"></span>
		{:else if renderFilePreview}
			{@render renderFilePreview(file)}
		{:else}
			<span class="fs-thumb-generic">
				<FileSystemIcon fileName={file.name} size="33%" class="fs-thumb-generic-icon" />
				{#if extension}
					<span class="fs-thumb-extension">{extension}</span>
				{/if}
			</span>
		{/if}
	</span>
{/snippet}

<span class={['fs-visual', showPager && 'fs-visual-pageable', className]} style:width>
	{@render thumbnail()}
	{#if showPager}
		<span class="fs-pager">
			<button
				type="button"
				aria-label="Previous page"
				tabindex="-1"
				disabled={pageIndex === 0}
				onclick={(event) => {
					event.stopPropagation();
					setPage(Math.max(0, pageIndex - 1));
				}}
				ondblclick={(event) => event.stopPropagation()}
			>
				<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
					<path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			<span class="fs-pager-count">{pageIndex + 1}/{totalPages}</span>
			<button
				type="button"
				aria-label="Next page"
				tabindex="-1"
				disabled={pageIndex >= totalPages - 1}
				onclick={(event) => {
					event.stopPropagation();
					setPage(Math.min(totalPages - 1, pageIndex + 1));
				}}
				ondblclick={(event) => event.stopPropagation()}
			>
				<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
					<path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
		</span>
	{/if}
</span>

<style>
	.fs-visual {
		position: relative;
		display: block;
		max-width: 100%;
	}

	.fs-thumb {
		position: relative;
		display: flex;
		width: 100%;
		overflow: hidden;
		border-radius: 0.25rem;
		background: #ffffff;
		box-shadow:
			0 0 0 1px rgb(0 0 0 / 0.08),
			0 1px 2px rgb(0 0 0 / 0.06);
		container-type: inline-size;
	}

	:global(.dark) .fs-thumb {
		background: #f5f5f5;
	}

	.fs-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.fs-thumb-generic {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.375rem;
		width: 100%;
		height: 100%;
		color: #a3a3a3;
	}

	.fs-thumb-extension {
		font-size: min(0.625rem, 18cqw);
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.fs-thumb-loading {
		margin: auto;
		width: 1rem;
		height: 1rem;
		border: 2px solid #d4d4d4;
		border-top-color: #737373;
		border-radius: 999px;
		animation: fs-spin 0.8s linear infinite;
	}

	@media (prefers-reduced-motion: reduce) {
		.fs-thumb-loading {
			animation: none;
		}
	}

	@keyframes fs-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.fs-pager {
		position: absolute;
		inset-inline: 0;
		bottom: 0.375rem;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.25rem;
		opacity: 0;
		transition: opacity 0.15s;
	}

	.fs-visual-pageable:hover .fs-pager,
	.fs-visual-pageable:focus-within .fs-pager {
		opacity: 1;
	}

	.fs-pager button,
	.fs-pager-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: none;
		border-radius: 0.375rem;
		background: rgb(255 255 255 / 0.85);
		color: #171717;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.1);
	}

	.fs-pager button {
		width: 1.5rem;
		height: 1.5rem;
		cursor: pointer;
	}

	.fs-pager button:disabled {
		opacity: 0.4;
		pointer-events: none;
	}

	.fs-pager-count {
		padding: 0.125rem 0.375rem;
		font-size: 10px;
		font-variant-numeric: tabular-nums;
		color: #525252;
	}
</style>
