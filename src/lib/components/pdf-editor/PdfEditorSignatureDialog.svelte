<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's Create signature dialog: Draw (signature_pad, loaded on the
	client), Type (upstream's four script fonts, from
	signatureFontsStylesheetUrl), or Upload an image, for the signature and
	optional initials, in black, blue, red or a custom color.
-->
<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type SignaturePadType from 'signature_pad';
	import PdfEditorDialog from './PdfEditorDialog.svelte';
	import {
		SIGNATURE_COLORS,
		SIGNATURE_FONTS,
		cropCanvas,
		readSignatureFile,
		renderTypedSignature,
		type PdfEditorSignatureKind
	} from './signatures.js';
	import type { PdfEditorSignatureImage } from './types.js';

	interface Props {
		/** Stylesheet for the typed-signature fonts; null loads none. */
		fontsStylesheetUrl: string | null;
		/** `drawn` says which one the user made: initials alone are saved as the entry's signature too. */
		onSave: (
			signature: PdfEditorSignatureImage,
			initials: PdfEditorSignatureImage | undefined,
			drawn: PdfEditorSignatureKind
		) => void;
		onClose: () => void;
	}

	let { fontsStylesheetUrl, onSave, onClose }: Props = $props();

	type Tab = 'draw' | 'type' | 'upload';
	const TABS: { id: Tab; label: string }[] = [
		{ id: 'draw', label: 'Draw' },
		{ id: 'type', label: 'Type' },
		{ id: 'upload', label: 'Upload' }
	];
	const TARGETS: PdfEditorSignatureKind[] = ['signature', 'initials'];

	let tab: Tab = $state('draw');
	let target: PdfEditorSignatureKind = $state('signature');
	let color = $state(SIGNATURE_COLORS[0]!.value);
	let fontFamily = $state(SIGNATURE_FONTS[0]!.family);
	let results: Record<PdfEditorSignatureKind, PdfEditorSignatureImage | null> = $state.raw({
		signature: null,
		initials: null
	});
	let typed: Record<PdfEditorSignatureKind, string> = $state({ signature: '', initials: '' });
	let uploadError = $state('');
	let padError = $state('');
	let dragging = $state(false);

	const canSave = $derived(Boolean(results.signature || results.initials));

	// Like upstream, the fonts stylesheet loads once, when the dialog first opens.
	$effect(() => {
		const url = fontsStylesheetUrl;
		if (!url) return;
		const existing = [...document.head.querySelectorAll<HTMLLinkElement>('link[data-pdf-editor-signature-fonts]')];
		if (existing.some((link) => link.dataset.pdfEditorSignatureFonts === url)) return;
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href = url;
		link.dataset.pdfEditorSignatureFonts = url;
		document.head.append(link);
	});

	function setResult(kind: PdfEditorSignatureKind, image: PdfEditorSignatureImage | null): void {
		results = { ...results, [kind]: image };
	}

	// Draw: one signature_pad per target.
	const pads: Record<PdfEditorSignatureKind, SignaturePadType | null> = { signature: null, initials: null };
	// A pad is ready once signature_pad is loaded and its canvas is sized to its box.
	// Until then it takes no pointer input, so no stroke is drawn and lost.
	let padReady: Record<PdfEditorSignatureKind, boolean> = $state({ signature: false, initials: false });

	// Both pads share one load of signature_pad; a failed load is retried on the next mount.
	let padModule: Promise<typeof import('signature_pad')> | null = null;
	function loadSignaturePad(): Promise<typeof import('signature_pad')> {
		padModule ??= import('signature_pad').catch((error: unknown) => {
			padModule = null;
			throw error;
		});
		return padModule;
	}

	function drawPad(kind: PdfEditorSignatureKind): Attachment<HTMLCanvasElement> {
		return (canvas) => {
			let cancelled = false;
			let instance: SignaturePadType | null = null;
			let observer: ResizeObserver | null = null;
			let ratio = 1;
			let sized = false;

			// Match the backing store to the displayed box, keeping the strokes. A hidden
			// pad (the other target's) has no box: it is sized when it is shown.
			const fit = (pad: SignaturePadType) => {
				const width = canvas.offsetWidth;
				const height = canvas.offsetHeight;
				if (width === 0 || height === 0) return;
				const nextRatio = Math.max(window.devicePixelRatio || 1, 1);
				const nextWidth = Math.round(width * nextRatio);
				const nextHeight = Math.round(height * nextRatio);
				if (sized && canvas.width === nextWidth && canvas.height === nextHeight && ratio === nextRatio) return;
				const strokes = pad.toData();
				ratio = nextRatio;
				// Resizing wipes the canvas and resets its transform.
				canvas.width = nextWidth;
				canvas.height = nextHeight;
				const context = canvas.getContext('2d');
				context?.setTransform(1, 0, 0, 1, 0, 0);
				context?.scale(ratio, ratio);
				pad.fromData(strokes);
				sized = true;
				padReady[kind] = true;
			};

			loadSignaturePad()
				.then(({ default: SignaturePad }) => {
					if (cancelled || !canvas.getContext('2d')) return;
					const pad = new SignaturePad(canvas, { penColor: color, minWidth: 1.5, maxWidth: 3 });
					pad.addEventListener('endStroke', () => setResult(kind, cropCanvas(canvas, ratio)));
					instance = pad;
					pads[kind] = pad;
					fit(pad);
					if (typeof ResizeObserver !== 'undefined') {
						observer = new ResizeObserver(() => fit(pad));
						observer.observe(canvas);
					}
				})
				.catch((error: unknown) => {
					if (cancelled) return;
					console.error('[PdfEditor] could not load signature_pad', error);
					padError = 'The drawing pad could not be loaded. Type or upload a signature instead.';
				});
			return () => {
				cancelled = true;
				observer?.disconnect();
				instance?.off();
				pads[kind] = null;
				padReady[kind] = false;
			};
		};
	}

	// New strokes use the chosen color.
	$effect(() => {
		const value = color;
		for (const pad of Object.values(pads)) if (pad) pad.penColor = value;
	});

	// Type: render the text with the chosen font and color.
	const renderTokens: Record<PdfEditorSignatureKind, number> = { signature: 0, initials: 0 };

	async function renderTyped(kind: PdfEditorSignatureKind): Promise<void> {
		const text = typed[kind];
		const style = { fontFamily, color, fontSize: 40 };
		renderTokens[kind] += 1;
		const token = renderTokens[kind];
		try {
			// Wait for the web font, so the image does not use a fallback font.
			await document.fonts?.load(`40px ${style.fontFamily}`, text || 'a');
		} catch {
			// Render with whatever font is available.
		}
		if (token !== renderTokens[kind]) return;
		setResult(kind, renderTypedSignature(text, style));
	}

	function restyleTyped(): void {
		if (tab !== 'type') return;
		for (const kind of TARGETS) if (typed[kind]) void renderTyped(kind);
	}

	// Upload: an image file, read as a data URL.
	async function useFile(kind: PdfEditorSignatureKind, file: File | undefined): Promise<void> {
		if (!file) return;
		if (!file.type.startsWith('image/')) {
			uploadError = 'Choose an image file.';
			return;
		}
		uploadError = '';
		try {
			setResult(kind, await readSignatureFile(file));
		} catch {
			uploadError = 'The image could not be read.';
		}
	}

	let fileInputs: Record<PdfEditorSignatureKind, HTMLInputElement | null> = $state({ signature: null, initials: null });

	function clearTarget(kind: PdfEditorSignatureKind): void {
		pads[kind]?.clear();
		typed[kind] = '';
		renderTokens[kind] += 1;
		uploadError = '';
		setResult(kind, null);
	}

	function changeTab(next: Tab): void {
		if (next === tab) return;
		// Like upstream, switching tabs starts over.
		for (const kind of TARGETS) clearTarget(kind);
		tab = next;
	}

	function save(): void {
		const signature = results.signature ?? results.initials;
		if (!signature) return;
		// Like upstream, initials alone become the entry's signature.
		onSave(signature, results.signature ? (results.initials ?? undefined) : undefined, results.signature ? 'signature' : 'initials');
	}
