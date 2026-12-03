<!-- MIT License — Svelte 5 port of Extend UI pptx-viewer. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import PptxViewer from '../../lib/components/pptx-viewer/PptxViewer.svelte';

	// Served from static/, like the other viewer fixtures.
	const EXAMPLES = [
		{ id: 'sample', label: 'Two-slide sample', src: '/fixtures/sample.pptx' },
		{ id: 'deck', label: 'Twelve-slide deck', src: '/fixtures/deck.pptx' }
	] as const;
	let example = $state<(typeof EXAMPLES)[number]>(EXAMPLES[0]);

	let isDark = $derived(docsTheme.isDark);
	let navigationDark = $derived(docsTheme.isDark);
</script>

<h1>PPTX Viewer</h1>
<p>
	Svelte 5 port of the Extend UI pptx-viewer. Slides render on the client through the
	pptx-browser engine wrapper, in a windowed list that only draws the slides in view.
</p>

<h2>Fixture deck</h2>
<p>
	Zoom with the toolbar buttons or the zoom menu, which also offers fit page, fit width and
	automatic. Step through slides with the arrows or type a slide number. The sidebar button
	shows slide thumbnails; click one, or use the arrow keys, Home and End in the list.
</p>
<div class="example-picker" role="group" aria-label="Example presentation">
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
<p>
	<label>
		<input type="checkbox" bind:checked={isDark} />
		Dark mode
	</label>
</p>

<PptxViewer
	src={example.src}
	fileName={example.src.split('/').pop()}
	{isDark}
	onIsDarkChange={(value) => (isDark = value)}
/>

<h2>Thumbnails open at a slide</h2>
<p>
	<code>defaultThumbnailSidebarOpen</code>, <code>initialSlide=&#123;5&#125;</code> and
	<code>defaultZoom="fit-page"</code>: the viewer opens on slide 5 with the whole slide in view.
</p>
<div data-testid="navigation-example">
	<PptxViewer
		src="/fixtures/deck.pptx"
		fileName="deck.pptx"
		defaultThumbnailSidebarOpen
		initialSlide={5}
		defaultZoom="fit-page"
		height={420}
		isDark={navigationDark}
		onIsDarkChange={(value) => (navigationDark = value)}
	/>
</div>

<section aria-labelledby="differences-from-upstream">
	<h2 id="differences-from-upstream">Differences from upstream</h2>
	<ul>
		<li>
			Exported as both <code>PptxViewer</code> and the upstream name
			<code>PptxViewerPreview</code>, with <code>PptxViewerProps</code> and
			<code>PptxViewerPreviewProps</code>; <code>className</code> and <code>class</code> are
			both accepted.
		</li>
		<li>
			Slides and thumbnails render with the pptx-browser engine instead of
			<code>@extend-ai/react-pptx</code> (React-only). Slides are canvases, so their text cannot
			be selected or searched.
		</li>
		<li>
			Zoom, the thumbnail sidebar and slide navigation work as upstream:
			<code>defaultZoom</code> takes 10–400% or a fit mode, with 100% as the slide's natural
			size; <code>defaultThumbnailSidebarOpen</code> opens the sidebar; <code>initialSlide</code>
			is 1-based. The zoom picker is a native select instead of a dropdown menu.
		</li>
		<li>
			Upload and Download are toolbar buttons instead of upstream's actions menu. Upload accepts
			<code>.pptx</code> only; legacy <code>.ppt</code> files cannot be read by the engine. The
			toolbar also shows the file name.
		</li>
		<li><code>toolbarActions</code> is a Svelte snippet instead of a React node.</li>
		<li>
			Dark mode is set by the parent through <code>isDark</code> (upstream follows the app
			theme). The viewer has no theme switch of its own, so <code>onIsDarkChange</code> is never
			called.
		</li>
		<li>
			Port additions: <code>height</code> (slide area in px) and <code>overscan</code> (slides
			kept rendered past each edge). The earlier port props <code>slideHeight</code> and
			<code>slideWidth</code> were removed: the zoom sets the slide size, as upstream.
		</li>
	</ul>
</section>

<p><a href="/">Back to overview</a></p>

<style>
	h2 {
		margin-top: 2rem;
	}

	.example-picker {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}

	.example-picker button {
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.example-picker button[aria-pressed='true'] {
		border-color: var(--primary);
		background: var(--primary);
		color: var(--primary-foreground);
	}
</style>
