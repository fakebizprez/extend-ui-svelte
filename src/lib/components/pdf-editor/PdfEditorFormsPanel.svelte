<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	The Forms side panel, like upstream's PdfEditorFormsPanel: every field
	with its type and value, plus Export values (JSON), Import values and
	Clear. Upstream's form design mode (adding and editing fields) is not
	ported.
-->
<script lang="ts">
	import type { PdfEditorFormField, PdfEditorFormFieldType, PdfEditorFormValues } from './types.js';

	interface Props {
		fields: readonly PdfEditorFormField[];
		values: PdfEditorFormValues;
		loading?: boolean;
		onFocusField?: (field: PdfEditorFormField) => void;
		onExport?: () => void;
		onImport?: (file: File) => void;
		onClear?: () => void;
	}

	let { fields, values, loading = false, onFocusField, onExport, onImport, onClear }: Props = $props();

	// Upstream's getFormFieldTypeLabel.
	const TYPE_LABELS: Record<PdfEditorFormFieldType, string> = {
		text: 'Text field',
		checkbox: 'Checkbox',
		radio: 'Radio button',
		combobox: 'Dropdown',
		listbox: 'List box',
		button: 'Button',
		signature: 'Signature field'
	};

	let importInput: HTMLInputElement | null = $state(null);

	function displayValue(field: PdfEditorFormField): string {
		const value = values[field.name] ?? field.value;
		return value.split('\n').join(', ');
	}

	function handleImport(event: Event & { currentTarget: HTMLInputElement }): void {
		const file = event.currentTarget.files?.[0];
		if (file) onImport?.(file);
		event.currentTarget.value = '';
	}
</script>

<section class="pdf-editor-panel" aria-label="Form fields">
	<h3 class="pdf-editor-panel-title">Form fields</h3>
	<div class="pdf-editor-panel-actions">
		<button type="button" class="pdf-editor-panel-button" disabled={fields.length === 0} onclick={() => onExport?.()}>
			Export values
		</button>
		<button type="button" class="pdf-editor-panel-button" disabled={loading} onclick={() => importInput?.click()}>
			Import values
		</button>
		<button type="button" class="pdf-editor-panel-button" disabled={fields.length === 0} onclick={() => onClear?.()}>
			Clear
		</button>
		<input
			bind:this={importInput}
			type="file"
			accept="application/json,.json"
			class="pdf-editor-panel-file"
			tabindex="-1"
			aria-hidden="true"
			onchange={handleImport}
		/>
	</div>
	{#if loading}
		<p class="pdf-editor-panel-empty" role="status">Loading form fields…</p>
	{:else if fields.length === 0}
		<div class="pdf-editor-panel-empty-state">
			<p class="pdf-editor-panel-subtitle">No form fields</p>
			<p class="pdf-editor-panel-empty">This document has no fillable fields.</p>
		</div>
	{:else}
		<ul class="pdf-editor-panel-list">
			{#each fields as field (field.name)}
				{@const value = displayValue(field)}
				<li>
					<button
						type="button"
						class="pdf-editor-panel-item-button"
						data-testid="pdf-editor-form-field"
						onclick={() => onFocusField?.(field)}
					>
						<span class="pdf-editor-panel-item-title">
							<span>{field.name}</span>
							{#if field.readOnly}
								<span class="pdf-editor-panel-badge">Read only</span>
							{/if}
						</span>
						<span class="pdf-editor-panel-item-text">
							{TYPE_LABELS[field.type]}{value && value !== 'Off' ? ` · ${value}` : ''}
						</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.pdf-editor-panel {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0.75rem;
	}

	.pdf-editor-panel-title {
		margin: 0;
		font-size: 13px;
		font-weight: 600;
	}

	.pdf-editor-panel-subtitle {
		margin: 0;
		font-weight: 500;
	}

	.pdf-editor-panel-empty {
		margin: 0;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}

	.pdf-editor-panel-empty-state {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 1rem 0;
		text-align: center;
	}

	.pdf-editor-panel-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
	}

	.pdf-editor-panel-file {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.pdf-editor-panel-list {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.pdf-editor-panel-item-button {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.125rem;
		width: 100%;
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.pdf-editor-panel-item-button:hover {
		background: rgb(37 99 235 / 0.06);
	}

	.pdf-editor-panel-item-title {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		font-weight: 500;
	}

	.pdf-editor-panel-item-text {
		max-width: 100%;
		overflow: hidden;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pdf-editor-panel-badge {
		padding: 0 0.25rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.25rem;
		font-size: 10px;
		font-weight: 400;
	}

	.pdf-editor-panel-button {
		padding: 0.25rem 0.5rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.pdf-editor-panel-button:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}
</style>
