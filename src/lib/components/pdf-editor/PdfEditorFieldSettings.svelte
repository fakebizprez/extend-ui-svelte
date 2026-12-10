<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Settings of the form field selected in design mode, after upstream's
	WidgetProperties: name, max length, multiline, options, read only,
	required and multiple selection. A name another field has is refused;
	upstream offers to share the field instead, which this port does not.
-->
<script lang="ts">
	import { FORM_FIELD_TYPE_LABELS, type PdfEditorDesignField, type PdfEditorFieldPatch } from './form-design.js';

	interface Props {
		field: PdfEditorDesignField;
		/** Returns an error message, or null when the field was renamed. */
		onRename: (name: string) => string | null;
		onUpdate: (patch: PdfEditorFieldPatch) => void;
		onDelete: () => void;
	}

	let { field, onRename, onUpdate, onDelete }: Props = $props();

	const uid = $props.id();
	const label = $derived(FORM_FIELD_TYPE_LABELS[field.type]);
	const choice = $derived(field.type === 'combobox' || field.type === 'listbox');

	let nameDraft = $derived(field.name);
	let nameError = $state('');

	$effect.pre(() => {
		void field.name;
		nameError = '';
	});

	function commitName(): void {
		if (nameDraft.trim() === field.name) {
			nameDraft = field.name;
			return;
		}
		const error = onRename(nameDraft);
		if (error) {
			nameError = error;
			nameDraft = field.name;
		}
	}

	function setOption(index: number, value: string): void {
		const next = [...field.options];
		next[index] = value;
		onUpdate({ options: next });
	}
</script>

<section class="pdf-editor-field-settings" aria-label={`${label} settings`}>
	<h4 class="pdf-editor-field-settings-title">{label} settings</h4>
	<label class="pdf-editor-field-settings-row" for={`${uid}-name`}>Name</label>
	<input
		id={`${uid}-name`}
		class="pdf-editor-field-settings-input"
		bind:value={nameDraft}
		aria-invalid={nameError ? 'true' : undefined}
		onblur={commitName}
		onkeydown={(event) => {
			if (event.key === 'Enter') {
				event.preventDefault();
				commitName();
			}
		}}
	/>
	{#if nameError}
		<p class="pdf-editor-field-settings-error" role="alert">{nameError}</p>
	{/if}

	{#if field.type === 'text'}
		<label class="pdf-editor-field-settings-row" for={`${uid}-max`}>Max length</label>
		<input
			id={`${uid}-max`}
			class="pdf-editor-field-settings-input"
			type="number"
			min="0"
			placeholder="Unlimited"
			value={field.maxLength ?? ''}
			onchange={(event) => {
				const value = Number(event.currentTarget.value);
				onUpdate({ maxLength: Number.isInteger(value) && value > 0 ? value : undefined });
			}}
		/>
	{/if}

	{#if choice}
		<span class="pdf-editor-field-settings-row">Options</span>
		<ul class="pdf-editor-field-settings-options">
			{#each field.options as option, index (index)}
				<li>
					<input
						class="pdf-editor-field-settings-input"
						aria-label={`Option ${index + 1}`}
						value={option}
						onchange={(event) => setOption(index, event.currentTarget.value)}
					/>
					<button
						type="button"
						class="pdf-editor-field-settings-button"
						aria-label="Remove option"
						onclick={() => onUpdate({ options: field.options.filter((_, i) => i !== index) })}
					>
						×
					</button>
				</li>
			{/each}
		</ul>
		<button
			type="button"
			class="pdf-editor-field-settings-button"
			onclick={() => onUpdate({ options: [...field.options, `Option ${field.options.length + 1}`] })}
		>
			Add option
		</button>
	{:else if field.type === 'radio'}
		<p class="pdf-editor-field-settings-hint">
			Options: {field.options.join(', ')}. With this group selected, click with the Radio button tool to add a button.
		</p>
	{/if}

	<label class="pdf-editor-field-settings-check">
		<input type="checkbox" checked={field.readOnly} onchange={(event) => onUpdate({ readOnly: event.currentTarget.checked })} />
		Read only
	</label>
	<label class="pdf-editor-field-settings-check">
		<input
			type="checkbox"
			checked={!!field.required}
			onchange={(event) => onUpdate({ required: event.currentTarget.checked })}
		/>
		Required
	</label>
	{#if field.type === 'text'}
		<label class="pdf-editor-field-settings-check">
			<input
				type="checkbox"
				checked={field.multiline}
				onchange={(event) => onUpdate({ multiline: event.currentTarget.checked })}
			/>
			Multiline
		</label>
	{/if}
	{#if field.type === 'listbox'}
		<label class="pdf-editor-field-settings-check">
			<input
				type="checkbox"
				checked={field.multiSelect}
				onchange={(event) => onUpdate({ multiSelect: event.currentTarget.checked })}
			/>
			Allow multiple selections
		</label>
	{/if}
	<button type="button" class="pdf-editor-field-settings-button pdf-editor-field-settings-danger" onclick={onDelete}>
		Delete field
	</button>
</section>

<style>
	.pdf-editor-field-settings {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		padding-top: 0.5rem;
		border-top: 1px solid var(--pdf-editor-border, #e5e5e5);
	}

	.pdf-editor-field-settings-title {
		margin: 0;
		font-size: 12px;
		font-weight: 600;
	}

	.pdf-editor-field-settings-row {
		font-size: 12px;
		font-weight: 500;
	}

	.pdf-editor-field-settings-input {
		min-width: 0;
		padding: 0.25rem 0.375rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.25rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 12px;
	}

	.pdf-editor-field-settings-options {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.pdf-editor-field-settings-options li {
		display: flex;
		gap: 0.25rem;
	}

	.pdf-editor-field-settings-options .pdf-editor-field-settings-input {
		flex: 1;
	}

	.pdf-editor-field-settings-check {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		font-size: 12px;
	}

	.pdf-editor-field-settings-button {
		align-self: flex-start;
		padding: 0.125rem 0.5rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.25rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.pdf-editor-field-settings-danger {
		color: #b91c1c;
	}

	.pdf-editor-field-settings-error {
		margin: 0;
		color: #b91c1c;
		font-size: 12px;
	}

	.pdf-editor-field-settings-hint {
		margin: 0;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}
</style>
