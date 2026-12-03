<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	The Properties and Comments side panels of Annotate mode. Properties edits
	the selected annotation, or the active tool's style when nothing is
	selected; Comments lists every annotation with its author and comment.
-->
<script lang="ts">
	import { annotationLabel, toolSpec, type PdfEditorTool, type PdfEditorToolStyle } from './constants.js';
	import type { PdfEditorAnnotationPatch } from './document-model.js';
	import type { PdfEditorAnnotation } from './types.js';

	interface Props {
		panel: 'properties' | 'comments';
		/** Every visible annotation, in edited page order. */
		annotations: readonly PdfEditorAnnotation[];
		selectedIds: readonly string[];
		/** 1-based position of an annotation's page in the edited document. */
		pagePosition: (annotation: PdfEditorAnnotation) => number;
		colorPresets: readonly string[];
		tool: PdfEditorTool;
		toolStyle: PdfEditorToolStyle | null;
		onSelect?: (annotation: PdfEditorAnnotation) => void;
		onUpdate?: (id: string, patch: PdfEditorAnnotationPatch) => void;
		onToolStyleChange?: (patch: Partial<PdfEditorToolStyle>) => void;
		onDelete?: (id: string) => void;
		/** Comment replies, listed under the annotation they answer. */
		replies?: readonly PdfEditorAnnotation[];
		onReply?: (parentId: string, contents: string) => void;
	}

	let {
		panel,
		annotations,
		selectedIds,
		pagePosition,
		colorPresets,
		tool,
		toolStyle,
		onSelect,
		onUpdate,
		onToolStyleChange,
		onDelete,
		replies = [],
		onReply
	}: Props = $props();

	const STROKED = new Set(['ink', 'inkHighlighter', 'square', 'circle', 'line', 'lineArrow', 'polyline', 'polygon']);

	// The comment being replied to and the reply typed so far.
	let replyingTo: string | null = $state(null);
	let replyText = $state('');

	function sendReply(parentId: string): void {
		if (!replyText.trim()) return;
		onReply?.(parentId, replyText);
		replyText = '';
		replyingTo = null;
	}

	const selected = $derived(
		selectedIds.length === 1 ? annotations.find((item) => item.id === selectedIds[0]) : undefined
	);
	const toolName = $derived(tool === 'select' ? '' : (toolSpec(tool)?.label ?? ''));

	function formatDate(iso: string): string {
		const date = new Date(iso);
		return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
	}
</script>

