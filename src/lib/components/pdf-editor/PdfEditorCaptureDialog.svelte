<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's Captured area dialog: the captured image with its page and
	size, Copy image (where the browser can put images on the clipboard)
	and Download.
-->
<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import PdfEditorDialog from './PdfEditorDialog.svelte';

	interface Props {
		/** 1-based page of the source file. */
		pageNumber: number;
		blob: Blob;
		/** Show Copy image. */
		canCopy?: boolean;
		onCopy?: () => void;
		onDownload: () => void;
		onClose: () => void;
	}

	let { pageNumber, blob, canCopy = false, onCopy, onDownload, onClose }: Props = $props();

	function formatBytes(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}

	// The preview URL lives as long as the image shows this blob.
	const showBlob: Attachment<HTMLImageElement> = (image) => {
		const url = URL.createObjectURL(blob);
		image.src = url;
		return () => URL.revokeObjectURL(url);
	};
</script>

<PdfEditorDialog
	title="Captured area"
	description={`Page ${pageNumber} · ${formatBytes(blob.size)}`}
	width="42rem"
	{onClose}
>
	<div class="pdf-editor-capture-frame">
		<img class="pdf-editor-capture-image" alt={`Captured area from page ${pageNumber}`} {@attach showBlob} />
	</div>
	{#snippet footer()}
		{#if canCopy}
			<button type="button" class="pdf-editor-modal-button" onclick={() => onCopy?.()}>Copy image</button>
		{/if}
		<button type="button" class="pdf-editor-modal-button pdf-editor-modal-primary" onclick={onDownload}>Download</button>
	{/snippet}
</PdfEditorDialog>

<style>
	.pdf-editor-capture-frame {
		display: grid;
		place-items: center;
		padding: 0.75rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.5rem;
		background: var(--pdf-editor-subtle, rgb(0 0 0 / 0.04));
	}

	.pdf-editor-capture-image {
		max-width: 100%;
		max-height: min(52vh, 22rem);
		border-radius: 0.375rem;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.16);
	}
</style>
