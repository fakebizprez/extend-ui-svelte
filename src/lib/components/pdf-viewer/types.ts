// MIT License — Svelte 5 port of Extend UI pdf-viewer. Upstream: extend-hq/ui (MIT).

/**
 * Props passed to the `pageOverlay` snippet for each rendered page.
 * Matches the upstream React `PDFViewerPageOverlayProps`.
 */
export interface PdfViewerPageOverlayProps {
	pageNumber: number;
	/** Unrotated page width at scale 1; the overlay is laid out in this page space. */
	pageWidth: number;
	/** Unrotated page height at scale 1. */
	pageHeight: number;
	scale: number;
	/** Rotation in degrees; the overlay layer is turned with the page by this much. */
	rotation: number;
}

/**
 * Upstream's `ref` handle. In Svelte these are exported from the component
 * instance: `<PDFViewer bind:this={viewer} />`, then `viewer.scrollToPage(3)`.
 */
export type PDFViewerHandle = {
	scrollToPage: (pageNumber: number, options?: ScrollIntoViewOptions) => void;
	/** `area` is in percent of the page (0 to 100), like bounding-box citations. */
	scrollToPageArea: (
		pageNumber: number,
		area: { top: number; left?: number; width?: number; height?: number },
		options?: ScrollToOptions
	) => void;
	getViewportElement: () => HTMLDivElement | null;
};

/** Returns the element that scrolls, given the viewer's scroll-area container. */
export type PDFViewerScrollAreaViewportResolver = (container: HTMLDivElement) => HTMLDivElement | null;

/** Pointer callback for a page; `event.currentTarget` is the page element. */
export type PDFViewerPagePointerHandler = (
	event: PointerEvent & { currentTarget: EventTarget & HTMLDivElement },
	pageNumber: number
) => void;
