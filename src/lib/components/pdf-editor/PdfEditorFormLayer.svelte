<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	AcroForm fields of one page as HTML controls over the rendered page.
	Upstream fills fields through EmbedPDF's PDFium form plugin; this port
	reads them with pdf-lib (form-fields.ts) and shows a control per widget.
	In Forms mode the controls are fillable; in other modes only the values
	that differ from the document are drawn, as static text, so the preview
	shows what the saved PDF will contain.
-->
<script lang="ts">
	import type { PdfEditorFormField, PdfEditorFormValues, PdfEditorFormWidget, PdfEditorRect } from './types.js';

	interface Props {
		/** Every field of the document; only widgets on `pageNumber` are shown. */
		fields: readonly PdfEditorFormField[];
		/** 1-based source page number. */
		pageNumber: number;
		values: PdfEditorFormValues;
		scale: number;
		/** Fillable controls (Forms mode) or static changed values (other modes). */
		interactive: boolean;
		/** Widgets for which this returns true are not shown (e.g. under applied redactions). */
		isHidden?: (pageNumber: number, rect: PdfEditorRect) => boolean;
		/** `typing` is true for keystrokes in a text field, so they can share one undo step. */
		onChange?: (name: string, value: string, typing: boolean) => void;
		/** A text field lost focus: the next keystroke starts a new undo step. */
		onCommit?: () => void;
	}

	let { fields, pageNumber, values, scale, interactive, isHidden, onChange, onCommit }: Props = $props();

	const uid = $props.id();

	interface Entry {
		field: PdfEditorFormField;
		widget: PdfEditorFormWidget;
		key: string;
		value: string;
	}

	const entries = $derived.by(() => {
		const list: Entry[] = [];
		for (const field of fields) {
			if (field.type === 'button' || field.type === 'signature') continue;
			const value = values[field.name] ?? field.value;
			// Outside Forms mode the canvas already shows unchanged values.
			if (!interactive && value === field.value) continue;
			field.widgets.forEach((widget, index) => {
				if (widget.pageNumber !== pageNumber) return;
				if (isHidden?.(pageNumber, widget.rect)) return;
				list.push({ field, widget, key: `${field.name}#${index}`, value });
			});
		}
		return list;
	});

	function boxStyle(rect: PdfEditorRect): string {
		return [
			`left: ${rect.x * scale}px`,
			`top: ${rect.y * scale}px`,
			`width: ${rect.width * scale}px`,
			`height: ${rect.height * scale}px`
		].join('; ');
	}

	function fontStyle(field: PdfEditorFormField, rect: PdfEditorRect): string {
		const size = field.multiline || field.type === 'listbox' ? 11 : Math.max(6, Math.min(12, rect.height * 0.62));
		return `font-size: ${size * scale}px`;
	}

	function isOn(entry: Entry): boolean {
		if (entry.field.type === 'radio') return entry.value === entry.widget.exportValue;
		return entry.value !== '' && entry.value !== 'Off';
	}

	function selectedOptions(value: string): string[] {
		return value === '' ? [] : value.split('\n');
	}

	function staticText(entry: Entry): string {
		if (entry.field.type === 'checkbox') return isOn(entry) ? '✓' : '';
		if (entry.field.type === 'radio') return isOn(entry) ? '●' : '';
		return entry.value;
	}
</script>

