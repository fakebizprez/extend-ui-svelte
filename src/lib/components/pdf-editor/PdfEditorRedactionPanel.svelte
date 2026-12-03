<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	The Redactions side panel, like upstream's PdfEditorRedactionsPanel: the
	pending marks in page order with Apply and Remove mark, and Clear all /
	Apply all. Applying asks for confirmation in the editor first.
-->
<script lang="ts">
	import type { PdfEditorRedaction } from './types.js';

	interface Props {
		/** Pending marks. */
		marks: readonly PdfEditorRedaction[];
		/** Position of a mark's page in the edited document (1-based). */
		pagePosition: (mark: PdfEditorRedaction) => number;
		/** The mark shown on the page. */
		activeId?: string | null;
		/** Number of applied redactions, shown under the list. */
		appliedCount?: number;
		onFocus?: (mark: PdfEditorRedaction) => void;
		onApply?: (mark: PdfEditorRedaction) => void;
		onRemove?: (mark: PdfEditorRedaction) => void;
		onApplyAll?: () => void;
		onClearAll?: () => void;
	}

	let {
		marks,
		pagePosition,
		activeId = null,
		appliedCount = 0,
		onFocus,
		onApply,
		onRemove,
		onApplyAll,
		onClearAll
	}: Props = $props();

	const items = $derived(
		marks
			.map((mark) => ({ mark, page: pagePosition(mark) }))
			.sort((a, b) => a.page - b.page)
	);
</script>

<section class="pdf-editor-redactions" aria-label="Redactions">
	<h3 class="pdf-editor-redactions-title">Redactions</h3>
	{#if items.length === 0}
		<div class="pdf-editor-redactions-empty">
			<p class="pdf-editor-redactions-subtitle">No pending redactions</p>
			<p class="pdf-editor-redactions-hint">
				Use the Redact tools to mark text or areas. Marks stay editable until you apply them.
			</p>
		</div>
	{:else}
		<ul class="pdf-editor-redactions-list">
			{#each items as { mark, page } (mark.id)}
				<li
					class="pdf-editor-redactions-item"
					class:active={mark.id === activeId}
					data-testid="pdf-editor-redaction-item"
				>
					<button type="button" class="pdf-editor-redactions-focus" onclick={() => onFocus?.(mark)}>
						<span class="pdf-editor-redactions-kind">
							{mark.kind === 'text' ? 'Text' : 'Area'}
							<span class="pdf-editor-redactions-page">page {page}</span>
						</span>
						{#if mark.kind === 'text' && mark.text}
							<span class="pdf-editor-redactions-text">“{mark.text}”</span>
						{/if}
					</button>
					<span class="pdf-editor-redactions-actions">
						<button type="button" class="pdf-editor-redactions-action" title="Apply" onclick={() => onApply?.(mark)}>
							Apply
						</button>
						<button
							type="button"
							class="pdf-editor-redactions-action"
							aria-label="Remove mark"
							title="Remove mark"
							onclick={() => onRemove?.(mark)}
						>
							<span aria-hidden="true">&times;</span>
						</button>
					</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if appliedCount > 0}
		<p class="pdf-editor-redactions-hint" data-testid="pdf-editor-applied-redactions">
			{appliedCount} applied {appliedCount === 1 ? 'redaction' : 'redactions'}: removed from the saved PDF.
		</p>
	{/if}
	{#if items.length > 0}
		<div class="pdf-editor-redactions-footer">
			<button type="button" class="pdf-editor-redactions-button" onclick={() => onClearAll?.()}>Clear all</button>
			<button type="button" class="pdf-editor-redactions-button pdf-editor-redactions-apply" onclick={() => onApplyAll?.()}>
				Apply all
			</button>
		</div>
	{/if}
</section>

<style>
	.pdf-editor-redactions {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0.75rem;
	}

	.pdf-editor-redactions-title {
		margin: 0;
		font-size: 13px;
		font-weight: 600;
	}

	.pdf-editor-redactions-empty {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 1rem 0;
		text-align: center;
	}

	.pdf-editor-redactions-subtitle {
		margin: 0;
		font-weight: 500;
	}

	.pdf-editor-redactions-hint {
		margin: 0;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}

	.pdf-editor-redactions-list {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.pdf-editor-redactions-item {
		display: flex;
		align-items: flex-start;
		gap: 0.25rem;
		padding: 0.25rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
	}

	.pdf-editor-redactions-item.active {
		border-color: #dc2626;
		box-shadow: 0 0 0 1px rgb(220 38 38 / 0.4);
	}

	.pdf-editor-redactions-focus {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.125rem;
		min-width: 0;
		padding: 0.125rem 0.25rem;
		border: none;
		border-radius: 0.25rem;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.pdf-editor-redactions-focus:hover {
		background: rgb(220 38 38 / 0.06);
	}

	.pdf-editor-redactions-kind {
		font-weight: 500;
	}

	.pdf-editor-redactions-page {
		margin-left: 0.375rem;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
		font-weight: 400;
	}

	.pdf-editor-redactions-text {
		max-width: 100%;
		overflow: hidden;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
		font-style: italic;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pdf-editor-redactions-actions {
		display: flex;
		flex-shrink: 0;
		gap: 0.125rem;
	}

	.pdf-editor-redactions-action {
		padding: 0.125rem 0.375rem;
		border: 1px solid transparent;
		border-radius: 0.25rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.pdf-editor-redactions-action:hover {
		border-color: var(--pdf-editor-border, #e5e5e5);
	}

	.pdf-editor-redactions-footer {
		display: flex;
		gap: 0.5rem;
		padding-top: 0.5rem;
		border-top: 1px solid var(--pdf-editor-border, #e5e5e5);
	}

	.pdf-editor-redactions-button {
		flex: 1;
		padding: 0.25rem 0.5rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.pdf-editor-redactions-apply {
		border-color: #b91c1c;
		background: #b91c1c;
		color: #ffffff;
	}
</style>