{#snippet colorSwatches(current: string, onPick: (color: string) => void)}
	<div class="pdf-editor-swatches" role="group" aria-label="Color">
		{#each colorPresets as color (color)}
			<button
				type="button"
				class="pdf-editor-swatch"
				aria-label={`Color ${color}`}
				aria-pressed={current.toLowerCase() === color.toLowerCase()}
				style:background={color}
				onclick={() => onPick(color)}
			></button>
		{/each}
	</div>
{/snippet}

{#if panel === 'properties'}
	<section class="pdf-editor-panel" aria-label="Properties">
		<h3 class="pdf-editor-panel-title">Properties</h3>
		{#if selected}
			{@const item = selected}
			<p class="pdf-editor-panel-subtitle">
				{annotationLabel(item)} · {item.author}
			</p>
			<span class="pdf-editor-field-label">Color</span>
			{@render colorSwatches(item.color, (color) => onUpdate?.(item.id, { color }))}
			<label class="pdf-editor-field">
				<span class="pdf-editor-field-label">Opacity {Math.round(item.opacity * 100)}%</span>
				<input
					type="range"
					min="0.1"
					max="1"
					step="0.05"
					aria-label="Opacity"
					value={item.opacity}
					onchange={(event) => onUpdate?.(item.id, { opacity: Number(event.currentTarget.value) })}
				/>
			</label>
			{#if STROKED.has(item.tool)}
				<label class="pdf-editor-field">
					<span class="pdf-editor-field-label">Stroke width {item.strokeWidth ?? 2} pt</span>
					<input
						type="range"
						min="1"
						max="24"
						step="1"
						aria-label="Stroke width"
						value={item.strokeWidth ?? 2}
						onchange={(event) => onUpdate?.(item.id, { strokeWidth: Number(event.currentTarget.value) })}
					/>
				</label>
			{/if}
			{#if item.tool === 'freeText'}
				<label class="pdf-editor-field">
					<span class="pdf-editor-field-label">Font size {item.fontSize ?? 14} pt</span>
					<input
						type="range"
						min="6"
						max="48"
						step="1"
						aria-label="Font size"
						value={item.fontSize ?? 14}
						onchange={(event) => onUpdate?.(item.id, { fontSize: Number(event.currentTarget.value) })}
					/>
				</label>
			{/if}
			<label class="pdf-editor-field">
				<span class="pdf-editor-field-label">{item.tool === 'freeText' ? 'Text' : 'Comment'}</span>
				<textarea
					rows="3"
					aria-label={item.tool === 'freeText' ? 'Text' : 'Comment'}
					value={item.contents}
					onchange={(event) => onUpdate?.(item.id, { contents: event.currentTarget.value })}
				></textarea>
			</label>
			<p class="pdf-editor-panel-meta">Modified {formatDate(item.modifiedAt)}</p>
			<button type="button" class="pdf-editor-panel-button pdf-editor-panel-danger" onclick={() => onDelete?.(item.id)}>
				Delete annotation
			</button>
		{:else if toolStyle && toolName}
			{@const style = toolStyle}
			<p class="pdf-editor-panel-subtitle">{toolName} defaults</p>
			<span class="pdf-editor-field-label">Color</span>
			{@render colorSwatches(style.color, (color) => onToolStyleChange?.({ color }))}
			<label class="pdf-editor-field">
				<span class="pdf-editor-field-label">Opacity {Math.round(style.opacity * 100)}%</span>
				<input
					type="range"
					min="0.1"
					max="1"
					step="0.05"
					aria-label="Opacity"
					value={style.opacity}
					onchange={(event) => onToolStyleChange?.({ opacity: Number(event.currentTarget.value) })}
				/>
			</label>
			{#if STROKED.has(tool)}
				<label class="pdf-editor-field">
					<span class="pdf-editor-field-label">Stroke width {style.strokeWidth} pt</span>
					<input
						type="range"
						min="1"
						max="24"
						step="1"
						aria-label="Stroke width"
						value={style.strokeWidth}
						onchange={(event) => onToolStyleChange?.({ strokeWidth: Number(event.currentTarget.value) })}
					/>
				</label>
			{/if}
			{#if tool === 'freeText'}
				<label class="pdf-editor-field">
					<span class="pdf-editor-field-label">Font size {style.fontSize} pt</span>
					<input
						type="range"
						min="6"
						max="48"
						step="1"
						aria-label="Font size"
						value={style.fontSize}
						onchange={(event) => onToolStyleChange?.({ fontSize: Number(event.currentTarget.value) })}
					/>
				</label>
			{/if}
		{:else}
			<p class="pdf-editor-panel-empty">Select an annotation, or pick a tool, to edit its properties.</p>
		{/if}
	</section>
{:else}
	<section class="pdf-editor-panel" aria-label="Comments">
		<h3 class="pdf-editor-panel-title">Comments</h3>
		{#if annotations.length === 0}
			<p class="pdf-editor-panel-empty">No annotations yet. Pick a tool to add one.</p>
		{:else}
			<ul class="pdf-editor-panel-list">
				{#each annotations as item (item.id)}
					{@const isSelected = selectedIds.includes(item.id)}
					<li class="pdf-editor-panel-item" class:selected={isSelected}>
						<button
							type="button"
							class="pdf-editor-panel-item-button"
							aria-pressed={isSelected}
							onclick={() => onSelect?.(item)}
						>
							<span class="pdf-editor-panel-item-title">{annotationLabel(item)}</span>
							<span class="pdf-editor-panel-meta">
								Page {pagePosition(item)} · {item.author} · {formatDate(item.modifiedAt)}
							</span>
							{#if item.contents && !isSelected}
								<span class="pdf-editor-panel-item-text">{item.contents}</span>
							{/if}
						</button>
						{#if isSelected}
							<textarea
								rows="2"
								aria-label={item.tool === 'freeText' ? 'Text' : 'Comment'}
								placeholder="Add a comment"
								value={item.contents}
								onchange={(event) => onUpdate?.(item.id, { contents: event.currentTarget.value })}
							></textarea>
						{/if}
						{#if replies.some((reply) => reply.inReplyTo === item.id)}
							<ul class="pdf-editor-panel-replies" aria-label="Replies">
								{#each replies.filter((reply) => reply.inReplyTo === item.id) as reply (reply.id)}
									<li class="pdf-editor-panel-reply">
										<span class="pdf-editor-panel-meta">{reply.author} · {formatDate(reply.modifiedAt)}</span>
										<span class="pdf-editor-panel-item-text">{reply.contents}</span>
										<button type="button" class="pdf-editor-panel-reply-action" onclick={() => onDelete?.(reply.id)}>
											Delete reply
										</button>
									</li>
								{/each}
							</ul>
						{/if}
						{#if onReply}
							{#if replyingTo === item.id}
								<textarea rows="2" aria-label="Reply" placeholder="Reply…" bind:value={replyText}></textarea>
								<div class="pdf-editor-panel-reply-actions">
									<button type="button" class="pdf-editor-panel-reply-action" onclick={() => (replyingTo = null)}>Cancel</button>
									<button type="button" class="pdf-editor-panel-reply-action" disabled={!replyText.trim()} onclick={() => sendReply(item.id)}>
										Send reply
									</button>
								</div>
							{:else}
								<button
									type="button"
									class="pdf-editor-panel-reply-action"
									onclick={() => {
										replyingTo = item.id;
										replyText = '';
									}}
								>
									Reply
								</button>
							{/if}
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

<style>
	.pdf-editor-panel-replies {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		margin: 0.25rem 0 0 0.75rem;
		padding: 0 0 0 0.5rem;
		border-left: 2px solid var(--pdf-editor-border, #e5e5e5);
		list-style: none;
	}

	.pdf-editor-panel-reply {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
	}

	.pdf-editor-panel-reply-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.375rem;
	}

	.pdf-editor-panel-reply-action {
		align-self: flex-start;
		padding: 0.125rem 0.375rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.25rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.pdf-editor-panel-reply-action:disabled {
		cursor: default;
		opacity: 0.45;
	}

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

	.pdf-editor-panel-empty,
	.pdf-editor-panel-meta {
		margin: 0;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}

	.pdf-editor-field {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.pdf-editor-field-label {
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}

	.pdf-editor-field textarea,
	.pdf-editor-panel-item textarea {
		width: 100%;
		box-sizing: border-box;
		padding: 0.375rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		resize: vertical;
	}

	.pdf-editor-swatches {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}

	.pdf-editor-swatch {
		width: 1.25rem;
		height: 1.25rem;
		padding: 0;
		border: 1px solid rgb(0 0 0 / 0.2);
		border-radius: 999px;
		cursor: pointer;
	}

	.pdf-editor-swatch[aria-pressed='true'] {
		outline: 2px solid var(--pdf-editor-accent, #2563eb);
		outline-offset: 1px;
	}

	.pdf-editor-panel-list {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.pdf-editor-panel-item {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 0.375rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
	}

	.pdf-editor-panel-item.selected {
		border-color: var(--pdf-editor-accent, #2563eb);
	}

	.pdf-editor-panel-item-button {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.125rem;
		padding: 0;
		border: none;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.pdf-editor-panel-item-title {
		font-weight: 500;
	}

	.pdf-editor-panel-item-text {
		font-size: 12px;
		overflow-wrap: anywhere;
	}

	.pdf-editor-panel-button {
		padding: 0.375rem 0.625rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.pdf-editor-panel-danger {
		color: #b91c1c;
	}
</style>
