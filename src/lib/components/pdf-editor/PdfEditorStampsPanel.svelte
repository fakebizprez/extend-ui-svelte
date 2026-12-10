<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's Stamps panel: pick a library, click a stamp to place it with the
	next click on the page, import stamps from a PDF, export a library as a
	PDF, and save the selected annotation as a custom stamp. The port also
	makes custom stamps from an image or from text.
-->
<script lang="ts">
	import type { PdfEditorStampDefinition, PdfEditorStampLibrary } from './stamps.js';

	interface Props {
		libraries: readonly PdfEditorStampLibrary[];
		/** Manifests are still loading. */
		loading?: boolean;
		/** Thumbnail data URLs by `${libraryId}/${stampId}`. */
		thumbnails: Readonly<Record<string, string>>;
		/** The stamp waiting to be placed, if any. */
		active: { libraryId: string; stampId: string } | null;
		busy?: boolean;
		disabled?: boolean;
		canCreateFromSelection?: boolean;
		onPlace?: (libraryId: string, stamp: PdfEditorStampDefinition) => void;
		onRemove?: (libraryId: string, stampId: string) => void;
		/** Resolve to the id of the library to show next, if any. */
		onImport?: (file: File) => Promise<string | null>;
		onExport?: (libraryIds: string[]) => void;
		onCreateFromSelection?: () => Promise<string | null>;
		onCreateFromImage?: (file: File) => Promise<string | null>;
		onCreateFromText?: (text: string) => Promise<string | null>;
	}

	let {
		libraries,
		loading = false,
		thumbnails,
		active,
		busy = false,
		disabled = false,
		canCreateFromSelection = false,
		onPlace,
		onRemove,
		onImport,
		onExport,
		onCreateFromSelection,
		onCreateFromImage,
		onCreateFromText
	}: Props = $props();

	let chosen = $state('all');
	let text = $state('');
	let importInput: HTMLInputElement | null = $state(null);
	let imageInput: HTMLInputElement | null = $state(null);

	// A library that went away falls back to All libraries, like upstream.
	const libraryId = $derived(chosen === 'all' || libraries.some((library) => library.id === chosen) ? chosen : 'all');
	const shown = $derived(
		libraries
			.filter((library) => libraryId === 'all' || library.id === libraryId)
			.flatMap((library) => library.stamps.map((stamp) => ({ library, stamp })))
	);
	const activeStamp = $derived(
		active &&
			libraries.find((library) => library.id === active.libraryId)?.stamps.find((stamp) => stamp.id === active.stampId)
	);

	async function show(next: Promise<string | null> | undefined): Promise<void> {
		const id = await next;
		if (id) chosen = id;
	}

	function pick(input: HTMLInputElement, run: ((file: File) => Promise<string | null>) | undefined): void {
		const file = input.files?.[0];
		input.value = '';
		if (file) void show(run?.(file));
	}
</script>

