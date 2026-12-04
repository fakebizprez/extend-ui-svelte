<!-- MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import DocxEditor from '#lib/components/docx-editor/DocxEditor.svelte';

	let isDark = $derived(docsTheme.isDark);

	const EXAMPLES = [
		{ id: 'rich', label: 'Report with tables, images and edits', src: '/fixtures/rich.docx' },
		{ id: 'review', label: 'Contract with comments and edits', src: '/fixtures/annotated.docx' },
		{ id: 'simple', label: 'Simple document', src: '/fixtures/sample.docx' }
	] as const;
	let example = $state<(typeof EXAMPLES)[number]>(EXAMPLES[0]);
	let trackChanges = $state(false);
	let readOnly = $state(false);
	let author = $state('Docs reader');
	let lastExport = $state('');

	function handleExport(bytes: Uint8Array): void {
		lastExport = `Exported ${bytes.byteLength.toLocaleString('en-US')} bytes at ${new Date().toLocaleTimeString('en-US')}.`;
	}
</script>

<h1>DOCX Editor</h1>
<p>
	Svelte 5 port of the Extend UI docx-editor. The .docx is parsed from its XML into a document
	model, edited by pure commands with undo and redo, and exported by patching the original
	package, so styles, numbering, headers, footers, footnotes and settings come back unchanged,
	and comments change only where you add or resolve one.
</p>

