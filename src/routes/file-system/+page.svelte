<!-- MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import FileSystem from '../../lib/components/file-system/FileSystem.svelte';
	import type {
		FileSystemFileItem,
		FileSystemItem,
		FileSystemLoadChildrenArgs,
		FileSystemLoadChildrenResult,
		FileSystemView
	} from '../../lib/components/file-system/index.js';

	const DEMO = '/fixtures/file-system';
	const DAY = 24 * 60 * 60 * 1000;
	const PAGE_COUNT = 5;
	const pageUrl = (page: number) => `${DEMO}/page-${page}.svg`;
	const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();

	/** 2,000 scans in one folder show the windowed views. */
	const scans: FileSystemItem[] = Array.from({ length: 2000 }, (_, at) => ({
		kind: 'file',
		path: `Scans/scan-${String(at + 1).padStart(4, '0')}.pdf`,
		contentType: 'application/pdf',
		size: 1547,
		createdAt: daysAgo(400 + (at % 300)),
		updatedAt: daysAgo(30 + (at % 300))
	}));

	const items: FileSystemItem[] = [
		{
			kind: 'file',
			path: 'Contracts/master-services.pdf',
			url: '/fixtures/sample.pdf',
			contentType: 'application/pdf',
			size: 1547,
			createdAt: daysAgo(120),
			updatedAt: daysAgo(2),
			previewImageUrls: [pageUrl(1), pageUrl(2)],
			previewPageCount: PAGE_COUNT
		},
		{
			kind: 'file',
			path: 'Contracts/bank-statement.pdf',
			url: '/fixtures/bank-statement-x4uhhi7t.pdf',
			contentType: 'application/pdf',
			size: 80096,
			createdAt: daysAgo(60),
			updatedAt: daysAgo(45)
		},
		{
			kind: 'file',
			path: 'Contracts/offer-letter.docx',
			url: '/fixtures/sample.docx',
			size: 2636,
			createdAt: daysAgo(200),
			updatedAt: daysAgo(10)
		},
		{
			kind: 'file',
			path: 'Finance/budget.xlsx',
			url: '/fixtures/sample.xlsx',
			size: 21813,
			createdAt: daysAgo(300),
			updatedAt: daysAgo(5)
		},
		{
			kind: 'file',
			path: 'Finance/invoices.csv',
			url: `${DEMO}/invoices.csv`,
			contentType: 'text/csv',
			size: 303,
			createdAt: daysAgo(90),
			updatedAt: daysAgo(1)
		},
		{
			kind: 'file',
			path: 'Presentations/kickoff.pptx',
			url: '/fixtures/sample.pptx',
			size: 7529,
			createdAt: daysAgo(500),
			updatedAt: daysAgo(400),
			previewAspectRatio: 16 / 9
		},
		{
			kind: 'file',
			path: 'Images/diagram.svg',
			url: `${DEMO}/logo.svg`,
			contentType: 'image/svg+xml',
			size: 387,
			createdAt: daysAgo(30),
			updatedAt: daysAgo(30),
			previewImageUrl: `${DEMO}/logo.svg`,
			previewAspectRatio: 640 / 420
		},
		{ kind: 'folder', path: 'Archive/', hasChildren: true, createdAt: daysAgo(900) },
		...scans,
		{
			kind: 'file',
			path: 'notes.txt',
			url: `${DEMO}/notes.txt`,
			contentType: 'text/plain',
			size: 292,
			createdAt: daysAgo(14),
			updatedAt: daysAgo(3)
		}
	];

	const listItems: FileSystemItem[] = [
		{ kind: 'folder', path: 'invoices/' },
		{ kind: 'folder', path: 'invoices/2026/' },
		{ kind: 'file', path: 'invoices/2026/jan.pdf', contentType: 'application/pdf', size: 52000 },
		{ kind: 'file', path: 'invoices/2026/feb.pdf', contentType: 'application/pdf', size: 48000 },
		{ kind: 'file', path: 'readme.txt', contentType: 'text/plain', size: 300 }
	];

	let isDark = $derived(docsTheme.isDark);
	let selection = $state('none');
	let lastRename = $state('none');
	let lastOpen = $state('none');
	let customView = $state<FileSystemView>('icons');

	function describe(item: FileSystemItem | null): string {
		return item ? `${item.kind}: ${item.path}` : 'none';
	}

	/** Scans and archived reports have no url; a presigning backend would answer here. */
	function getFileUrl(_file: FileSystemFileItem): Promise<string> {
		return Promise.resolve('/fixtures/sample.pdf');
	}

	/** Pages past the eager previewImageUrls load on demand, like a thumbnail API. */
	async function loadPreviewImageUrl(_file: FileSystemFileItem, pageIndex: number) {
		await new Promise((resolve) => setTimeout(resolve, 250));
		return pageIndex < PAGE_COUNT ? pageUrl(pageIndex + 1) : null;
	}

	/** "Archive/" loads lazily, three pages of 20 reports each. */
	async function loadChildren({
		path,
		cursor
	}: FileSystemLoadChildrenArgs): Promise<FileSystemLoadChildrenResult> {
		await new Promise((resolve) => setTimeout(resolve, 600));
		const page = cursor ? Number(cursor) : 0;
		return {
			items: Array.from({ length: 20 }, (_, at) => ({
				kind: 'file' as const,
				path: `${path}report-${String(page * 20 + at + 1).padStart(2, '0')}.pdf`,
				contentType: 'application/pdf',
				size: 1547,
				createdAt: daysAgo(800 + at),
				updatedAt: daysAgo(700 + at)
			})),
			nextCursor: page < 2 ? String(page + 1) : null
		};
	}
