<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's Attachments panel: the files embedded in the PDF, each with its
	type, size and description and Download and Remove buttons, under an
	Attach file button. Attaching and removing need the modify contents
	permission, like upstream.
-->
<script lang="ts">
	import type { PdfEditorAttachmentItem } from './attachments.js';

	interface Props {
		/** null while loading. */
		items: readonly PdfEditorAttachmentItem[] | null;
		/** Attach file and Remove are allowed. */
		canModify?: boolean;
		onDownload?: (item: PdfEditorAttachmentItem) => void;
		onAttach?: (file: File) => void;
		onRemove?: (item: PdfEditorAttachmentItem) => void;
	}

	let { items, canModify = true, onDownload, onAttach, onRemove }: Props = $props();

	let fileInput: HTMLInputElement | null = $state(null);

	/** Upstream's formatBytes. */
	function formatBytes(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}
</script>

<section class="pdf-editor-attachments" aria-label="Attachments">
	<div class="pdf-editor-attachments-actions">
		<button
			type="button"
			class="pdf-editor-attachment-attach"
			disabled={!canModify || items === null}
			onclick={() => fileInput?.click()}
		>
			+ Attach file
		</button>
		<input
			bind:this={fileInput}
			type="file"
			class="pdf-editor-attachments-input"
			tabindex="-1"
			aria-label="File to attach"
			onchange={(event) => {
				const file = event.currentTarget.files?.[0];
				if (file) onAttach?.(file);
				event.currentTarget.value = '';
			}}
		/>
	</div>
	{#if items === null}
		<p class="pdf-editor-attachments-empty" role="status">Loading attachments…</p>
	{:else if items.length === 0}
		<div class="pdf-editor-attachments-empty">
			<p class="pdf-editor-attachments-title">No attachments</p>
			<p>Files embedded in the PDF appear here.</p>
		</div>
	{:else}
		<ul class="pdf-editor-attachments-list">
			{#each items as item (item.id)}
				<li class="pdf-editor-attachment">
					<div class="pdf-editor-attachment-text">
						<span class="pdf-editor-attachment-name">{item.name}</span>
						<span class="pdf-editor-attachment-meta">
							{[item.mimeType, item.size === null ? '' : formatBytes(item.size), item.description].filter(Boolean).join(' · ')}
						</span>
					</div>
					<button
						type="button"
						class="pdf-editor-attachment-button"
						aria-label={`Download ${item.name}`}
						title="Download"
						onclick={() => onDownload?.(item)}
					>
						&#8681;
					</button>
					<button
						type="button"
						class="pdf-editor-attachment-button"
						aria-label={`Remove ${item.name}`}
						title="Remove"
						disabled={!canModify}
						onclick={() => onRemove?.(item)}
					>
						&#10005;
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.pdf-editor-attachments {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 0.5rem;
		font-size: 13px;
	}

	.pdf-editor-attachments-actions {
		display: flex;
		margin-bottom: 0.5rem;
	}

	.pdf-editor-attachment-attach {
		padding: 0.25rem 0.625rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.pdf-editor-attachments-input {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	.pdf-editor-attachments-list {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.pdf-editor-attachment {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 0.625rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.5rem;
	}

	.pdf-editor-attachment-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.pdf-editor-attachment-name,
	.pdf-editor-attachment-meta {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pdf-editor-attachment-name {
		font-weight: 500;
	}

	.pdf-editor-attachment-meta {
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}

	.pdf-editor-attachment-button {
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
		padding: 0;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: none;
		color: inherit;
		cursor: pointer;
	}

	button:disabled {
		cursor: default;
		opacity: 0.5;
	}

	.pdf-editor-attachments-empty {
		margin: 0;
		padding: 1rem 0.5rem;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
		text-align: center;
	}

	.pdf-editor-attachments-empty p {
		margin: 0;
	}

	.pdf-editor-attachments-title {
		color: var(--pdf-editor-fg, inherit);
		font-weight: 500;
	}
</style>
