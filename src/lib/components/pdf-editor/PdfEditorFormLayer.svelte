<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	AcroForm fields of one page as HTML controls over the rendered page.
	Upstream fills fields through EmbedPDF's PDFium form plugin; this port
	reads them with pdf-lib (form-fields.ts) and shows a control per widget.
	In Forms mode the controls are fillable; in other modes only the values
	that differ from the document are drawn, as static text, so the preview
	shows what the saved PDF will contain. In form design, every widget is a
	box to select, drag or resize by its corner. Source widgets that design
	moved or deleted are covered in white, since the rendered page still
	draws them.
-->
<script lang="ts">
	import { FORM_FIELD_TYPE_LABELS, type PdfEditorDesignField } from './form-design.js';
	import type { PdfEditorFormField, PdfEditorFormValues, PdfEditorFormWidget, PdfEditorRect } from './types.js';

	interface Props {
		/** Every field of the document; only widgets on `pageNumber` are shown. */
		fields: readonly PdfEditorDesignField[];
		/** The fields as the source PDF has them; differs from `fields` after form design. */
		sourceFields?: readonly PdfEditorFormField[];
		/** Form design: widgets are boxes to select, move and resize. */
		design?: boolean;
		selectedField?: string | null;
		onSelectField?: (name: string) => void;
		onWidgetRect?: (name: string, index: number, rect: PdfEditorRect) => void;
		/** Fill mode: a signature field was clicked. */
		onSign?: (field: PdfEditorFormField, widget: PdfEditorFormWidget) => void;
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

	let {
		fields,
		sourceFields = fields,
		design = false,
		selectedField = null,
		onSelectField,
		onWidgetRect,
		onSign,
		pageNumber,
		values,
		scale,
		interactive,
		isHidden,
		onChange,
		onCommit
	}: Props = $props();

	const uid = $props.id();

	interface Entry {
		field: PdfEditorDesignField;
		widget: PdfEditorFormWidget;
		index: number;
		key: string;
		value: string;
	}

	const sameRect = (a: PdfEditorRect, b: PdfEditorRect) =>
		a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

	/** The first item per key, like Array.find, so lookups stay O(1) per widget. */
	function firstByKey<T>(items: readonly T[], key: (item: T) => string | undefined): Map<string, T> {
		const map = new Map<string, T>();
		for (const item of items) {
			const name = key(item);
			if (name !== undefined && !map.has(name)) map.set(name, item);
		}
		return map;
	}

	const sourceByName = $derived(firstByKey(sourceFields, (item) => item.name));
	const fieldBySourceName = $derived(firstByKey(fields, (item) => item.sourceName));

	/** Whether the rendered page already draws this widget where it is. */
	function inSource(field: PdfEditorDesignField, index: number): boolean {
		if (fields === sourceFields) return true;
		const source = field.sourceName === undefined ? undefined : sourceByName.get(field.sourceName);
		const original = source?.widgets[index];
		return !!original && sameRect(original.rect, field.widgets[index]!.rect);
	}

	const entries = $derived.by(() => {
		const list: Entry[] = [];
		for (const field of fields) {
			const value = values[field.name] ?? field.value;
			const fillable = field.type !== 'button' && field.type !== 'signature';
			field.widgets.forEach((widget, index) => {
				if (widget.pageNumber !== pageNumber) return;
				if (isHidden?.(pageNumber, widget.rect)) return;
				// Outside Forms mode the canvas already shows unchanged values of unmoved widgets.
				if (!interactive && inSource(field, index) && (!fillable || value === field.value)) return;
				list.push({ field, widget, index, key: `${field.name}#${index}`, value });
			});
		}
		return list;
	});

	/** Source widgets on this page that design moved or deleted. */
	const masks = $derived.by(() => {
		if (fields === sourceFields) return [];
		const list: PdfEditorRect[] = [];
		for (const source of sourceFields) {
			const current = fieldBySourceName.get(source.name);
			source.widgets.forEach((widget, index) => {
				if (widget.pageNumber !== pageNumber) return;
				const now = current?.widgets[index];
				if (!now || !sameRect(now.rect, widget.rect)) list.push(widget.rect);
			});
		}
		return list;
	});

	// Design drag: the widget being moved or resized and its live rect.
	let drag = $state<{ key: string; mode: 'move' | 'resize'; startX: number; startY: number; from: PdfEditorRect; rect: PdfEditorRect } | null>(
		null
	);

	function startDrag(event: PointerEvent, entry: Entry, mode: 'move' | 'resize'): void {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		onSelectField?.(entry.field.name);
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		drag = { key: entry.key, mode, startX: event.clientX, startY: event.clientY, from: entry.widget.rect, rect: entry.widget.rect };
	}

	function moveDrag(event: PointerEvent): void {
		if (!drag) return;
		const dx = (event.clientX - drag.startX) / scale;
		const dy = (event.clientY - drag.startY) / scale;
		const { from } = drag;
		drag.rect =
			drag.mode === 'move'
				? { ...from, x: from.x + dx, y: from.y + dy }
				: { ...from, width: Math.max(8, from.width + dx), height: Math.max(8, from.height + dy) };
	}

	function endDrag(entry: Entry): void {
		const done = drag;
		drag = null;
		if (done && done.key === entry.key && !sameRect(done.rect, done.from)) {
			onWidgetRect?.(entry.field.name, entry.index, done.rect);
		}
	}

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
		if (entry.field.type === 'button') return entry.field.name;
		if (entry.field.type === 'signature') return '';
		return entry.value;
	}
