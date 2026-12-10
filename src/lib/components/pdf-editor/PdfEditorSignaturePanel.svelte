<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's saved signatures panel: create a signature, click a saved
	signature or initials to place it with the next click on the page, or
	delete it.
-->
<script lang="ts">
	import type { PdfEditorSignatureKind } from './signatures.js';
	import type { PdfEditorSignatureEntry } from './types.js';

	interface Props {
		entries: readonly PdfEditorSignatureEntry[];
		/** The signature waiting to be placed, if any. */
		placement: { entryId: string; kind: PdfEditorSignatureKind } | null;
		disabled?: boolean;
		onCreate?: () => void;
		onPlace?: (entryId: string, kind: PdfEditorSignatureKind) => void;
		onDelete?: (entryId: string) => void;
	}

	let { entries, placement, disabled = false, onCreate, onPlace, onDelete }: Props = $props();

	const isActive = (entryId: string, kind: PdfEditorSignatureKind) =>
		placement?.entryId === entryId && placement.kind === kind;

	/** Upstream's formatRelativeDate, via Intl. */
	function formatRelative(time: number): string {
		const seconds = Math.round((time - Date.now()) / 1000);
		const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
		const steps: [Intl.RelativeTimeFormatUnit, number][] = [
			['second', 60],
			['minute', 60],
			['hour', 24],
			['day', 7],
			['week', 4.35],
			['month', 12],
			['year', Infinity]
		];
		let value = seconds;
		for (const [unit, size] of steps) {
			if (Math.abs(value) < size) return format.format(Math.round(value), unit);
			value /= size;
		}
		return format.format(Math.round(value), 'year');
	}
</script>

<section class="pdf-editor-panel" aria-label="Signatures">
	<h3 class="pdf-editor-panel-title">Signatures</h3>
	<button
		type="button"
		class="pdf-editor-panel-button pdf-editor-panel-primary"
		{disabled}
		onclick={() => onCreate?.()}
	>
		Create signature
	</button>
	{#if entries.length === 0}
		<div class="pdf-editor-panel-empty-state">
			<p class="pdf-editor-panel-subtitle">No signatures yet</p>
			<p class="pdf-editor-panel-empty">
				Draw, type, or upload a signature, then click it to place it on the page.
			</p>
		</div>
	{:else}
		<ul class="pdf-editor-panel-list">
			{#each entries as entry (entry.id)}
				<li class="pdf-editor-signature-entry">
					<div class="pdf-editor-signature-header">
						<span class="pdf-editor-panel-empty">Saved {formatRelative(entry.createdAt)}</span>
						<button
							type="button"
							class="pdf-editor-signature-delete"
							aria-label="Delete signature"
							title="Delete signature"
							onclick={() => onDelete?.(entry.id)}
						>
							&#10005;
						</button>
					</div>
					<div class="pdf-editor-signature-choices">
						<button
							type="button"
							class="pdf-editor-signature-choice"
							{disabled}
							aria-pressed={isActive(entry.id, 'signature')}
							onclick={() => onPlace?.(entry.id, 'signature')}
						>
							<img src={entry.signature.dataUrl} alt="Signature" />
						</button>
						{#if entry.initials}
							<button
								type="button"
								class="pdf-editor-signature-choice pdf-editor-signature-initials"
								{disabled}
								aria-pressed={isActive(entry.id, 'initials')}
								onclick={() => onPlace?.(entry.id, 'initials')}
							>
								<img src={entry.initials.dataUrl} alt="Initials" />
							</button>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
	{#if placement}
		<p class="pdf-editor-panel-empty pdf-editor-signature-hint">
			Click a page to place your {placement.kind === 'initials' ? 'initials' : 'signature'}.
		</p>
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

	.pdf-editor-panel-button {
		padding: 0.375rem 0.625rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.pdf-editor-panel-primary {
		border-color: var(--pdf-editor-accent, #2563eb);
		background: var(--pdf-editor-accent, #2563eb);
		color: #ffffff;
	}

	.pdf-editor-panel-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.pdf-editor-signature-entry {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0.625rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.5rem;
	}

	.pdf-editor-signature-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.pdf-editor-signature-delete {
		width: 1.5rem;
		height: 1.5rem;
		padding: 0;
		border: none;
		border-radius: 0.25rem;
		background: transparent;
		color: var(--pdf-editor-muted, #525252);
		cursor: pointer;
	}

	.pdf-editor-signature-choices {
		display: flex;
		gap: 0.5rem;
	}

	/* Saved images show on white, like paper. */
	.pdf-editor-signature-choice {
		display: flex;
		flex: 2;
		align-items: center;
		justify-content: center;
		min-width: 0;
		height: 4rem;
		padding: 0;
		border: 1px dashed var(--pdf-editor-border, #d4d4d4);
		border-radius: 0.375rem;
		background: #ffffff;
		cursor: pointer;
	}

	.pdf-editor-signature-initials {
		flex: 1;
	}

	.pdf-editor-signature-choice[aria-pressed='true'] {
		border: 1px solid var(--pdf-editor-accent, #2563eb);
		box-shadow: 0 0 0 1px var(--pdf-editor-accent, #2563eb);
	}

	.pdf-editor-signature-choice:disabled {
		cursor: default;
		opacity: 0.5;
	}

	.pdf-editor-signature-choice img {
		max-width: 90%;
		max-height: 3rem;
		object-fit: contain;
	}

	.pdf-editor-signature-hint {
		padding-top: 0.5rem;
		border-top: 1px solid var(--pdf-editor-border, #e5e5e5);
	}
</style>
