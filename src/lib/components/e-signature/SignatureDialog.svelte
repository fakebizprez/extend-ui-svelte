<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Port of upstream's SignatureDialog (apps/v4/registry/new-york-v4/blocks/e-signature.tsx):
	draw with signature_pad inside a dashed guide sized to the field's aspect
	ratio, then Clear, Cancel, or Confirm. signature_pad loads on the client
	with a dynamic import() once the dialog opens.
	Deliberate changes vs the React dialog:
	- A plain role="dialog" panel replaces the Base UI Dialog: Escape, a press
	  on the backdrop, and the close button dismiss it; Tab stays inside it and
	  focus returns to the opener on close.
	- `title` and `description` props let the block reuse it for initials.
	- `penColor` and `backgroundColor` are props (upstream fixes black on clear).
	- A resize of the guide keeps the in-progress drawing; upstream reinitializes
	  the pad from the field's saved image.
	- Without layout (jsdom, a hidden container) the guide is measured against a
	  512x224 fallback instead of retrying every animation frame.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { getSignatureAspectRatio, getSignatureGuideSize, type BoundingBox } from './fields.js';

	interface Props {
		/** Whether the dialog is shown. */
		open?: boolean;
		/** Box of the field being signed; the guide takes its aspect ratio. */
		fieldBbox: BoundingBox;
		/** Data URL of a signature to edit. */
		initialValue?: string;
		title?: string;
		description?: string;
		/** Ink color (upstream: black). */
		penColor?: string;
		/** Pad background; unset keeps the PNG transparent, like upstream. */
		backgroundColor?: string;
		/** Parent-controlled dark mode flag; the drawing area stays white. */
		isDark?: boolean;
		onOpenChange?: (open: boolean) => void;
		/** Called with the PNG data URL of the drawing. */
		onConfirm: (value: string) => void;
	}

	let {
		open = $bindable(false),
		fieldBbox,
		initialValue,
		title = 'Add signature',
		description = 'Draw a signature to place it into the selected PDF field.',
		penColor = '#000000',
		backgroundColor,
		isDark = false,
		onOpenChange,
		onConfirm
	}: Props = $props();

	type Pad = {
		isEmpty(): boolean;
		clear(): void;
		toDataURL(type?: string): string;
		fromDataURL(
			dataUrl: string,
			options?: { width?: number; height?: number; ratio?: number }
		): Promise<void>;
		off(): void;
		addEventListener(type: string, listener: () => void): void;
	};

	// Without layout the container reports 0x0; measure against upstream's h-56 box instead.
	const FALLBACK_WIDTH = 512;
	const FALLBACK_HEIGHT = 224;

	const uid = $props.id();
	let container: HTMLDivElement | null = $state(null);
	let canvas: HTMLCanvasElement | null = $state(null);
	let guideSize = $state<{ width: number; height: number } | null>(null);
	// Not reactive: only the button handlers read it.
	let pad: Pad | null = null;
	let ready = $state(false);
	let hasSignature = $state(false);
	// Why the pad cannot be used, or why the saved signature is gone; shown in the dialog.
	let loadError = $state<string | null>(null);

	const aspectRatio = $derived(getSignatureAspectRatio(fieldBbox));
	const canInitialize = $derived(
		open && guideSize !== null && guideSize.width > 1 && guideSize.height > 1
	);

	function setOpen(next: boolean): void {
		if (open === next) return;
		open = next;
		if (!next) guideSize = null;
		onOpenChange?.(next);
	}

	// Fit the guide inside the drawing area at the field's aspect ratio.
	$effect(() => {
		const node = container;
		const ratio = aspectRatio;
		if (!open || !node) return;
		const update = () => {
			const next = getSignatureGuideSize({
				containerWidth: node.clientWidth || FALLBACK_WIDTH,
				containerHeight: node.clientHeight || FALLBACK_HEIGHT,
				aspectRatio: ratio
			});
			const previous = untrack(() => guideSize);
			if (
				previous &&
				Math.abs(previous.width - next.width) < 0.5 &&
				Math.abs(previous.height - next.height) < 0.5
			) {
				return;
			}
			guideSize = next;
		};
		update();
		if (typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(update);
		observer.observe(node);
		return () => observer.disconnect();
	});

	// Client-only: create the pad once the guide has a size.
	$effect(() => {
		const node = canvas;
		if (!canInitialize || !node) return;
		const initial = untrack(() => initialValue);
		const options = untrack(() => ({
			minWidth: 1,
			maxWidth: 2,
			penColor,
			...(backgroundColor ? { backgroundColor } : {})
		}));
		let cancelled = false;
		let instance: Pad | null = null;
		let observer: ResizeObserver | null = null;

		// Match the backing store to the displayed size so ink lands under the pointer.
		const syncCanvasSize = () => {
			const width = Math.max(node.offsetWidth, 1);
			const height = Math.max(node.offsetHeight, 1);
			const ratio = Math.max(window.devicePixelRatio || 1, 1);
			node.width = Math.floor(width * ratio);
			node.height = Math.floor(height * ratio);
			const context = node.getContext('2d');
			context?.setTransform?.(1, 0, 0, 1, 0, 0);
			context?.scale?.(ratio, ratio);
			return { width, height, ratio };
		};

		const load = async (target: Pad, dataUrl?: string) => {
			const size = syncCanvasSize();
			if (dataUrl) {
				await target.fromDataURL(dataUrl, size);
				if (!cancelled) hasSignature = true;
				return;
			}
			target.clear();
			hasSignature = false;
		};

		// A redraw that fails leaves an empty pad to draw on again, never a stuck dialog.
		const clearAfterFailedLoad = (target: Pad, error: unknown, message: string) => {
			if (cancelled) return;
			console.error('[SignatureDialog] could not load the signature image', error);
			target.clear();
			hasSignature = false;
			loadError = message;
		};

		(async () => {
			let created: Pad;
			try {
				const { default: SignaturePad } = await import('signature_pad');
				if (cancelled) return;
				created = new SignaturePad(node, options) as unknown as Pad;
			} catch (error) {
				if (cancelled) return;
				console.error('[SignatureDialog] could not load signature_pad', error);
				loadError = 'The drawing pad could not be loaded. Close the dialog and try again.';
				return;
			}
			instance = created;
			pad = created;
			try {
				await load(created, initial);
			} catch (error) {
				clearAfterFailedLoad(
					created,
					error,
					'The saved signature could not be loaded. Draw a new one.'
				);
			}
			if (cancelled) return;
			created.addEventListener('endStroke', () => {
				hasSignature = !created.isEmpty();
				if (hasSignature) loadError = null;
			});
			if (typeof ResizeObserver !== 'undefined') {
				let size = `${node.offsetWidth}x${node.offsetHeight}`;
				observer = new ResizeObserver(() => {
					const next = `${node.offsetWidth}x${node.offsetHeight}`;
					if (next === size) return;
					size = next;
					// Resizing wipes the canvas: redraw what was there at the new size.
					const drawing = created.isEmpty() ? undefined : created.toDataURL('image/png');
					load(created, drawing).catch((error: unknown) =>
						clearAfterFailedLoad(
							created,
							error,
							'The drawing could not be redrawn at the new size. Draw it again.'
						)
					);
				});
				observer.observe(node);
			}
			ready = true;
		})();

		return () => {
			cancelled = true;
			observer?.disconnect();
			instance?.off();
			pad = null;
			ready = false;
			loadError = null;
		};
	});

	function clearPad(): void {
		pad?.clear();
		hasSignature = false;
	}

	function confirm(): void {
		if (!pad || !ready || !hasSignature) return;
		onConfirm(pad.toDataURL('image/png'));
		setOpen(false);
	}

	function focusables(root: HTMLElement): HTMLElement[] {
		return [...root.querySelectorAll<HTMLElement>('button:not([disabled])')];
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			setOpen(false);
			return;
		}
		if (event.key !== 'Tab') return;
		const items = focusables(event.currentTarget as HTMLElement);
		if (items.length === 0) return;
		const first = items[0];
		const last = items[items.length - 1];
		const active = document.activeElement;
		if (event.shiftKey && (active === first || active === event.currentTarget)) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && active === last) {
			event.preventDefault();
			first.focus();
		}
	}

	// Focus the dialog when it opens and give focus back to the opener on close.
	const manageFocus: Attachment<HTMLElement> = (node) => {
		const opener = document.activeElement;
		node.focus();
		return () => {
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
		};
	};