</script>

<div class="pdf-editor-form-layer" data-testid="pdf-editor-form-layer">
	{#each masks as rect, index (index)}
		<div class="pdf-editor-form-mask" style={boxStyle(rect)}></div>
	{/each}
	{#each entries as entry (entry.key)}
		{@const { field, widget } = entry}
		{#if interactive && design}
			{@const rect = drag?.key === entry.key ? drag.rect : widget.rect}
			<div
				class="pdf-editor-form-design"
				class:selected={selectedField === field.name}
				role="button"
				tabindex="0"
				aria-label={`${field.name} (${FORM_FIELD_TYPE_LABELS[field.type]})`}
				aria-pressed={selectedField === field.name}
				data-testid="pdf-editor-form-design-widget"
				data-field-name={field.name}
				style={boxStyle(rect)}
				onpointerdown={(event) => startDrag(event, entry, 'move')}
				onpointermove={moveDrag}
				onpointerup={() => endDrag(entry)}
				onpointercancel={() => (drag = null)}
				onkeydown={(event) => {
					if (event.key === 'Enter' || event.key === ' ') {
						event.preventDefault();
						onSelectField?.(field.name);
					}
				}}
			>
				<span class="pdf-editor-form-design-label">{field.name}</span>
				{#if selectedField === field.name}
					<span
						class="pdf-editor-form-design-handle"
						role="presentation"
						data-testid="pdf-editor-form-resize"
						onpointerdown={(event) => startDrag(event, entry, 'resize')}
						onpointermove={moveDrag}
						onpointerup={() => endDrag(entry)}
					></span>
				{/if}
			</div>
		{:else if !interactive || field.type === 'button'}
			<div
				class="pdf-editor-form-static"
				class:pdf-editor-form-mark={field.type === 'checkbox' || field.type === 'radio'}
				class:pdf-editor-form-round={field.type === 'radio'}
				class:pdf-editor-form-new={!inSource(field, entry.index)}
				class:pdf-editor-form-button={field.type === 'button'}
				data-testid="pdf-editor-form-value"
				data-field-name={field.name}
				style={`${boxStyle(widget.rect)}; ${fontStyle(field, widget.rect)}`}
			>
				{staticText(entry)}
			</div>
		{:else if field.type === 'signature'}
			<button
				type="button"
				class="pdf-editor-form-control pdf-editor-form-sign"
				aria-label={`Sign ${field.name}`}
				data-field-name={field.name}
				style={`${boxStyle(widget.rect)}; ${fontStyle(field, widget.rect)}`}
				disabled={field.readOnly}
				onclick={() => onSign?.(field, widget)}
			>
				Sign here
			</button>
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

	/* Widgets the rendered page does not draw: designed ones, and what they replaced. */
	.pdf-editor-form-new {
		border-color: #9ca3af;
	}

	.pdf-editor-form-button {
		justify-content: center;
		border-color: #9ca3af;
		background: #f3f4f6;
	}

	.pdf-editor-form-mask {
		position: absolute;
		background: #ffffff;
	}

	.pdf-editor-form-sign {
		border-style: dashed;
		cursor: pointer;
		color: #1d4ed8;
	}

	.pdf-editor-form-design {
		position: absolute;
		box-sizing: border-box;
		border: 1px dashed #2563eb;
		background: rgb(37 99 235 / 0.08);
		pointer-events: auto;
		cursor: move;
		touch-action: none;
		overflow: visible;
	}

	.pdf-editor-form-design.selected {
		border-style: solid;
		border-width: 2px;
		background: rgb(37 99 235 / 0.16);
	}

	.pdf-editor-form-design:focus-visible {
		outline: 2px solid #2563eb;
		outline-offset: 1px;
	}

	.pdf-editor-form-design-label {
		position: absolute;
		bottom: 100%;
		left: -1px;
		padding: 0 3px;
		border-radius: 2px 2px 0 0;
		background: #2563eb;
		color: #ffffff;
		font: 10px/1.4 Helvetica, Arial, sans-serif;
		white-space: nowrap;
		pointer-events: none;
	}

	.pdf-editor-form-design-handle {
		position: absolute;
		right: -5px;
		bottom: -5px;
		width: 8px;
		height: 8px;
		border: 1px solid #2563eb;
		background: #ffffff;
		cursor: nwse-resize;
	}
</style>
