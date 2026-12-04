<!--
	MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
	The document's comments for the editor's "Show comments" toggle, as cards in
	the margin beside the page, after upstream's DocxAnnotationCard
	(docx-annotation-card.tsx): author, date, a Comment / Reply / Resolved
	badge, the quoted anchor and the comment text. Each card sits level with its
	anchor; cards that would overlap are pushed down. "Show in document" selects
	the commented text, and Resolve / Reopen (upstream's setCommentResolved)
	shows when the editor can edit.
-->
<script lang="ts">
	import type { CommentEntry } from './commands.js';

	interface Props {
		comments: CommentEntry[];
		/** Top of each comment's anchor (by comment id), in pixels from the top of the page. */
		anchors: Record<string, number>;
		/** Selects the commented text in the document. */
		onSelect: (comment: CommentEntry) => void;
		/** Marks a comment resolved or open again; without it the cards are read-only. */
		onResolve?: (comment: CommentEntry, resolved: boolean) => void;
	}

	let { comments, anchors, onSelect, onResolve }: Props = $props();

	/** Space between stacked cards, in pixels. */
	const GAP = 8;
	const cards: HTMLElement[] = [];
	let list = $state<HTMLElement | null>(null);

	function excerpt(text: string): string {
		return text.length > 80 ? `${text.slice(0, 79)}…` : text;
	}

	/** Upstream's badge: Resolved, else Reply for a threaded reply, else Comment. */
	function badge(comment: CommentEntry): string {
		return comment.resolved ? 'Resolved' : comment.parentId !== undefined ? 'Reply' : 'Comment';
	}

	// Place cards after they render, since stacking needs their heights.
	$effect(() => {
		if (!list) return;
		let bottom = 0;
		comments.forEach((comment, index) => {
			const card = cards[index];
			if (!card) return;
			const top = Math.max(anchors[comment.id] ?? bottom, bottom);
			card.style.top = `${top}px`;
			bottom = top + card.offsetHeight + GAP;
		});
		list.style.minHeight = `${bottom}px`;
	});
</script>

<aside class="docx-comments" aria-label="Comments">
	<ul class="docx-comments-list" bind:this={list}>
		{#each comments as comment, index (comment.id)}
			<li
				class={['docx-comment', { resolved: comment.resolved }]}
				data-comment-id={comment.id}
				bind:this={cards[index]}
			>
				<div class="docx-comment-head">
					<p class="docx-comment-meta">
						<span class="docx-comment-author">{comment.author.trim() || 'Unknown author'}</span>
						{#if comment.date}
							<time datetime={comment.date}>{comment.date.slice(0, 10)}</time>
						{/if}
					</p>
					<span class="docx-comment-badge" data-badge>{badge(comment)}</span>
				</div>
				{#if comment.anchorText}
					<p class="docx-comment-anchor">“{excerpt(comment.anchorText)}”</p>
				{/if}
				<p class="docx-comment-text">{comment.text}</p>
				{#if comment.range || onResolve}
					<div class="docx-comment-actions">
						{#if comment.range}
							<button
								type="button"
								aria-label={`Show comment by ${comment.author.trim() || 'Unknown author'} in document`}
								onclick={() => onSelect(comment)}>Show in document</button
							>
						{/if}
						{#if onResolve}
							<button type="button" onclick={() => onResolve(comment, !comment.resolved)}
								>{comment.resolved ? 'Reopen' : 'Resolve'}</button
							>
						{/if}
					</div>
				{/if}
			</li>
		{/each}
	</ul>
</aside>

<style>
	.docx-comments {
		flex: 0 0 15rem;
		width: 15rem;
		font-size: 0.75rem;
	}
	.docx-comments-list {
		position: relative;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.docx-comment {
		position: absolute;
		left: 0;
		right: 0;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.375rem;
		padding: 0.5rem;
		border: 1px solid #e4e4e7;
		border-radius: 0.5rem;
		background: rgb(255 255 255 / 0.95);
		color: #18181b;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
	}
	:global(.docx-editor.dark) .docx-comment {
		border-color: #3f3f46;
		background: rgb(24 24 27 / 0.95);
		color: #f4f4f5;
	}
	.docx-comment.resolved {
		opacity: 0.75;
	}
	.docx-comment-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.5rem;
		width: 100%;
	}
	.docx-comment-meta {
		display: flex;
		flex-direction: column;
		min-width: 0;
		margin: 0;
		color: #71717a;
		font-size: 11px;
		font-weight: 500;
		line-height: 1.25;
	}
	:global(.docx-editor.dark) .docx-comment-meta {
		color: #a1a1aa;
	}
	.docx-comment-author {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.docx-comment-badge {
		flex: none;
		max-width: 92px;
		overflow: hidden;
		padding: 0 0.375rem;
		border-radius: 999px;
		background: rgb(59 130 246 / 0.1);
		color: #1d4ed8;
		font-size: 11px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.docx-comment.resolved .docx-comment-badge {
		background: #f4f4f5;
		color: #52525b;
	}
	:global(.docx-editor.dark) .docx-comment-badge {
		color: #93c5fd;
	}
	:global(.docx-editor.dark) .docx-comment.resolved .docx-comment-badge {
		background: #3f3f46;
		color: #d4d4d8;
	}
	.docx-comment-anchor {
		box-sizing: border-box;
		width: 100%;
		margin: 0;
		padding: 0.25rem 0.5rem;
		border-radius: 0.375rem;
		background: rgb(244 244 245 / 0.75);
		color: #71717a;
		font-size: 11px;
		font-style: italic;
		line-height: 1.35;
		word-break: break-word;
	}
	:global(.docx-editor.dark) .docx-comment-anchor {
		background: rgb(63 63 70 / 0.55);
		color: #a1a1aa;
	}
	.docx-comment-text {
		margin: 0;
		line-height: 1.35;
		white-space: pre-wrap;
		word-break: break-word;
	}
	.docx-comment-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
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
