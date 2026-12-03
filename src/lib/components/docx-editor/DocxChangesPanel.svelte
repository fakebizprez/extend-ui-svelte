<!--
	MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
	Tracked changes list for the DOCX editor. Port addition: upstream's editor
	shows tracked changes through @extend-ai/react-docx (React-only) with no
	accept or reject controls in the preview; here each change can be accepted
	or rejected, one at a time or all at once. Changes use the DOCX viewer's
	DocxTrackedChange shape.
-->
<script lang="ts">
	import type { DocxTrackedChange } from '../../engines/docx/index.js';

	interface Props {
		changes: DocxTrackedChange[];
		/** Disables accept and reject (read-only documents). */
		disabled?: boolean;
		onAccept: (id: string) => void;
		onReject: (id: string) => void;
		onAcceptAll: () => void;
		onRejectAll: () => void;
	}

	let { changes, disabled = false, onAccept, onReject, onAcceptAll, onRejectAll }: Props = $props();

	function excerpt(text: string): string {
		const clean = text || '(formatting or object)';
		return clean.length > 80 ? `${clean.slice(0, 79)}…` : clean;
	}

	function describe(change: DocxTrackedChange): string {
		const kind = change.kind === 'insertion' ? 'insertion' : 'deletion';
		return `${kind} “${excerpt(change.text)}” by ${change.author || 'Unknown author'}`;
	}
</script>

<aside class="docx-changes" aria-label="Tracked changes">
	<div class="docx-changes-header">
		<p class="docx-changes-title">Tracked changes</p>
		<span class="docx-changes-count">{changes.length}</span>
	</div>
	{#if changes.length === 0}
		<p class="docx-changes-empty">No tracked changes</p>
	{:else}
		<div class="docx-changes-actions">
			<button type="button" {disabled} onclick={onAcceptAll}>Accept all</button>
			<button type="button" {disabled} onclick={onRejectAll}>Reject all</button>
		</div>
		<ul class="docx-changes-list">
			{#each changes as change (`${change.kind}:${change.id}`)}
				<li class="docx-change" data-change-id={change.id} data-kind={change.kind}>
					<p class="docx-change-meta">
						<span class="docx-change-kind {change.kind}">
							{change.kind === 'insertion' ? 'Inserted' : 'Deleted'}
						</span>
						<span>{change.author || 'Unknown author'}</span>
						{#if change.date}
							<time datetime={change.date}>{change.date.slice(0, 10)}</time>
						{/if}
					</p>
					<p class="docx-change-text">{excerpt(change.text)}</p>
					<div class="docx-change-buttons">
						<button
							type="button"
							{disabled}
							aria-label={`Accept ${describe(change)}`}
							onclick={() => onAccept(change.id)}>Accept</button
						>
						<button
							type="button"
							{disabled}
							aria-label={`Reject ${describe(change)}`}
							onclick={() => onReject(change.id)}>Reject</button
						>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</aside>

<style>
	.docx-changes {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		width: 16rem;
		max-height: 70vh;
		overflow: auto;
		padding: 0.75rem;
		border: 1px solid #e5e7eb;
		border-radius: 0.5rem;
		background: #f9fafb;
		font-size: 0.8125rem;
	}
	:global(.docx-editor.dark) .docx-changes {
		background: #1f2937;
		border-color: #374151;
	}
	.docx-changes-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.docx-changes-title {
		margin: 0;
		font-weight: 600;
	}
	.docx-changes-count {
		min-width: 1.5rem;
		padding: 0 0.375rem;
		border-radius: 999px;
		background: #e5e7eb;
		text-align: center;
	}
	:global(.docx-editor.dark) .docx-changes-count {
		background: #374151;
	}
	.docx-changes-empty {
		margin: 0;
		opacity: 0.75;
	}
	.docx-changes-actions,
	.docx-change-buttons {
		display: flex;
		gap: 0.375rem;
	}
	.docx-changes-list {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.docx-change {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 0.5rem;
		border: 1px solid #e5e7eb;
		border-radius: 0.375rem;
		background: #ffffff;
	}
	:global(.docx-editor.dark) .docx-change {
		background: #111827;
		border-color: #374151;
	}
	.docx-change-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		margin: 0;
		opacity: 0.85;
	}
	.docx-change-kind {
		font-weight: 600;
	}
	.docx-change-kind.insertion {
		color: #15803d;
	}
	.docx-change-kind.deletion {
		color: #b91c1c;
	}
	:global(.docx-editor.dark) .docx-change-kind.insertion {
		color: #4ade80;
	}
	:global(.docx-editor.dark) .docx-change-kind.deletion {
		color: #f87171;
	}
	.docx-change-text {
		margin: 0;
		word-break: break-word;
	}
	button {
		font: inherit;
		padding: 0.125rem 0.5rem;
		border: 1px solid #d1d5db;
		border-radius: 0.375rem;
		background: #ffffff;
		color: inherit;
		cursor: pointer;
	}
	:global(.docx-editor.dark) button {
		background: #111827;
		border-color: #4b5563;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