<div class="example-picker" role="group" aria-label="Example document">
	{#each EXAMPLES as option (option.id)}
		<button type="button" aria-pressed={example.id === option.id} onclick={() => (example = option)}>
			{option.label}
		</button>
	{/each}
</div>

<div class="demo-options" role="group" aria-label="Editor options">
	<label><input type="checkbox" bind:checked={trackChanges} /> Track changes (suggesting)</label>
	<label><input type="checkbox" bind:checked={readOnly} /> Read-only</label>
	<label>Author <input type="text" bind:value={author} size="14" /></label>
</div>

<DocxEditor
	src={example.src}
	fileName={example.src.split('/').pop()}
	{isDark}
	onIsDarkChange={(value) => (isDark = value)}
	bind:trackChanges
	{readOnly}
	{author}
	onExport={handleExport}
/>
<p class="demo-status" role="status">{lastExport}</p>

<section aria-labelledby="try-it">
	<h2 id="try-it">Try it</h2>
	<ul>
		<li>
			Type, press Enter or Backspace, and paste plain text. Undo and Redo, or press
			<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd>, <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>
			or <kbd>Ctrl</kbd>+<kbd>Y</kbd>.
		</li>
		<li>
			Select text and change the font family, size, text color or highlight, or make it bold
			(<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>B</kbd>), italic, underlined, struck through,
			superscript or subscript. With nothing selected, the choice applies to what you type next.
		</li>
		<li>Pick a paragraph style, alignment, line spacing, or a bulleted or numbered list.</li>
		<li>
			Insert table adds a 3×3 table. With the caret in any table, the Table bar adds and removes
			rows and columns; <kbd>Tab</kbd> and <kbd>Shift</kbd>+<kbd>Tab</kbd> move between cells.
		</li>
		<li>
			Insert image adds a PNG, JPEG, GIF or BMP at the caret. Click an image to select it, then
			drag its corner handle or type a width.
		</li>
		<li>
			Turn on Track changes and edit: insertions and deletions are recorded with the author and
			time. Accept or reject them one at a time or all at once in the Tracked changes panel; Show
			tracked changes hides the markup and the panel.
		</li>
		<li>
			Select text and click Add comment to comment on it as the author above. Show comments lists
			the cards in the margin; Resolve and Reopen change a comment's state.
		</li>
		<li>
			Download DOCX saves the document. Only <code>word/document.xml</code> and the parts an edit
			needs (images, relationships, content types, numbering, comments, and a heading style the
			file does not define yet) change; everything else is copied from the original file byte for
			byte.
		</li>
	</ul>
</section>

<section aria-labelledby="differences-from-upstream">
	<h2 id="differences-from-upstream">Differences from upstream</h2>
	<ul>
		<li>Upstream exports only <code>DocxEditorPreview</code>; every upstream export is available here.</li>
		<li>
			Exported as both <code>DocxEditor</code> and the upstream name
			<code>DocxEditorPreview</code>; <code>className</code> and <code>class</code> are both
			accepted.
		</li>
		<li>
			Editing runs on this port's own document model and a contenteditable surface instead of
			<code>@extend-ai/react-docx</code>, which is React-only. Every keystroke goes through
			<code>beforeinput</code> into an editing command, so the browser never rewrites the
			document on its own.
		</li>
		<li>
			The toolbar keeps upstream's labels for Undo, Redo, Paragraph style, Font family, Font size,
			Line spacing, Bold, Italic, Underline, Strikethrough, Superscript, Subscript, Text color,
			Highlight color, the alignments, Bulleted list, Numbered list, Insert image, Insert table,
			zoom, Show tracked changes, Show comments, Toggle pages, Link, Borders, Section columns,
			Import DOCX and Download DOCX. Text color is the browser's color input and Highlight color
			a list of Word's highlight colors.
		</li>
		<li>
			Link opens a URL field with Apply and Clear. Only web, <code>mailto:</code> and
			<code>tel:</code> addresses are accepted, and a bare host gets <code>https://</code>. New
			links are saved as real Word hyperlinks.
		</li>
		<li>
			Borders keeps upstream's menu. In a table, sides and inside lines apply to the whole table
			and diagonals to the cell with the caret. Horizontal Line inserts an empty paragraph with a
			bottom border.
		</li>
		<li>
			Show comments shows upstream's comment cards in a margin beside the page, each level with
			the text it comments on, with a Comment, Reply or Resolved badge. Each card also has a
			Show in document button that selects the commented text.
		</li>
		<li>
			Comments can be added and resolved, which is what upstream's editing engine offers (it has
			no reply or delete). Add comment and the Resolve and Reopen buttons on the cards are port
			additions, since upstream's shell shows comments read-only. New comments are saved to
			<code>word/comments.xml</code> and resolved state to <code>word/commentsExtended.xml</code>,
			as Word does. Undo removes a new comment; resolving is not an undo step. Footnotes, fields
			and content controls stay read-only. Section columns is a read-only indicator, as upstream;
			columns are drawn only when the document has one section.
		</li>
		<li>
			Toggle pages opens the page thumbnail rail. Each thumbnail is a scaled-down copy of the
			page's rendered content instead of upstream's canvas, made only for the thumbnails in view.
			Pages are page-height slices of the whole
			document, measured even where it has not been on screen, and page breaks, page-break-before
			paragraphs and new-page sections start a new page. A slice can cut through a line or table
			row that Word would move to the next page whole.
		</li>
		<li>
			The document is one page-wide surface with no page frames and no "Page N of M" indicator.
			Blocks away from the viewport skip layout and paint
			(<code>content-visibility: auto</code>) instead of upstream's windowed pages. Headers and
			footers are kept but not shown.
		</li>
		<li>
			Export patches the original package instead of regenerating it. Untouched paragraphs,
			tables and unknown elements are written back verbatim, and edited paragraphs keep the
			properties the editor does not model. Uploads accept <code>.docx</code> only, like
			upstream.
		</li>
		<li>
			Port additions: <code>trackChanges</code> (bindable) and <code>author</code> for
			suggesting mode and new comments, the Tracked changes panel with Accept and Reject, the Table bar (insert
			and delete rows and columns, delete table), image resizing, <code>showToolbar</code>,
			<code>readOnly</code>, and <code>onExport</code> (called with the exported bytes).
		</li>
	</ul>
</section>

<p><a href="/">Back to overview</a></p>

<style>
	.example-picker,
	.demo-options {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
		margin-block: 1rem;
	}

	.example-picker {
		gap: 0.5rem;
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

	.demo-options label {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
	}

	.demo-options input[type='text'] {
		padding: 0.125rem 0.375rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		max-width: 10rem;
	}

	.demo-status {
		min-height: 1.5em;
		font-size: 0.875rem;
		opacity: 0.8;
	}
</style>
