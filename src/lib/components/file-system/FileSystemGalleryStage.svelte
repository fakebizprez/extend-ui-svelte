<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemGalleryStage: the gallery's center preview for one file.
	Viewer-backed files resolve their URL (file.url, the cache, then
	getFileUrl) and render the toolbar-less viewer; other files show their
	pageable thumbnail. Ported from apps/v4/components/extend/file-system.tsx
	(FileSystemGalleryStage, variant "stage"). Upstream keeps up to four
	visited stages alive in a pool; the port mounts only the active one.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import FileSystemFileVisual from './FileSystemFileVisual.svelte';
	import FileSystemViewer from './FileSystemViewer.svelte';
	import type { FileEntry, FileSystemFileItem } from './types.js';
	import {
		knownFileUrl,
		resolveFileUrl,
		viewerKindForFile,
		type FileSystemGetFileUrl
	} from './viewer.js';

	interface Props {
		file: FileEntry;
		getFileUrl?: FileSystemGetFileUrl;
		urlCache: Map<string, string>;
		isDark?: boolean;
		onIsDarkChange?: (isDark: boolean) => void;
		loadPreviewImageUrl?: (file: FileSystemFileItem, pageIndex: number) => Promise<string | null>;
		pageUrlCache: Map<string, string>;
		renderFilePreview?: Snippet<[FileSystemFileItem]>;
	}

	let {
		file,
		getFileUrl,
		urlCache,
		isDark = false,
		onIsDarkChange,
		loadPreviewImageUrl,
		pageUrlCache,
		renderFilePreview
	}: Props = $props();

	const kind = $derived(viewerKindForFile(file));
	let resolved = $state<{ path: string; url: string | null } | null>(null);
	const url = $derived(
		resolved?.path === file.path ? resolved.url : kind ? knownFileUrl(file, urlCache) : null
	);
	const isResolving = $derived(Boolean(kind) && resolved?.path !== file.path && url === null);

	// Only viewer-backed stages need a URL; thumbnail stages render from the
	// manifest's preview images, so selecting them never presigns.
	$effect(() => {
		if (!kind) return;
		const target = file;
		let isCurrent = true;
		void resolveFileUrl(target, getFileUrl, urlCache).then((next) => {
			if (isCurrent) resolved = { path: target.path, url: next };
		});
		return () => {
			isCurrent = false;
		};
	});
</script>

{#if kind && isResolving}
	<span class="fs-stage-spinner" role="status" aria-label="Loading preview"></span>
{:else if kind && url}
	<FileSystemViewer {file} {kind} {url} variant="stage" {isDark} {onIsDarkChange} />
{:else}
	<FileSystemFileVisual
		{file}
		width="14rem"
		{loadPreviewImageUrl}
		pageable
		{pageUrlCache}
		previewAspectRatio={0.78}
		{renderFilePreview}
	/>
{/if}

<style>
	.fs-stage-spinner {
		width: 1.5rem;
		height: 1.5rem;
		border: 2px solid var(--fs-border);
		border-top-color: var(--fs-muted);
		border-radius: 999px;
		animation: fs-stage-spin 0.8s linear infinite;
	}

	@media (prefers-reduced-motion: reduce) {
		.fs-stage-spinner {
			animation: none;
		}
	}

	@keyframes fs-stage-spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
