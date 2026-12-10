// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// PPTX engine wrapper. The `pptx-browser` engine (see DECISION.md) is loaded
// lazily with a dynamic import so it only ever loads on the client, and the
// wrapper exposes a small API: load a deck, read the slide count, render a
// slide onto a canvas. Rendering must run in the browser (canvas 2D).

/** Default render width in pixels; height follows the slide aspect ratio. */
export const DEFAULT_RENDER_WIDTH = 1280;

/** EMUs per CSS pixel at 96 dpi: a slide's natural (100% zoom) size, as upstream. */
export const EMU_PER_CSS_PIXEL = 9525;

/** A slide size in CSS pixels. */
export interface PptxSlideSize {
	width: number;
	height: number;
}

/** Progress callback invoked while a deck loads. */
export type PptxProgressCallback = (progress: number, message: string) => void;

/** A loaded presentation deck. */
export interface PptxDeck {
	/** Total number of slides. Available once `loadDeck` resolves. */
	readonly slideCount: number;
	/** Natural slide size in CSS pixels (100% zoom). Every slide in a deck shares it. */
	readonly slideSize: PptxSlideSize;
	/**
	 * Render one slide onto `canvas`. Rejects with a `RangeError` when
	 * `index` is outside `[0, slideCount)`. Must run in the browser.
	 */
	renderSlide(index: number, canvas: HTMLCanvasElement, width?: number): Promise<void>;
	/** Release engine resources (blob URLs). Safe to call more than once. */
	destroy(): void;
}

/**
 * Load a `.pptx` deck from raw bytes. The engine is imported dynamically so
 * this module stays SSR-safe; only the import runs on demand.
 */
export async function loadDeck(
	data: ArrayBuffer | Uint8Array,
	onProgress: PptxProgressCallback = () => {}
): Promise<PptxDeck> {
	const { PptxRenderer } = await import('pptx-browser');
	const renderer = new PptxRenderer();
	await renderer.load(data, onProgress);

	const slideCount = renderer.slideCount;
	const slideSize = naturalSlideSize(renderer.slideSize);
	let destroyed = false;

	return {
		slideCount,
		slideSize,
		async renderSlide(index: number, canvas: HTMLCanvasElement, width = DEFAULT_RENDER_WIDTH) {
			if (!Number.isInteger(index) || index < 0 || index >= slideCount) {
				throw new RangeError(`Slide index ${index} out of range for ${slideCount} slides`);
			}
			if (destroyed) {
				throw new Error('Cannot render: deck has been destroyed');
			}
			await renderer.renderSlide(index, canvas, width);
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			renderer.destroy();
		}
	};
}

/** Slide size from the deck's EMU size; a missing or broken size falls back to 16:9 at 960 px. */
export function naturalSlideSize(size: { cx: number; cy: number } | undefined): PptxSlideSize {
	const width = (size?.cx ?? 0) / EMU_PER_CSS_PIXEL;
	const height = (size?.cy ?? 0) / EMU_PER_CSS_PIXEL;
	return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
		? { width, height }
		: { width: 960, height: 540 };
}