</script>

{#snippet coloredPreview(file: FileSystemFileItem)}
	<span class="demo-preview" data-testid="custom-preview">
		{file.name?.split('.').pop()?.toUpperCase() ?? 'FILE'}
	</span>
{/snippet}

<h1>File System</h1>
<p>
	A Finder-style browser for a flat file manifest, such as an S3 or R2 listing. It has icons,
	list, columns, and gallery views, back and forward navigation, search, sort, filters by file
	type and date, lazy folders, page thumbnails with a pager, and a built-in viewer for PDF, DOCX,
	XLSX, PPTX, CSV, images, and text. Dark mode is controlled by the parent through
	<code>isDark</code>; the checkbox below is the page's own control.
</p>
<p>
	<label>
		<input type="checkbox" bind:checked={isDark} />
		Dark mode
	</label>
</p>

<h2 id="built-in-viewer">Views, search, filters, and the built-in viewer</h2>
<p>
	Switch views in the toolbar. Double-click a file, or press Enter, to open it in the viewer.
	Search with ⌘F or Ctrl+F. <code>Scans/</code> holds 2,000 files to show the windowed views,
	<code>Archive/</code> loads page by page through <code>loadChildren</code>, and
	<code>master-services.pdf</code> has a page pager on its large thumbnail (columns and gallery
	views). Press F2 to rename.
</p>

<FileSystem
	{items}
	title="Sample files"
	{isDark}
	onIsDarkChange={(next) => (isDark = next)}
	{getFileUrl}
	{loadChildren}
	{loadPreviewImageUrl}
	onSelectionChange={(item) => (selection = describe(item))}
	onRename={(item, name) => (lastRename = `${item.path} -> ${name}`)}
	class="demo-file-system"
/>

<p data-testid="file-system-selection">Selected: {selection}</p>
<p data-testid="file-system-rename">Last rename: {lastRename}</p>

<h2 id="custom-opening">Your own opening and previews</h2>
<p>
	With <code>onFileOpen</code>, opening a file calls your handler with its <code>url</code> or the
	<code>getFileUrl</code> result instead of the built-in viewer. <code>renderFilePreview</code>
	draws thumbnails for files without preview images. Here the view is controlled with
	<code>view</code> and <code>onViewChange</code>, and the component is narrow, so its toolbar
	collapses the view tabs and search into menus.
</p>
<p>
	<label>
		View
		<select bind:value={customView} data-testid="file-system-view-select">
			<option value="icons">Icons</option>
			<option value="list">List</option>
			<option value="columns">Columns</option>
			<option value="gallery">Gallery</option>
		</select>
	</label>
</p>

<div class="demo-narrow">
	<FileSystem
		items={listItems}
		title="Invoices"
		{isDark}
		view={customView}
		onViewChange={(next) => (customView = next)}
		onFileOpen={(file, url) => (lastOpen = `${file.path} -> ${url ?? 'no url'}`)}
		getFileUrl={(file) => `/files/${file.path}`}
		renderFilePreview={coloredPreview}
		class="demo-file-system-narrow"
	/>
</div>

<p data-testid="file-system-open">Last opened: {lastOpen}</p>

<section aria-labelledby="differences-from-upstream">
	<h2 id="differences-from-upstream">Differences from upstream</h2>
	<ul>
		<li>
			Same export name, <code>FileSystem</code>, and the same props. <code>class</code> is
			accepted alongside the upstream <code>className</code>.
		</li>
		<li>
			<code>renderFilePreview</code> is a Svelte snippet that receives the file, instead of a
			function that returns React nodes.
		</li>
		<li>
			The list view is the port's own windowed tree instead of <code>@pierre/trees</code>. It
			lists folders first within each level, and clicking a folder row selects and toggles it.
		</li>
		<li>
			The built-in viewer uses the port's <code>PdfViewer</code>, <code>DocxViewer</code>,
			<code>XlsxViewer</code>, and <code>PptxViewer</code>, loaded with dynamic
			<code>import()</code>. Port additions: CSV and TSV files open in
			<code>CsvTsvViewer</code>, and text and code files open as plain text (upstream opens
			them in a new tab). So <code>FileSystemViewerKind</code> adds <code>"csv"</code> and
			<code>"text"</code>.
		</li>
		<li>
			The port's <code>XlsxViewer</code> has no <code>toolbarActions</code> slot, so the XLSX,
			CSV, and text dialogs show a title bar with the file name and the close button. The XLSX
			viewer's own toolbar (row count and theme switch) is hidden there.
		</li>
		<li>
			Like upstream, the four most recently shown previews stay mounted, shared by the gallery
			stage and the viewer dialog, so returning to one skips the reload. Idle previews wait in
			a hidden holder rather than detached, and all four do (upstream keeps three attached).
		</li>
		<li>
			<code>getFileUrl</code> results are not cached for the component's lifetime, because
			presigned URLs expire. A preview that is still mounted in the pool keeps its URL, so
			returning to it does not reload. A fresh open calls <code>getFileUrl</code> again: the
			file has no mounted preview, or <code>onFileOpen</code> handles the open. A preview
			dropped from the pool also drops its URL. Upstream asks once per file and reuses the
			result.
		</li>
		<li>
			The columns view renders the trailing column at once; upstream defers it.
		</li>
		<li>
			Dark mode is set by the parent through <code>isDark</code>. The viewers follow it and
			report their own theme toggles through <code>onIsDarkChange</code>; the file system has
			no theme switch.
		</li>
		<li>
			File-type icons are the port's own small set instead of the <code>@pierre/trees</code>
			sprite sheet. The folder glyph matches upstream.
		</li>
		<li>
			The toolbar collapses at the same widths as upstream (560px and 360px), measured on the
			component instead of with container queries.
		</li>
		<li>
			Port additions: <code>bind:selectedPath</code>, <code>onRename</code>, and
			<code>renamable</code> (inline rename with F2 in every view), and Home and End in the
			icon grid.
		</li>
		<li>
			Port-only exports, the tree-building helpers and normalized entry types (upstream keeps
			them private): <code>ancestorFolderPaths</code>, <code>buildFileSystemIndex</code>,
			<code>flattenVisibleEntries</code>, <code>normalizeFolderPath</code>,
			<code>pathName</code>, <code>pathParent</code>, <code>FileSystemIndex</code>,
			<code>VisibleRow</code>, <code>FileEntry</code>, <code>FolderEntry</code>,
			<code>FileSystemEntry</code>, and the <code>FileSystemGetFileUrl</code> type.
		</li>
	</ul>
</section>

<p><a href="/">Back to overview</a></p>

<style>
	:global(.demo-file-system.file-system) {
		height: 560px;
	}

	.demo-narrow {
		max-width: 22rem;
	}

	:global(.demo-file-system-narrow.file-system) {
		height: 420px;
	}

	.demo-preview {
		display: grid;
		place-items: center;
		width: 100%;
		height: 100%;
		border-radius: 0.25rem;
		background: linear-gradient(135deg, #6366f1, #22c55e);
		color: #ffffff;
		font-size: 0.625rem;
		font-weight: 700;
		letter-spacing: 0.05em;
	}
</style>
