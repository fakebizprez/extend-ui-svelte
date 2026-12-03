<!--
	MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
	The document's comments for the editor's "Show comments" toggle. Upstream
	draws comment cards beside their anchors through @extend-ai/react-docx
	(React-only); here they are listed in document order beside the page, and
	"Show in document" selects the commented text. Comments stay read-only and
	are written back unchanged on export.
-->
<script lang="ts">
	import type { CommentEntry } from './commands.js';

	interface Props {
		comments: CommentEntry[];
		/** Selects the commented text in the document. */
		onSelect: (comment: CommentEntry) => void;
	}

	let { comments, onSelect }: Props = $props();

	function excerpt(text: string): string {
		return text.length > 80 ? `${text.slice(0, 79)}…` : text;
	}
</script>

<aside class="docx-comments" aria-label="Comments">
	<div class="docx-comments-header">
		<p class="docx-comments-title">Comments</p>
		<span class="docx-comments-count">{comments.length}</span>
	</div>
	{#if comments.length === 0}
		<p class="docx-comments-empty">No comments</p>
	{:else}
		<ul class="docx-comments-list">
			{#each comments as comment (comment.id)}
				<li class="docx-comment" data-comment-id={comment.id}>
					<p class="docx-comment-meta">
						<span class="docx-comment-author">{comment.author || 'Unknown author'}</span>
						{#if comment.date}
							<time datetime={comment.date}>{comment.date.slice(0, 10)}</time>
						{/if}
					</p>
					{#if comment.anchorText}
						<p class="docx-comment-anchor">“{excerpt(comment.anchorText)}”</p>
					{/if}
					<p class="docx-comment-text">{comment.text}</p>
					{#if comment.range}
						<button
							type="button"
							aria-label={`Show comment by ${comment.author || 'Unknown author'} in document`}
							onclick={() => onSelect(comment)}>Show in document</button
						>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</aside>

<style>
	.docx-comments {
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
	:global(.docx-editor.dark) .docx-comments {
		background: #1f2937;
		border-color: #374151;
	}
	.docx-comments-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.docx-comments-title {
		margin: 0;
		font-weight: 600;
	}
	.docx-comments-count {
		min-width: 1.5rem;
		padding: 0 0.375rem;
		border-radius: 999px;
		background: #e5e7eb;
		text-align: center;
	}
	:global(.docx-editor.dark) .docx-comments-count {
		background: #374151;
	}
	.docx-comments-empty {
		margin: 0;
		opacity: 0.75;
	}
	.docx-comments-list {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.docx-comment {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.25rem;
		padding: 0.5rem;
		border: 1px solid #e5e7eb;
		border-left: 3px solid #f59e0b;
		border-radius: 0.375rem;
		background: #ffffff;
	}
	:global(.docx-editor.dark) .docx-comment {
		background: #111827;
		border-color: #374151;
		border-left-color: #f59e0b;
	}
	.docx-comment-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		margin: 0;
		opacity: 0.85;
	}
	.docx-comment-author {
		font-weight: 600;
	}
	.docx-comment-anchor {
		margin: 0;
		font-style: italic;
		opacity: 0.75;
		word-break: break-word;
	}
	.docx-comment-text {
		margin: 0;
		white-space: pre-wrap;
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
</style>
