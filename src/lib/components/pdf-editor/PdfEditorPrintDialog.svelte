<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's Print dialog: all pages, the current page or a page range, and
	whether annotations and form values print. Pages are numbered in the
	edited order.
-->
<script lang="ts">
	import PdfEditorDialog from './PdfEditorDialog.svelte';
	import type { PdfEditorPrintOptions } from './print.js';

	interface Props {
		currentPage: number;
		pageCount: number;
		/** Rejects with the message to show when printing fails. */
		onPrint: (options: PdfEditorPrintOptions) => Promise<void>;
		onClose: () => void;
	}

	let { currentPage, pageCount, onPrint, onClose }: Props = $props();

	const uid = $props.id();

	let selection = $state<'all' | 'current' | 'custom'>('all');
	let customPages = $state('');
	let includeAnnotations = $state(true);
	let printing = $state(false);
	let error = $state('');

	const canSubmit = $derived(!printing && (selection !== 'custom' || customPages.trim().length > 0));

	async function print(): Promise<void> {
		if (!canSubmit) return;
		printing = true;
		error = '';
		try {
			await onPrint({
				includeAnnotations,
				pageRange:
					selection === 'current' ? String(currentPage) : selection === 'custom' ? customPages.trim() : undefined
			});
			onClose();
		} catch (failure: unknown) {
			error = failure instanceof Error ? failure.message : 'The document could not be printed.';
		} finally {
			printing = false;
		}
	}
</script>

<PdfEditorDialog
	title="Print"
	description="Prepares a print-ready copy and opens the browser print dialog."
	dismissible={!printing}
	{onClose}
>
	<fieldset class="pdf-editor-print-section">
		<legend>Pages</legend>
		<label><input type="radio" name={`${uid}-pages`} value="all" bind:group={selection} /> All pages</label>
		<label>
			<input type="radio" name={`${uid}-pages`} value="current" bind:group={selection} />
			Current page ({currentPage || 1})
		</label>
		<label><input type="radio" name={`${uid}-pages`} value="custom" bind:group={selection} /> Page range</label>
		<input
			type="text"
			class="pdf-editor-print-range"
			aria-label="Pages to print"
			placeholder="e.g. 1-3, 5, 8-10"
			bind:value={customPages}
			onfocus={() => (selection = 'custom')}
			onkeydown={(event) => {
				if (event.key === 'Enter') void print();
			}}
		/>
		<span class="pdf-editor-print-hint">{pageCount} pages in this document.</span>
	</fieldset>
	<fieldset class="pdf-editor-print-section">
		<legend>Options</legend>
		<label><input type="checkbox" bind:checked={includeAnnotations} /> Include annotations and form values</label>
	</fieldset>
	{#if error}
		<p class="pdf-editor-print-error" role="alert">{error}</p>
	{/if}
	{#snippet footer()}
		<button type="button" class="pdf-editor-modal-button" disabled={printing} onclick={onClose}>Cancel</button>
		<button
			type="button"
			class="pdf-editor-modal-button pdf-editor-modal-primary"
			disabled={!canSubmit}
			aria-busy={printing}
			onclick={() => void print()}
		>
			Print
		</button>
	{/snippet}
</PdfEditorDialog>

<style>
	.pdf-editor-print-section {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		border: none;
	}

	.pdf-editor-print-section legend {
		margin-bottom: 0.375rem;
		padding: 0;
		font-weight: 600;
	}

	.pdf-editor-print-section label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.pdf-editor-print-range {
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
	}

	.pdf-editor-print-hint {
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}

	.pdf-editor-print-error {
		margin: 0;
		color: #b91c1c;
		font-size: 12px;
	}
</style>