</script>

<PdfEditorDialog
	title="Create signature"
	description="Saved signatures can be placed anywhere in the document."
	width="40rem"
	{onClose}
>
	<div class="pdf-editor-sign-tabs" role="group" aria-label="Signature method">
		{#each TABS as item (item.id)}
			<button
				type="button"
				class="pdf-editor-sign-tab"
				aria-pressed={tab === item.id}
				onclick={() => changeTab(item.id)}
			>
				{item.label}
			</button>
		{/each}
	</div>

	<div class="pdf-editor-sign-row">
		<div class="pdf-editor-sign-tabs" role="group" aria-label="Signature or initials">
			{#each TARGETS as kind (kind)}
				<button
					type="button"
					class="pdf-editor-sign-tab pdf-editor-sign-small"
					aria-pressed={target === kind}
					onclick={() => (target = kind)}
				>
					{kind === 'signature' ? 'Signature' : 'Initials'}
				</button>
			{/each}
		</div>
		<button type="button" class="pdf-editor-modal-button" onclick={() => clearTarget(target)}>Clear</button>
	</div>

	{#each TARGETS as kind (kind)}
		<div class="pdf-editor-sign-pad" class:pdf-editor-sign-initials={kind === 'initials'} hidden={target !== kind}>
			{#if tab === 'draw'}
				<canvas
					class={['pdf-editor-sign-canvas', !padReady[kind] && 'pdf-editor-sign-canvas-waiting']}
					data-testid={`pdf-editor-signature-pad-${kind}`}
					data-pad-ready={String(padReady[kind])}
					aria-busy={!padReady[kind]}
					aria-label={kind === 'signature' ? 'Draw your signature' : 'Draw your initials'}
					{@attach drawPad(kind)}
				></canvas>
				{#if !padReady[kind] && !padError}
					<span class="pdf-editor-sign-loading">Loading drawing pad…</span>
				{/if}
			{:else if tab === 'type'}
				<input
					class="pdf-editor-sign-input"
					type="text"
					aria-label={kind === 'signature' ? 'Signature text' : 'Initials text'}
					placeholder={kind === 'signature' ? 'Type your name' : 'Initials'}
					style:font-family={fontFamily}
					style:color={color}
					value={typed[kind]}
					oninput={(event) => {
						typed[kind] = event.currentTarget.value;
						void renderTyped(kind);
					}}
				/>
			{:else}
				<input
					bind:this={fileInputs[kind]}
					type="file"
					accept="image/*"
					class="pdf-editor-sign-file"
					tabindex="-1"
					aria-hidden="true"
					onchange={(event) => {
						void useFile(kind, event.currentTarget.files?.[0]);
						event.currentTarget.value = '';
					}}
				/>
				<button
					type="button"
					class="pdf-editor-sign-drop"
					class:dragging
					onclick={() => fileInputs[kind]?.click()}
					ondragover={(event) => {
						event.preventDefault();
						dragging = true;
					}}
					ondragleave={() => (dragging = false)}
					ondrop={(event) => {
						event.preventDefault();
						dragging = false;
						void useFile(kind, event.dataTransfer?.files[0]);
					}}
				>
					{#if results[kind]}
						<img src={results[kind]?.dataUrl} alt={kind === 'signature' ? 'Uploaded signature' : 'Uploaded initials'} />
					{:else}
						{kind === 'signature' ? 'Click or drop an image of your signature' : 'Click or drop an image'}
					{/if}
				</button>
			{/if}
		</div>
	{/each}
	{#if uploadError}
		<p class="pdf-editor-sign-error" role="alert">{uploadError}</p>
	{/if}
	{#if padError && tab === 'draw'}
		<p class="pdf-editor-sign-error" role="alert">{padError}</p>
	{/if}

	<div class="pdf-editor-sign-row pdf-editor-sign-options">
		{#if tab !== 'upload'}
			<div class="pdf-editor-sign-colors" role="group" aria-label="Color">
				{#each SIGNATURE_COLORS as option (option.value)}
					<button
						type="button"
						class="pdf-editor-sign-swatch"
						aria-label={option.name}
						aria-pressed={color === option.value}
						style:background={option.value}
						onclick={() => {
							color = option.value;
							restyleTyped();
						}}
					></button>
				{/each}
				<input
					type="color"
					class="pdf-editor-sign-custom"
					aria-label="Custom signature color"
					value={color}
					onchange={(event) => {
						color = event.currentTarget.value;
						restyleTyped();
					}}
				/>
			</div>
		{/if}
		{#if tab === 'type'}
			<label class="pdf-editor-sign-font">
				<span>Font</span>
				<select
					aria-label="Font"
					value={fontFamily}
					onchange={(event) => {
						fontFamily = event.currentTarget.value;
						restyleTyped();
					}}
				>
					{#each SIGNATURE_FONTS as font (font.family)}
						<option value={font.family}>{font.name}</option>
					{/each}
				</select>
			</label>
		{/if}
	</div>

	{#snippet footer()}
		<button type="button" class="pdf-editor-modal-button" onclick={onClose}>Cancel</button>
		<button type="button" class="pdf-editor-modal-button pdf-editor-modal-primary" disabled={!canSave} onclick={save}>
			Save
		</button>
	{/snippet}
</PdfEditorDialog>

<style>
	.pdf-editor-sign-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.pdf-editor-sign-tabs {
		display: flex;
		flex: 1;
		gap: 0.25rem;
		padding: 0.125rem;
		border-radius: 0.5rem;
		background: color-mix(in srgb, var(--pdf-editor-fg, #171717) 6%, transparent);
	}

	.pdf-editor-sign-row .pdf-editor-sign-tabs {
		flex: none;
	}

	.pdf-editor-sign-tab {
		flex: 1;
		padding: 0.375rem 0.75rem;
		border: none;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-editor-muted, #525252);
		font: inherit;
		font-weight: 500;
		cursor: pointer;
	}

	.pdf-editor-sign-small {
		padding: 0.25rem 0.75rem;
		font-size: 12px;
	}

	.pdf-editor-sign-tab[aria-pressed='true'] {
		background: var(--pdf-editor-bg, #ffffff);
		color: var(--pdf-editor-fg, #171717);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.15);
	}

	.pdf-editor-sign-pad {
		position: relative;
		height: 9rem;
	}

	.pdf-editor-sign-initials {
		max-width: 100%;
		aspect-ratio: 20 / 7;
	}

	.pdf-editor-sign-pad[hidden] {
		display: none;
	}

	/* The pad is always white, like paper, in light and dark mode. */
	.pdf-editor-sign-canvas,
	.pdf-editor-sign-input,
	.pdf-editor-sign-drop {
		box-sizing: border-box;
		width: 100%;
		height: 100%;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: #ffffff;
	}

	.pdf-editor-sign-canvas {
		display: block;
		touch-action: none;
		cursor: crosshair;
	}

	.pdf-editor-sign-canvas-waiting {
		pointer-events: none;
		cursor: progress;
	}

	.pdf-editor-sign-loading {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		color: #737373;
		font-size: 12px;
		pointer-events: none;
	}

	.pdf-editor-sign-input {
		padding: 0.5rem 0.75rem;
		font-size: 30px;
		outline: none;
	}

	.pdf-editor-sign-input:focus-visible {
		border-color: var(--pdf-editor-accent, #2563eb);
	}

	.pdf-editor-sign-drop {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0 1rem;
		border: 2px dashed var(--pdf-editor-border, #d4d4d4);
		color: #525252;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.pdf-editor-sign-drop.dragging {
		border-color: var(--pdf-editor-accent, #2563eb);
	}

	.pdf-editor-sign-drop img {
		max-width: 90%;
		max-height: 90%;
		object-fit: contain;
	}

	.pdf-editor-sign-file {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}

	.pdf-editor-sign-error {
		margin: 0;
		color: #b91c1c;
		font-size: 12px;
	}

	.pdf-editor-sign-options {
		justify-content: flex-start;
		flex-wrap: wrap;
		gap: 1rem;
	}

	.pdf-editor-sign-colors {
		display: flex;
		align-items: center;
		gap: 0.375rem;
	}

	.pdf-editor-sign-swatch {
		width: 1.25rem;
		height: 1.25rem;
		padding: 0;
		border: 2px solid transparent;
		border-radius: 999px;
		box-shadow: 0 0 0 1px rgb(0 0 0 / 0.2);
		cursor: pointer;
	}

	.pdf-editor-sign-swatch[aria-pressed='true'] {
		border-color: var(--pdf-editor-bg, #ffffff);
		box-shadow: 0 0 0 2px var(--pdf-editor-accent, #2563eb);
	}

	.pdf-editor-sign-custom {
		width: 1.5rem;
		height: 1.5rem;
		padding: 0;
		border: none;
		background: transparent;
		cursor: pointer;
	}

	.pdf-editor-sign-font {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}

	.pdf-editor-sign-font select {
		padding: 0.25rem 0.375rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: var(--pdf-editor-bg, #ffffff);
		color: var(--pdf-editor-fg, #171717);
		font: inherit;
	}
</style>