<div class="pdf-editor-form-layer" data-testid="pdf-editor-form-layer">
	{#each entries as entry (entry.key)}
		{@const { field, widget } = entry}
		{#if !interactive}
			<div
				class="pdf-editor-form-static"
				class:pdf-editor-form-mark={field.type === 'checkbox' || field.type === 'radio'}
				class:pdf-editor-form-round={field.type === 'radio'}
				data-testid="pdf-editor-form-value"
				data-field-name={field.name}
				style={`${boxStyle(widget.rect)}; ${fontStyle(field, widget.rect)}`}
			>
				{staticText(entry)}
			</div>
		{:else if field.type === 'text'}
			{#if field.multiline}
				<textarea
					class="pdf-editor-form-control"
					aria-label={field.name}
					data-field-name={field.name}
					style={`${boxStyle(widget.rect)}; ${fontStyle(field, widget.rect)}`}
					value={entry.value}
					readonly={field.readOnly}
					maxlength={field.maxLength}
					oninput={(event) => onChange?.(field.name, event.currentTarget.value, true)}
					onblur={() => onCommit?.()}
				></textarea>
			{:else}
				<input
					type="text"
					class="pdf-editor-form-control"
					aria-label={field.name}
					data-field-name={field.name}
					style={`${boxStyle(widget.rect)}; ${fontStyle(field, widget.rect)}`}
					value={entry.value}
					readonly={field.readOnly}
					maxlength={field.maxLength}
					oninput={(event) => onChange?.(field.name, event.currentTarget.value, true)}
					onblur={() => onCommit?.()}
				/>
			{/if}
		{:else if field.type === 'checkbox'}
			<input
				type="checkbox"
				class="pdf-editor-form-control pdf-editor-form-toggle"
				aria-label={field.name}
				data-field-name={field.name}
				style={boxStyle(widget.rect)}
				checked={isOn(entry)}
				disabled={field.readOnly}
				onchange={(event) =>
					onChange?.(field.name, event.currentTarget.checked ? (widget.exportValue ?? 'Yes') : 'Off', false)}
			/>
		{:else if field.type === 'radio'}
			<input
				type="radio"
				class="pdf-editor-form-control pdf-editor-form-toggle"
				name={`${uid}-${field.name}`}
				aria-label={`${field.name}: ${widget.exportValue ?? ''}`}
				data-field-name={field.name}
				style={boxStyle(widget.rect)}
				checked={isOn(entry)}
				disabled={field.readOnly}
				onchange={() => onChange?.(field.name, widget.exportValue ?? 'Off', false)}
			/>
		{:else if field.type === 'combobox'}
			<select
				class="pdf-editor-form-control"
				aria-label={field.name}
				data-field-name={field.name}
				style={`${boxStyle(widget.rect)}; ${fontStyle(field, widget.rect)}`}
				value={entry.value}
				disabled={field.readOnly}
				onchange={(event) => onChange?.(field.name, event.currentTarget.value, false)}
			>
				<option value=""></option>
				{#each field.options as option (option)}
					<option value={option}>{option}</option>
				{/each}
			</select>
		{:else if field.type === 'listbox'}
			{@const chosen = selectedOptions(entry.value)}
			<select
				class="pdf-editor-form-control pdf-editor-form-list"
				aria-label={field.name}
				data-field-name={field.name}
				style={`${boxStyle(widget.rect)}; ${fontStyle(field, widget.rect)}`}
				multiple={field.multiSelect}
				size={Math.max(2, field.options.length)}
				disabled={field.readOnly}
				onchange={(event) =>
					onChange?.(
						field.name,
						[...event.currentTarget.selectedOptions].map((option) => option.value).join('\n'),
						false
					)}
			>
				{#each field.options as option (option)}
					<option value={option} selected={chosen.includes(option)}>{option}</option>
				{/each}
			</select>
		{/if}
	{/each}
</div>

<style>
	.pdf-editor-form-layer {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.pdf-editor-form-control,
	.pdf-editor-form-static {
		position: absolute;
		box-sizing: border-box;
		margin: 0;
		padding: 0 2px;
		border: 1px solid rgb(37 99 235 / 0.55);
		border-radius: 2px;
		/* Opaque, so the page's own field appearance does not show through. */
		background: #eef4ff;
		color: #111827;
		font-family: Helvetica, Arial, sans-serif;
		line-height: 1.2;
	}

	.pdf-editor-form-control {
		pointer-events: auto;
	}

	.pdf-editor-form-control:focus-visible {
		outline: 2px solid #2563eb;
		outline-offset: 1px;
	}

	textarea.pdf-editor-form-control {
		padding: 2px;
		resize: none;
	}

	.pdf-editor-form-toggle {
		padding: 0;
		accent-color: #2563eb;
	}

	.pdf-editor-form-list {
		padding: 0;
		overflow: auto;
	}

	.pdf-editor-form-static {
		display: flex;
		align-items: center;
		overflow: hidden;
		white-space: pre-wrap;
		border-color: transparent;
		background: #ffffff;
	}

	.pdf-editor-form-mark {
		justify-content: center;
		padding: 0;
		border-color: #6b7280;
		line-height: 1;
	}

	.pdf-editor-form-round {
		border-radius: 50%;
	}
</style>