</script>

{#if open}
	<!-- Like upstream's Base UI Dialog, a press outside the popup dismisses it; Escape is handled on the dialog. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div
		class={['es-dialog-backdrop', isDark && 'dark']}
		onclick={(event) => {
			if (event.target === event.currentTarget) setOpen(false);
		}}
	>
		<div
			class="es-dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby={`${uid}-title`}
			aria-describedby={`${uid}-description`}
			tabindex="-1"
			data-testid="e-signature-dialog"
			onkeydown={handleKeydown}
			{@attach manageFocus}
		>
			<div class="es-dialog-header">
				<h2 id={`${uid}-title`} class="es-dialog-title">{title}</h2>
				<p id={`${uid}-description`} class="es-dialog-description">{description}</p>
			</div>
			<div class="es-dialog-panel">
				<div class="es-pad-frame">
					<div class="es-pad-area" bind:this={container}>
						<div
							class={['es-guide', ready ? 'es-guide-ready' : 'es-guide-waiting']}
							data-testid="e-signature-guide"
							style:width={guideSize ? `${guideSize.width}px` : undefined}
							style:height={guideSize ? `${guideSize.height}px` : undefined}
							style:opacity={guideSize ? 1 : 0}
						>
							<canvas
								bind:this={canvas}
								class={['es-pad', !ready && 'es-pad-waiting']}
								data-pad-ready={String(ready)}
								data-testid="e-signature-pad"
								aria-label={`${title} drawing area`}
							></canvas>
						</div>
					</div>
				</div>
				{#if loadError}
					<p class="es-dialog-error" role="alert">{loadError}</p>
				{/if}
			</div>
			<div class="es-dialog-footer">
				<button type="button" class="es-dialog-button" disabled={!ready} onclick={clearPad}>
					Clear
				</button>
				<div class="es-dialog-actions">
					<button type="button" class="es-dialog-button" onclick={() => setOpen(false)}>
						Cancel
					</button>
					<button
						type="button"
						class="es-dialog-button es-dialog-primary"
						disabled={!ready || !hasSignature}
						onclick={confirm}
					>
						Confirm
					</button>
				</div>
			</div>
			<!-- Upstream's DialogContent shows an X close button by default. -->
			<button type="button" class="es-dialog-close" onclick={() => setOpen(false)}>
				<span aria-hidden="true">&times;</span>
				<span class="es-sr-only">Close</span>
			</button>
		</div>
	</div>
{/if}

<style>
	.es-dialog-backdrop {
		--es-dialog-bg: #ffffff;
		--es-dialog-fg: #171717;
		--es-dialog-muted: #525252;
		--es-dialog-border: #e5e5e5;
		--es-dialog-accent: #171717;
		--es-dialog-accent-fg: #ffffff;
		--es-dialog-error: #b91c1c;
		position: fixed;
		inset: 0;
		z-index: 50;
		display: grid;
		grid-template-rows: 1fr auto 3fr;
		justify-items: center;
		padding: 1rem;
		background: rgb(0 0 0 / 0.32);
		backdrop-filter: blur(4px);
		font-family:
			system-ui,
			-apple-system,
			'Segoe UI',
			sans-serif;
	}

	.es-dialog-backdrop.dark {
		--es-dialog-bg: #171717;
		--es-dialog-fg: #fafafa;
		--es-dialog-muted: #a3a3a3;
		--es-dialog-border: rgb(255 255 255 / 0.1);
		--es-dialog-accent: #fafafa;
		--es-dialog-accent-fg: #171717;
		--es-dialog-error: #f87171;
	}

	.es-dialog {
		position: relative;
		grid-row-start: 2;
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		width: 100%;
		max-width: 36rem;
		max-height: 100%;
		min-width: 0;
		overflow: auto;
		border: 1px solid var(--es-dialog-border);
		border-radius: 1rem;
		background: var(--es-dialog-bg);
		color: var(--es-dialog-fg);
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.12);
		outline: none;
	}

	.es-dialog-header {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 1.5rem 1.5rem 0.75rem;
	}

	.es-dialog-title {
		margin: 0;
		font-size: 1.25rem;
		line-height: 1;
		font-weight: 600;
	}

	.es-dialog-description {
		margin: 0;
		font-size: 0.875rem;
		color: var(--es-dialog-muted);
	}

	.es-dialog-panel {
		padding: 0.25rem 1.5rem 0.25rem;
	}

	.es-dialog-error {
		margin: 0.5rem 0 0;
		font-size: 0.875rem;
		color: var(--es-dialog-error);
	}

	/* Upstream keeps the drawing area white in both themes. */
	.es-pad-frame {
		padding: 0.75rem;
		border: 1px solid var(--es-dialog-border);
		border-radius: 0.75rem;
		background: #ffffff;
		color: #020617;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.05);
	}

	.es-pad-area {
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 14rem;
		padding: 0.5rem;
		overflow: hidden;
		border-radius: 0.5rem;
		background: #ffffff;
	}

	.es-guide {
		position: relative;
		box-sizing: border-box;
		overflow: hidden;
		border: 1px dashed rgb(59 130 246 / 0.7);
		border-radius: 3px;
		background: #ffffff;
	}

	.es-guide-ready {
		cursor: crosshair;
	}

	.es-guide-waiting {
		cursor: wait;
	}

	.es-pad {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		background: #ffffff;
		touch-action: none;
	}

	.es-pad-waiting {
		pointer-events: none;
	}

	.es-dialog-footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 1rem 1.5rem 1.5rem;
	}

	.es-dialog-actions {
		display: flex;
		gap: 0.5rem;
	}

	.es-dialog-button {
		padding: 0.5rem 0.875rem;
		border: 1px solid var(--es-dialog-border);
		border-radius: 0.5rem;
		background: transparent;
		color: var(--es-dialog-fg);
		font: inherit;
		font-size: 0.875rem;
		font-weight: 500;
		line-height: 1.25;
		cursor: pointer;
	}

	.es-dialog-button:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.es-dialog-primary {
		border-color: var(--es-dialog-accent);
		background: var(--es-dialog-accent);
		color: var(--es-dialog-accent-fg);
	}

	.es-dialog-close {
		position: absolute;
		top: 0.75rem;
		right: 0.75rem;
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 0;
		border-radius: 0.5rem;
		background: transparent;
		color: var(--es-dialog-muted);
		font-size: 1.25rem;
		line-height: 1;
		cursor: pointer;
	}

	.es-sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.es-dialog-button:focus-visible,
	.es-dialog-close:focus-visible {
		outline: 2px solid rgb(59 130 246 / 0.6);
		outline-offset: 2px;
	}

	@media (max-width: 639px) {
		.es-dialog-footer {
			flex-direction: column-reverse;
			align-items: stretch;
		}

		.es-dialog-actions {
			flex-direction: column-reverse;
		}
	}
</style>
