<!-- MIT License — Svelte 5 port of Extend UI docx-viewer. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import DocxViewer from '#lib/components/docx-viewer/DocxViewer.svelte';

	let isDark = $derived(docsTheme.isDark);

	const EXAMPLES = [
		{ id: 'simple', label: 'Simple document', src: '/fixtures/sample.docx' },
		{ id: 'review', label: 'Contract with comments and edits', src: '/fixtures/annotated.docx' }
	] as const;
	let example = $state<(typeof EXAMPLES)[number]>(EXAMPLES[0]);
</script>

<h1>DOCX Viewer</h1>
<p>
	Svelte 5 port of the Extend UI docx-viewer. Rendering runs on the client through the docx
	engine wrapper (docx-preview); the thumbnail sidebar is virtualized.
</p>

<div class="example-picker" role="group" aria-label="Example document">
	{#each EXAMPLES as option (option.id)}
		<button
			type="button"
			aria-pressed={example.id === option.id}
			onclick={() => (example = option)}
		>
			{option.label}
		</button>
	{/each}
</div>

<DocxViewer
	src={example.src}
	fileName={example.src.split('/').pop()}
	isDark={isDark}
	onIsDarkChange={(value) => (isDark = value)}
/>

<section aria-labelledby="differences-from-upstream">
	<h2 id="differences-from-upstream">Differences from upstream</h2>
	<ul>
		<li>Upstream exports only <code>DocxViewerPreview</code>; every upstream export is available here.</li>
		<li>
			Exported as both <code>DocxViewer</code> and the upstream name
			<code>DocxViewerPreview</code>; <code>className</code> and <code>class</code> are both
			accepted.
		</li>
		<li>
			Pages render with docx-preview instead of <code>@extend-ai/react-docx</code>, which is
			React-only.
		</li>
		<li>
			Comments and tracked changes (<em>Edits</em>) are toolbar switches instead of items in
			the DOCX actions menu; both start on. Their cards (author, date, a Comment, Reply,
			Resolved, Inserted or Removed badge, the commented text and the snippet) are listed in
			document order in a rail beside the pages, instead of sitting in the page margin next to
			each anchor. Clicking a card scrolls to its text; clicking commented or changed text
			selects its card.
		</li>
		<li>
			docx-preview does not read moved text, so a move shows as a removal and an insertion.
			With Edits off, insertions read as plain text and deletions are hidden.
		</li>
		<li>
			The Outline panel lists the document's headings by outline level and jumps to them. It
			is a port addition for upstream's "document outline and section anchors"; links to
			bookmarks inside the document scroll within the viewer.
		</li>
		<li>
			The thumbnail sidebar lists page numbers with text excerpts instead of canvas page
			images, and stays inline instead of collapsing into an overlay on narrow widths.
		</li>
		<li>
			<code>defaultZoom</code> takes the same values (default 50). The fit modes are resolved
			from the first page; <code>"automatic"</code> fits the width but never enlarges past 100%.
		</li>
		<li>
			docx-preview builds the DOM for every page. Pages away from the viewport skip layout and
			paint through <code>content-visibility: auto</code>, instead of upstream's windowed page
			rendering.
		</li>
		<li>
			The page number is editable like upstream; the Previous and Next page buttons are a port
			addition.
		</li>
		<li>
			Hyperlinks keep only <code>http</code>, <code>https</code>, <code>mailto</code>,
			<code>tel</code>, and <code>#</code> targets; any other target is removed, so the link
			shows as plain text. Picture sources keep only embedded <code>data:image</code> and
			<code>blob:</code> URLs. Scripts, frames, embedded objects, and event-handler attributes
			in the rendered document are stripped.
		</li>
		<li><code>toolbarActions</code> is a Svelte snippet instead of a React node.</li>
		<li>
			Legacy <code>.doc</code> files are accepted by the upload input, but docx-preview cannot
			render them; convert them to DOCX.
		</li>
	</ul>
</section>

<p><a href="/">Back to overview</a></p>

<style>
	.example-picker {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-block: 1rem;
	}

	.example-picker button {
		padding: 0.25rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.example-picker button[aria-pressed='true'] {
		background: var(--primary);
		color: var(--primary-foreground);
	}
</style>