<section class="pdf-editor-panel" aria-label="Stamps">
	<h3 class="pdf-editor-panel-title">Stamps</h3>
	<div class="pdf-editor-stamps-row">
		<select class="pdf-editor-stamps-select" aria-label="Library" bind:value={chosen}>
			<option value="all">All libraries</option>
			{#each libraries as library (library.id)}
				<option value={library.id}>{library.name}</option>
			{/each}
		</select>
		<button
			type="button"
			class="pdf-editor-panel-button"
			aria-label="Import stamps from a PDF"
			title="Import stamps from a PDF"
			disabled={busy}
			onclick={() => importInput?.click()}
		>
			&#8679;
		</button>
		<button
			type="button"
			class="pdf-editor-panel-button"
			aria-label="Export library"
			title="Export library"
			disabled={busy || !libraries.some((library) => library.stamps.length && (libraryId === 'all' || library.id === libraryId))}
			onclick={() =>
				onExport?.(
					libraries
						.filter((library) => library.stamps.length && (libraryId === 'all' || library.id === libraryId))
						.map((library) => library.id)
				)}
		>
			&#8681;
		</button>
	</div>
	<button
		type="button"
		class="pdf-editor-panel-button"
		disabled={!canCreateFromSelection || busy || disabled}
		onclick={() => void show(onCreateFromSelection?.())}
	>
		Save selection as stamp
	</button>
	<button
		type="button"
		class="pdf-editor-panel-button"
		disabled={busy || disabled}
		onclick={() => imageInput?.click()}
	>
		Stamp from image
	</button>
	<form
		class="pdf-editor-stamps-row"
		onsubmit={(event) => {
			event.preventDefault();
			const value = text.trim();
			if (!value) return;
			text = '';
			void show(onCreateFromText?.(value));
		}}
	>
		<input class="pdf-editor-stamps-text" aria-label="Stamp text" placeholder="e.g. Approved" bind:value={text} />
		<button type="submit" class="pdf-editor-panel-button" disabled={busy || disabled || !text.trim()}>Add text stamp</button>
	</form>
	<input
		bind:this={importInput}
		type="file"
		accept="application/pdf,.pdf"
		class="pdf-editor-stamps-file"
		tabindex="-1"
		aria-label="Stamps PDF file"
		onchange={(event) => pick(event.currentTarget, onImport)}
	/>
	<input
		bind:this={imageInput}
		type="file"
		accept="image/png,image/jpeg"
		class="pdf-editor-stamps-file"
		tabindex="-1"
		aria-label="Stamp image file"
		onchange={(event) => pick(event.currentTarget, onCreateFromImage)}
	/>
	{#if shown.length === 0}
		<div class="pdf-editor-panel-empty-state">
			<p class="pdf-editor-panel-subtitle">{loading ? 'Loading stamps…' : 'No stamps'}</p>
			<p class="pdf-editor-panel-empty">
				Pick a library, import stamps from a PDF, or save a selected annotation as a stamp.
			</p>
		</div>
	{:else}
		<ul class="pdf-editor-stamps-grid">
			{#each shown as { library, stamp } (`${library.id}/${stamp.id}`)}
				{@const thumbnail = thumbnails[`${library.id}/${stamp.id}`]}
				<li class="pdf-editor-stamp">
					<button
						type="button"
						class="pdf-editor-stamp-choice"
						aria-label={stamp.label ?? stamp.subject ?? 'Rubber stamp'}
						title={stamp.label ?? stamp.subject}
						aria-pressed={active?.libraryId === library.id && active.stampId === stamp.id}
						{disabled}
						onclick={() => onPlace?.(library.id, stamp)}
					>
						{#if thumbnail}
							<img src={thumbnail} alt="" />
						{:else}
							<span class="pdf-editor-panel-empty">{stamp.subject}</span>
						{/if}
					</button>
					{#if !library.readonly}
						<button
							type="button"
							class="pdf-editor-stamp-remove"
							aria-label="Remove stamp"
							title="Remove stamp"
							onclick={() => onRemove?.(library.id, stamp.id)}
						>
							&#10005;
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if activeStamp}
		<p class="pdf-editor-panel-empty">Click a page to place <strong>{activeStamp.subject}</strong>.</p>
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
		background: var(--pdf-editor-bg, #ffffff);
		color: inherit;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.pdf-editor-panel-button:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.pdf-editor-stamps-row {
		display: flex;
		gap: 0.375rem;
	}

	.pdf-editor-stamps-select,
	.pdf-editor-stamps-text {
		flex: 1;
		min-width: 0;
		padding: 0.25rem 0.375rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: var(--pdf-editor-bg, #ffffff);
		color: inherit;
		font: inherit;
		font-size: 12px;
	}

	.pdf-editor-stamps-file {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
	}

	.pdf-editor-stamps-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.625rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.pdf-editor-stamp {
		position: relative;
	}

	.pdf-editor-stamp-choice {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		aspect-ratio: 1;
		padding: 0.5rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.5rem;
		background: var(--pdf-editor-bg, #ffffff);
		cursor: pointer;
	}

	.pdf-editor-stamp-choice[aria-pressed='true'] {
		border-color: var(--pdf-editor-accent, #2563eb);
		background: rgb(37 99 235 / 0.06);
	}

	.pdf-editor-stamp-choice img {
		max-width: 85%;
		max-height: 85%;
		object-fit: contain;
	}

	.pdf-editor-stamp-remove {
		position: absolute;
		top: 0.25rem;
		right: 0.25rem;
		width: 1.25rem;
		height: 1.25rem;
		padding: 0;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 999px;
		background: var(--pdf-editor-bg, #ffffff);
		color: var(--pdf-editor-muted, #525252);
		font-size: 10px;
		cursor: pointer;
	}
</style>
