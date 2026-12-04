<!--
	MIT License — Svelte 5 port of Extend UI pdf-viewer. Upstream: extend-hq/ui (MIT).
	Deliberate changes vs the React PDFViewer (also listed on the docs page):
	- Rendering runs on the shared PDF.js engine wrapper (#lib/engines/pdf)
	  instead of the @embedpdf plugin stack. Zoom modes use EmbedPDF's formulas.
	- Dark mode is parent-controlled (isDark + onIsDarkChange) per project
	  contract; the viewer never renders its own dark toggle.
	- renderPageOverlay is a `pageOverlay` snippet; toolbarActions is a snippet.
	- `class` and `className` are both accepted and merged.
	- Extra props: `height` (viewport px), `pageWidth`/`pageHeight` (fallback
	  page size when the engine cannot report sizes), `pageGap`, `overscan`.
	- The toolbar adds previous/next page buttons; Download and Upload are
	  toolbar buttons instead of a menu.
	- Thumbnail sidebar, page-number jump, text search and text selection are
	  ported onto PDF.js: thumbnails render through the shared engine, text
	  selection uses PDF.js's TextLayer (native selection and copy), and search
	  matches PDF.js text items, so highlight boxes are sliced per character
	  instead of using PDFium character boxes.
	- The ref handle (PDFViewerHandle: scrollToPage, scrollToPageArea,
	  getViewportElement) is exported from the component instance; use
	  bind:this. The viewer renders its own scroll viewport, marked
	  data-slot="scroll-area-viewport"; the resolver picks the scrolling
	  element inside data-slot="pdf-viewer-scroll-area".
	- Tiling follows upstream's TilingLayer on PDF.js: the page canvas is capped
	  at 100%, and visible 768px tiles render at full zoom and device pixel ratio.
-->
<script lang="ts" module>
	import type { PDFViewerScrollAreaViewportResolver } from './types.js';

	const DEFAULT_SCROLL_AREA_VIEWPORT_SELECTOR = '[data-slot="scroll-area-viewport"]';

	const resolveDefaultScrollAreaViewport: PDFViewerScrollAreaViewportResolver = (container) =>
		container.querySelector<HTMLDivElement>(DEFAULT_SCROLL_AREA_VIEWPORT_SELECTOR);
</script>
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { Snippet } from 'svelte';
	import { DEFAULT_OVERSCAN } from '../../virtual-list/window.js';
	import type { PdfEngine, PdfPageSize } from '../../engines/pdf/index.js';
	import { isPdfPasswordError } from '../../engines/pdf/pdf-engine.js';
	import {
		DocumentViewerThumbnailSidebar,
		useElementWidth,
		useInlineThumbnailSidebar
	} from '../document-viewer-sidebar/index.js';
	import PdfPage from './PdfPage.svelte';
	import PdfThumbnails from './PdfThumbnails.svelte';
	import { findTextMatches, type PdfTextItem, type PdfTextMatch } from './text-search.js';
	import { nextPageSelection, type PageSelectionMode } from './thumbnails.js';
	import type {
		PDFViewerHandle,
		PDFViewerPagePointerHandler,
		PdfViewerPageOverlayProps
	} from './types.js';
	import {
		anchorOffset,
		computePageLayout,
		DEFAULT_ZOOM,
		formatZoomPercent,
		getPdfDownloadFileName,
		getRotatedPdfDownloadFileName,
		isZoomMode,
		MAX_ZOOM,
		MIN_ZOOM,
		normalizeRotation,
		mostVisiblePage,
		pageAnchorAt,
		pageRect,
		pageWindow,
		resolveZoom,
		rotatedPageSize,
		rotatePagePoint,
		zoomSelectOptions,
		zoomSelectValue,
		ZOOM_MODES,
		zoomStepIn,
		zoomStepOut,
		type PageAnchor,
		type PdfPageLayout,
		type PdfViewerZoomLevel
	} from './zoom.js';

	export interface PdfViewerProps {
		/** PDF URL to load. Empty renders the upload prompt. */
		src?: string;
		/** Download file name (without the .pdf extension is fine). */
		fileName?: string;
		/** Initial zoom: a scale, or 'fit-page' | 'fit-width' | 'automatic'. */
		defaultZoom?: PdfViewerZoomLevel;
		/** Show the toolbar. */
		showToolbar?: boolean;
		/** Show the download button. */
		showDownload?: boolean;
		/** Show the rotate buttons. */
		showRotateControls?: boolean;
		/** Show the upload control. */
		showUpload?: boolean;
		/** Extra class per page wrapper. */
		pageClassName?: (pageNumber: number) => string | undefined;
		/** Overlay snippet rendered on top of each visible page. */
		pageOverlay?: Snippet<[PdfViewerPageOverlayProps]>;
		/** Extra toolbar content. */
		toolbarActions?: Snippet;
		/** Called when the active (topmost visible) page changes. */
		onActivePageChange?: (pageNumber: number) => void;
		/** Called with the page count once the document loads. */
		onDocumentLoadSuccess?: (numPages: number) => void;
		/** Called with the file chosen through the upload control. */
		onPdfUpload?: (file: File) => void;
		/** Finds the scrolling element in the scroll-area container. Default: `[data-slot="scroll-area-viewport"]`. */
		resolveScrollAreaViewport?: PDFViewerScrollAreaViewportResolver;
		/** Pointer events on a page; `event.currentTarget` is the page element. */
		onPagePointerDown?: PDFViewerPagePointerHandler;
		onPagePointerMove?: PDFViewerPagePointerHandler;
		onPagePointerUp?: PDFViewerPagePointerHandler;
		onPagePointerCancel?: PDFViewerPagePointerHandler;
		/** Parent-controlled dark mode flag. */
		isDark?: boolean;
		/** Part of the dark-mode contract; the viewer itself never toggles dark mode. */
		onIsDarkChange?: (isDark: boolean) => void;
		/** Viewport height in px. */
		height?: number;
		/** Fallback page CSS width in px at zoom 1, used until real sizes are known. */
		pageWidth?: number;
		/** Fallback page CSS height in px at zoom 1, used until real sizes are known. */
		pageHeight?: number;
		/** Gap around and between pages in px. */
		pageGap?: number;
		/** Extra pages rendered above/below the visible window. */
		overscan?: number;
		class?: string;
		/** Alias of `class`, matching the React prop name. */
		className?: string;
	}

	let {
		src,
		fileName,
		defaultZoom = DEFAULT_ZOOM,
		showToolbar = true,
		showDownload = true,
		showRotateControls = true,
		showUpload = true,
		pageClassName,
		pageOverlay,
		toolbarActions,
		onActivePageChange,
		onDocumentLoadSuccess,
		onPdfUpload,
		resolveScrollAreaViewport = resolveDefaultScrollAreaViewport,
		onPagePointerDown,
		onPagePointerMove,
		onPagePointerUp,
		onPagePointerCancel,
		isDark = false,
		height = 600,
		pageWidth = 612,
		pageHeight = 792,
		pageGap = 24,
		overscan = DEFAULT_OVERSCAN,
		class: classProp = '',
		className = ''
	}: PdfViewerProps = $props();

	let engine: PdfEngine | null = $state.raw(null);
	// svelte-ignore state_referenced_locally: `src` intentionally seeds the initial status only.
	let status = $state<'empty' | 'loading' | 'ready' | 'error' | 'password'>(src ? 'loading' : 'empty');
	let numPages = $state(0);
	let engineFailed = $state(false);
	let pageSizes: PdfPageSize[] = $state.raw([]);
	/** Rotation added per page index, in degrees; pages without an entry are unrotated. */
	let pageRotations: ReadonlyMap<number, number> = $state.raw(new Map());
	let activePage = $state(1);
	// svelte-ignore state_referenced_locally: `defaultZoom` is intentionally uncontrolled after mount.
	let zoomLevel: PdfViewerZoomLevel = $state(defaultZoom);
	let viewportWidth = $state(0);
	let viewportHeight = $state(0);
	let scrollTop = $state(0);
	let scrollLeft = $state(0);
	/** An uploaded file shows until `src` changes, like upstream. */
	let upload = $state.raw<{ url: string; forSrc: string | undefined } | null>(null);
	let downloading = $state(false);
	/** The source whose last download failed; a new source hides the error. */
	let downloadFailedFor = $state<string | null>(null);
	let scrollArea: HTMLDivElement | null = $state(null);
	/** The scrolling element, found in `scrollArea` by `resolveScrollAreaViewport`. */
	let viewport: HTMLDivElement | null = $state(null);

	// Like upstream's PDFViewerScrollArea: resolve the scroll viewport from the container.
	$effect(() => {
		const container = scrollArea;
		if (!container) return;
		const resolved = resolveScrollAreaViewport(container);
		if (!resolved) {
			console.error(
				`PDFViewer could not resolve the scroll viewport. Add ${DEFAULT_SCROLL_AREA_VIEWPORT_SELECTOR} to your ScrollArea viewport or pass resolveScrollAreaViewport.`
			);
			return;
		}
		viewport = resolved;
		resolved.addEventListener('scroll', handleScroll);
		return () => {
			resolved.removeEventListener('scroll', handleScroll);
			viewport = null;
		};
	});

	// Thumbnail sidebar (upstream starts closed) and page selection.
	let sidebarOpen = $state(false);
	const viewerShell = useElementWidth<HTMLDivElement>();
	const sidebarInline = $derived(useInlineThumbnailSidebar(viewerShell.width));
	let selectedPages: ReadonlySet<number> = $state.raw(new Set([0]));
	let selectionAnchor: number | null = 0;
	/** A thumbnail click selects pages itself; its own page change must not reset that. */
	let suppressSelectionSync: number | null = null;

	// Page-number jump: the button turns into an input while editing.
	let editingPage = $state(false);
	let pageDraft = $state('');

	// Text search, like upstream's PDFViewerSearchControl.
	const SEARCH_DEBOUNCE_MS = 300;
	const viewerId = $props.id();
	const searchPanelId = `${viewerId}-search`;
	let searchOpen = $state(false);
	let searchDraft = $state('');
	let searchQuery = $state('');
	let searching = $state(false);
	let searchFailed = $state(false);
	let searchMatches: PdfTextMatch[] = $state.raw([]);
	let activeMatch = $state(0);
	let searchRequest = 0;

	const uploadUrl = $derived(upload && upload.forSrc === src ? upload.url : null);
	const effectiveSrc = $derived(uploadUrl ?? src);
	const rootClass = $derived(
		['pdf-viewer', isDark && 'dark', classProp, className].filter(Boolean).join(' ')
	);
	const baseSizes: PdfPageSize[] = $derived(
		pageSizes.length === numPages
			? pageSizes
			: Array.from({ length: numPages }, () => ({ width: pageWidth, height: pageHeight }))
	);
	const zoom = $derived(
		resolveZoom(zoomLevel, { width: viewportWidth, height: viewportHeight, gap: pageGap }, baseSizes)
	);
	const displaySizes = $derived(
		baseSizes.map((size, index) => {
			const rotated = rotatedPageSize(size, pageRotations.get(index) ?? 0);
			return { width: rotated.width * zoom, height: rotated.height * zoom };
		})
	);
	const layout = $derived(computePageLayout(displaySizes, pageGap));
	const range = $derived(pageWindow(layout, scrollTop, height, overscan));
	// Scroll anchoring across relayouts (zoom, rotate, resize), matching upstream:
	// zoom keeps the point at the viewport centre, rotate keeps the active page's
	// centre, and anything else (a resize) keeps the point at the viewport top.
	let anchorFocus: 'center' | 'active-page' | null = null;
	let lastLayout: PdfPageLayout | null = null;
	let pendingScroll: { top: number; leftFraction: number | null } | null = null;

	$effect.pre(() => {
		const next = layout;
		const previous = lastLayout;
		lastLayout = next;
		const focus = anchorFocus;
		anchorFocus = null;
		const element = viewport;
		if (!element || !previous || previous.tops.length !== next.tops.length) return;
		const top = element.scrollTop;
		let anchor: PageAnchor | null;
		let focusOffset = 0;
		if (focus === 'active-page') {
			anchor = { index: activePage - 1, fraction: 0.5 };
		} else {
			// The viewport is styled to `height`, so its centre is height / 2.
			focusOffset = focus === 'center' ? height / 2 : 0;
			anchor = pageAnchorAt(previous, top + focusOffset);
		}
		if (!anchor) return;
		// Zoom also keeps the horizontal centre; content is centred, so a fraction suffices.
		const width = Math.max(previous.totalWidth, element.clientWidth);
		const leftFraction =
			focus === 'center' && width > 0 ? (element.scrollLeft + element.clientWidth / 2) / width : null;
		pendingScroll = {
			top: Math.max(0, top + anchorOffset(next, anchor) - anchorOffset(previous, anchor)),
			leftFraction
		};
	});

	$effect(() => {
		void layout;
		const element = viewport;
		const target = pendingScroll;
		pendingScroll = null;
		if (!element || !target) return;
		element.scrollTop = target.top;
		scrollTop = target.top;
		if (target.leftFraction !== null) {
			const width = Math.max(layout.totalWidth, element.clientWidth);
			element.scrollLeft = Math.max(0, target.leftFraction * width - element.clientWidth / 2);
		}
	});

	const highlightsByPage = $derived.by(() => {
		const byPage = new Map<number, { rects: PdfTextMatch['rects']; active: boolean }[]>();
		searchMatches.forEach((match, index) => {
			const list = byPage.get(match.pageIndex) ?? [];
			list.push({ rects: match.rects, active: index === activeMatch });
			byPage.set(match.pageIndex, list);
		});
		return byPage;
	});
	const searchLabel = $derived(
		searching
			? 'Searching'
			: !searchQuery
				? 'No search'
				: searchMatches.length
					? `${activeMatch + 1} / ${searchMatches.length}`
					: searchFailed
						? 'Search failed'
						: 'No results'
	);

	const visiblePages = $derived(
		Array.from({ length: range.end - range.start }, (_, offset) => range.start + offset + 1)
	);
	const canNavigate = $derived(status === 'ready' && numPages > 0);

	// Browser-only: the engine (and PDF.js behind it) loads on the client.
	onMount(() => {
		let cancelled = false;
		let unsubscribe: (() => void) | null = null;
		(async () => {
			const { createPdfEngine } = await import('../../engines/pdf/index.js');
			if (cancelled) return;
			const created = createPdfEngine();
			unsubscribe = created.onPageChange((page) => {
				activePage = page;
				syncSelectionToPage(page);
				onActivePageChange?.(page);
			});
			engine = created;
		})().catch(() => {
			// Like upstream, a failed engine load is an error state, not an endless spinner.
			if (cancelled) return;
			engineFailed = true;
			status = 'error';
		});
		return () => {
			cancelled = true;
			unsubscribe?.();
			unsubscribe = null;
			const created = engine;
			engine = null;
			void created?.destroy();
		};
	});

	// Client-only: $effect never runs on the server. Only the source and the
	// engine drive a load; page-change listeners that fire during load() must
	// not make the selection or search state dependencies of this effect.
	$effect(() => {
		const source = effectiveSrc;
		const eng = engine;
		if (!eng) return;
		return untrack(() => {
			pageRotations = new Map();
			pageSizes = [];
			selectedPages = new Set([0]);
			selectionAnchor = 0;
			resetSearch();
			if (!source) {
				status = 'empty';
				numPages = 0;
				return;
			}
			let cancelled = false;
			status = 'loading';
			eng.load(source).then(
				async (count) => {
					if (cancelled) return;
					// Unreadable sizes fall back to pageWidth/pageHeight instead of failing the load.
					const sizes = await Promise.resolve()
						.then(() => eng.getPageSizes())
						.catch(() => []);
					if (cancelled) return;
					pageSizes = sizes;
					numPages = count;
					// Each new document starts at defaultZoom, like upstream.
					zoomLevel = defaultZoom;
					status = 'ready';
					scrollTop = 0;
					if (viewport) viewport.scrollTop = 0;
					onDocumentLoadSuccess?.(count);
				},
				(error: unknown) => {
					// Upstream shows a fixed message, never the raw PDF.js error (which can include the URL).
					if (cancelled) return;
					numPages = 0;
					// Upstream's viewer has no password state; say why instead of implying a corrupt file.
					status = isPdfPasswordError(error) ? 'password' : 'error';
				}
			);
			return () => {
				cancelled = true;
			};
		});
	});

	// Revoke an upload's object URL once a new upload or a new src replaces it.
	$effect(() => {
		const url = uploadUrl;
		if (!url && upload) upload = null;
		return () => {
			if (url) URL.revokeObjectURL(url);
		};
	});

	// Measure the scroll viewport so fit modes follow resizes, like upstream.
	$effect(() => {
		const element = viewport;
		if (!element) return;
		const measure = () => {
			viewportWidth = element.clientWidth;
			viewportHeight = element.clientHeight;
		};
		measure();
		if (typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	});

	function setActivePage(page: number): void {
		if (engine) {
			engine.setCurrentPage(page);
		} else {
			activePage = page;
			syncSelectionToPage(page);
			onActivePageChange?.(page);
		}
	}

	/** Like upstream, moving to a page selects it, unless a thumbnail click chose the selection. */
	function syncSelectionToPage(page: number): void {
		const index = page - 1;
		const suppressed = suppressSelectionSync;
		suppressSelectionSync = null;
		if (index < 0 || suppressed === index) return;
		selectionAnchor = index;
		if (selectedPages.size !== 1 || !selectedPages.has(index)) selectedPages = new Set([index]);
	}

	function selectThumbnailPage(pageNumber: number, mode: PageSelectionMode): void {
		const index = pageNumber - 1;
		if (index < 0 || index >= numPages) return;
		const next = nextPageSelection(selectedPages, selectionAnchor ?? activePage - 1, index, mode);
		selectedPages = next.selection;
		selectionAnchor = next.anchor;
		if (pageNumber !== activePage) suppressSelectionSync = index;
		goToPage(pageNumber);
	}

	function startPageEdit(): void {
		pageDraft = String(numPages ? activePage : 1);
		editingPage = true;
	}

	/** Upstream jumps on every valid keystroke, clamped to the document. */
	function applyPageDraft(value: string): void {
		pageDraft = value;
		const trimmed = value.trim();
		if (!trimmed) return;
		const parsed = Number(trimmed);
		if (!Number.isInteger(parsed)) return;
		goToPage(Math.min(Math.max(parsed, 1), Math.max(numPages, 1)));
	}

	const focusOnMount = (element: HTMLInputElement) => {
		element.focus();
		element.select();
	};

	function resetSearch(): void {
		searchRequest += 1;
		searchDraft = '';
		searchQuery = '';
		searching = false;
		searchFailed = false;
		searchMatches = [];
		activeMatch = 0;
	}

	async function runSearch(raw: string): Promise<void> {
		const query = raw.trim();
		const request = ++searchRequest;
		searchQuery = query;
		const eng = engine;
		searchFailed = false;
		if (!query || !eng || numPages === 0) {
			searchMatches = [];
			activeMatch = 0;
			searching = false;
			return;
		}
		searching = true;
		// A page whose text cannot be read has no matches; if nothing matched, say the search failed.
		let failed = false;
		const pages = await Promise.all(
			Array.from({ length: numPages }, (_, index) =>
				Promise.resolve()
					.then(() => eng.getTextItems(index + 1))
					.catch((): PdfTextItem[] => {
						failed = true;
						return [];
					})
			)
		);
		if (request !== searchRequest) return;
		searchMatches = findTextMatches(pages, query);
		searchFailed = failed && searchMatches.length === 0;
		activeMatch = 0;
		searching = false;
		if (searchMatches.length) scrollToMatch(0);
	}

	// Debounced search while typing, like upstream (300 ms).
	$effect(() => {
		const draft = searchDraft;
		if (!draft.trim()) return;
		const timeout = setTimeout(() => void runSearch(draft), SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(timeout);
	});

	function handleSearchInput(value: string): void {
		searchDraft = value;
		if (value.trim()) {
			searching = true;
			return;
		}
		searchRequest += 1;
		searchQuery = '';
		searching = false;
		searchFailed = false;
		searchMatches = [];
		activeMatch = 0;
	}

	function navigateMatch(direction: 1 | -1): void {
		const total = searchMatches.length;
		if (!total) return;
		activeMatch = (activeMatch + direction + total) % total;
		scrollToMatch(activeMatch);
	}

	function handleSearchKeyDown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			searchOpen = false;
			return;
		}
		if (event.key !== 'Enter') return;
		event.preventDefault();
		if (searchMatches.length) navigateMatch(event.shiftKey ? -1 : 1);
		else if (searchDraft.trim()) void runSearch(searchDraft);
	}

	/** Scroll so the result's first box sits 30% down the viewport, like upstream's alignY: 30. */
	function scrollToMatch(index: number): void {
		const match = searchMatches[index];
		const rect = match?.rects[0];
		if (!match || !rect) return;
		const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
		const offset = pagePointOffset(match.pageIndex, center);
		if (!offset) return;
		scrollViewportTo(match.pageIndex + 1, Math.max(0, offset.top - height * 0.3), null);
	}

	/** Content offset of a point given in a page's unrotated space at scale 1 (`pageIndex` is 0-based). */
	function pagePointOffset(
		pageIndex: number,
		point: { x: number; y: number }
	): { top: number; left: number } | null {
		const base = baseSizes[pageIndex];
		const box = pageRect(layout, pageIndex, viewportWidth);
		if (!base || !box) return null;
		const turned = rotatePagePoint(base, pageRotations.get(pageIndex) ?? 0, point);
		return { top: box.top + turned.y * zoom, left: box.left + turned.x * zoom };
	}

	/** Scroll position a goToPage() call is landing on; its own scroll event keeps that page. */
	let requestedScrollTop: number | null = null;

	/** Make `page` current and scroll to `top` (and `left`, when given). */
	function scrollViewportTo(
		page: number,
		top: number,
		left: number | null,
		behavior: ScrollBehavior = 'auto'
	): void {
		setActivePage(page);
		const element = viewport;
		if (behavior === 'smooth' && element) {
			// The page under the viewport becomes current as the smooth scroll moves.
			element.scrollTo({ top, ...(left === null ? {} : { left }), behavior });
			return;
		}
		scrollTop = top;
		if (!element) return;
		element.scrollTop = top;
		if (left !== null) {
			element.scrollLeft = left;
			scrollLeft = element.scrollLeft;
		}
		// The browser may clamp the position (e.g. the last page cannot reach the top).
		requestedScrollTop = element.scrollTop;
	}

	/** Upstream ref handle: scroll so a page's top is at the viewport top. */
	export function scrollToPage(pageNumber: number, options?: ScrollIntoViewOptions): void {
		goToPage(pageNumber, options?.behavior === 'smooth' ? 'smooth' : 'auto');
	}

	/**
	 * Upstream ref handle: scroll to an area given in percent of the page, its
	 * top 25% down the viewport and its left edge centred (EmbedPDF's alignment).
	 */
	export function scrollToPageArea(
		pageNumber: number,
		area: { top: number; left?: number; width?: number; height?: number },
		options?: ScrollToOptions
	): void {
		if (numPages === 0) return;
		const page = Math.min(Math.max(Math.floor(pageNumber), 1), numPages);
		const behavior = options?.behavior === 'smooth' ? 'smooth' : 'auto';
		const base = baseSizes[page - 1];
		const offset =
			base &&
			pagePointOffset(page - 1, {
				x: ((area.left ?? 0) / 100) * base.width,
				y: (area.top / 100) * base.height
			});
		if (!offset) {
			goToPage(page, behavior);
			return;
		}
		scrollViewportTo(
			page,
			Math.max(0, offset.top - height * 0.25),
			Math.max(0, offset.left - viewportWidth / 2),
			behavior
		);
	}

	/** Upstream ref handle: the element that scrolls. */
	export function getViewportElement(): HTMLDivElement | null {
		return viewport;
	}

	function handleScroll(event: Event): void {
		const target = event.currentTarget;
		if (!(target instanceof HTMLElement)) return;
		scrollTop = target.scrollTop;
		scrollLeft = target.scrollLeft;
		const requested = requestedScrollTop;
		requestedScrollTop = null;
		// Like EmbedPDF, a requested page stays current while its own scroll lands.
		if (requested !== null && Math.abs(requested - scrollTop) < 1) return;
		const page = mostVisiblePage(layout, scrollTop, height, target.scrollLeft, viewportWidth);
		if (page > 0 && page !== activePage) setActivePage(page);
	}

	function goToPage(page: number, behavior?: ScrollBehavior): void {
		if (numPages === 0) return;
		const clamped = Math.min(Math.max(Math.floor(page), 1), numPages);
		scrollViewportTo(clamped, layout.tops[clamped - 1] ?? 0, null, behavior);
	}

	/** The part of a page (0-based index) in view, in its CSS px, for tiling. */
	function visibleRect(index: number): { left: number; top: number; right: number; bottom: number } | null {
		const box = pageRect(layout, index, viewportWidth);
		if (!box) return null;
		const top = scrollTop - box.top;
		// An unmeasured viewport (width 0) counts the page as visible across.
		if (viewportWidth <= 0) return { left: 0, top, right: box.width, bottom: top + height };
		const left = scrollLeft - box.left;
		return { left, top, right: left + viewportWidth, bottom: top + height };
	}

	/** Rotate the selected pages a quarter turn, or the active page when none is selected, like upstream. */
	function rotate(direction: 1 | -1): void {
		const selected = [...selectedPages].filter((index) => index >= 0 && index < numPages);
		const targets = selected.length ? selected : [activePage - 1];
		if (!targets.every((index) => index >= 0 && index < numPages)) return;
		const next = new Map(pageRotations);
		for (const index of targets) {
			const rotation = normalizeRotation((next.get(index) ?? 0) + direction * 90);
			if (rotation) next.set(index, rotation);
			else next.delete(index);
		}
		anchorFocus = 'active-page';
		pageRotations = next;
	}

	function setZoom(value: string | number): void {
		anchorFocus = 'center';
		zoomLevel = typeof value === 'number' || !isZoomMode(value) ? Number(value) : value;
	}

	function handleFileChange(event: Event): void {
		const input = event.currentTarget;
		if (!(input instanceof HTMLInputElement)) return;
		const file = input.files?.[0];
		if (!file) return;
		onPdfUpload?.(file);
		upload = { url: URL.createObjectURL(file), forSrc: src };
		input.value = '';
	}

	function saveBlob(blob: Blob, name: string): void {
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = name;
		anchor.rel = 'noopener';
		document.body.append(anchor);
		anchor.click();
		anchor.remove();
		setTimeout(() => URL.revokeObjectURL(url), 0);
	}

	/** Download like upstream: the original bytes, or a pdf-lib copy with page rotations saved. */
	async function download(): Promise<void> {
		const source = effectiveSrc;
		if (!source || downloading) return;
		downloading = true;
		downloadFailedFor = null;
		try {
			const response = await fetch(source);
			if (!response.ok) {
				throw new Error(`Failed to download PDF (${response.status})`);
			}
			const name = getPdfDownloadFileName(fileName, source);
			if (pageRotations.size === 0) {
				saveBlob(await response.blob(), name);
				return;
			}
			const [{ PDFDocument, degrees }, bytes] = await Promise.all([
				import('pdf-lib'),
				response.arrayBuffer()
			]);
			const pdf = await PDFDocument.load(bytes);
			pdf.getPages().forEach((page, index) => {
				const delta = pageRotations.get(index);
				if (!delta) return;
				page.setRotation(degrees(normalizeRotation(page.getRotation().angle + delta)));
			});
			const saved = await pdf.save();
			const buffer = new ArrayBuffer(saved.byteLength);
			new Uint8Array(buffer).set(saved);
			saveBlob(
				new Blob([buffer], { type: 'application/pdf' }),
				getRotatedPdfDownloadFileName(name)
			);
		} catch (failure: unknown) {
			// Upstream only logs download failures; also tell the user, keeping the document on screen.
			console.error(failure);
			downloadFailedFor = source;
		} finally {
			downloading = false;
		}
	}
</script>

<div class={rootClass} data-dark={String(isDark)} data-testid="pdf-viewer">
	{#if showToolbar}
		<div role="toolbar" aria-label="PDF viewer toolbar" class="pdf-toolbar">
			<button
				type="button"
				class="pdf-button pdf-icon-button"
				class:pdf-pressed={sidebarOpen}
				aria-label="Pages sidebar"
				aria-pressed={sidebarOpen}
				data-active={sidebarOpen ? '' : undefined}
				disabled={!canNavigate}
				onclick={() => (sidebarOpen = !sidebarOpen)}
			>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
					<rect x="2.5" y="3.5" width="19" height="17" rx="3.5" />
					<path d="M9 3.5v17" />
				</svg>
			</button>
			<button
				type="button"
				class="pdf-button"
				aria-label="Previous page"
				disabled={!canNavigate || activePage <= 1}
				onclick={() => goToPage(activePage - 1)}
			>
				&#8249;
			</button>
			<span class="pdf-indicator" data-testid="pdf-page-indicator">
				Page
				{#if editingPage}
					<input
						{@attach focusOnMount}
						class="pdf-page-input"
						aria-label="Page number"
						inputmode="numeric"
						pattern="[0-9]*"
						value={pageDraft}
						oninput={(event) => applyPageDraft(event.currentTarget.value)}
						onblur={() => (editingPage = false)}
						onkeydown={(event) => {
							if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
						}}
					/>
				{:else}
					<button
						type="button"
						class="pdf-page-button"
						aria-label={`Current page ${numPages ? activePage : 1}. Edit page number`}
						disabled={!canNavigate}
						onclick={startPageEdit}
					>
						{numPages ? activePage : 1}
					</button>
				{/if}
				of {numPages || '–'}
			</span>
			<button
				type="button"
				class="pdf-button"
				aria-label="Next page"
				disabled={!canNavigate || activePage >= numPages}
				onclick={() => goToPage(activePage + 1)}
			>
				&#8250;
			</button>
			{#if showRotateControls}
				<span class="pdf-separator" aria-hidden="true"></span>
				<button
					type="button"
					class="pdf-button"
					aria-label="Rotate counterclockwise"
					disabled={!canNavigate}
					onclick={() => rotate(-1)}
				>
					&#10226;
				</button>
				<button
					type="button"
					class="pdf-button"
					aria-label="Rotate clockwise"
					disabled={!canNavigate}
					onclick={() => rotate(1)}
				>
					&#10227;
				</button>
			{/if}
			<span class="pdf-separator" aria-hidden="true"></span>
			<button
				type="button"
				class="pdf-button"
				aria-label="Zoom out"
				disabled={!canNavigate || zoom <= MIN_ZOOM}
				onclick={() => setZoom(zoomStepOut(zoom))}
			>
				&minus;
			</button>
			<span class="pdf-zoom">
				<select
					class="pdf-zoom-select"
					aria-label="Zoom level"
					value={zoomSelectValue(zoomLevel, zoom)}
					disabled={!canNavigate}
					onchange={(event) => setZoom(event.currentTarget.value)}
				>
					{#each ZOOM_MODES as mode (mode.value)}
						<option value={mode.value}>{mode.label}</option>
					{/each}
					{#each zoomSelectOptions(zoom) as option (option)}
						<option value={String(option)}>{formatZoomPercent(option)}</option>
					{/each}
				</select>
				<!-- Upstream's trigger always shows the current percentage, even in a fit mode. -->
				<span class="pdf-zoom-value" data-testid="pdf-zoom-label" aria-hidden="true">
					{formatZoomPercent(zoom)}
				</span>
			</span>
			<button
				type="button"
				class="pdf-button"
				aria-label="Zoom in"
				disabled={!canNavigate || zoom >= MAX_ZOOM}
				onclick={() => setZoom(zoomStepIn(zoom))}
			>
				+
			</button>
			<span class="pdf-separator" aria-hidden="true"></span>
			<span class="pdf-search">
				<button
					type="button"
					class="pdf-button pdf-icon-button"
					class:pdf-pressed={searchOpen}
					aria-label="Search text"
					aria-expanded={searchOpen}
					aria-controls={searchPanelId}
					disabled={!canNavigate}
					onclick={() => (searchOpen = !searchOpen)}
				>
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
						<circle cx="11" cy="11" r="6.5" />
						<path d="m16 16 4.5 4.5" />
					</svg>
				</button>
				{#if searchOpen}
					<div
						id={searchPanelId}
						class="pdf-search-panel"
						role="search"
						aria-label="Search text"
						data-testid={searchPanelId}
					>
						<input
							{@attach focusOnMount}
							class="pdf-search-input"
							type="search"
							placeholder="Search text"
							aria-label="Search text"
							value={searchDraft}
							oninput={(event) => handleSearchInput(event.currentTarget.value)}
							onkeydown={handleSearchKeyDown}
						/>
						<div class="pdf-search-row">
							<span class="pdf-search-status" role="status" data-testid="pdf-search-status">
								{searchLabel}
							</span>
							<span class="pdf-search-nav">
								<button
									type="button"
									class="pdf-button"
									aria-label="Previous result"
									disabled={searching || searchMatches.length === 0}
									onclick={() => navigateMatch(-1)}
								>
									&#8249;
								</button>
								<button
									type="button"
									class="pdf-button"
									aria-label="Next result"
									disabled={searching || searchMatches.length === 0}
									onclick={() => navigateMatch(1)}
								>
									&#8250;
								</button>
							</span>
						</div>
						<div class="pdf-search-actions">
							<button type="button" class="pdf-button" onclick={resetSearch}>Clear</button>
						</div>
					</div>
				{/if}
			</span>
			{#if toolbarActions}
				<span class="pdf-separator" aria-hidden="true"></span>
				{@render toolbarActions()}
			{/if}
			{#if showDownload || showUpload}
				<span class="pdf-separator" aria-hidden="true"></span>
			{/if}
			{#if showDownload}
				<button
					type="button"
					class="pdf-button"
					aria-label="Download PDF"
					disabled={!canNavigate || downloading}
					onclick={() => void download()}
				>
					{downloading ? 'Downloading…' : 'Download'}
				</button>
			{/if}
			{#if showUpload}
				<label class="pdf-button pdf-upload">
					Upload
					<input
						type="file"
						accept="application/pdf,.pdf"
						aria-label="Upload PDF"
						class="pdf-file-input"
						onchange={handleFileChange}
					/>
				</label>
			{/if}
		</div>
	{/if}

	{#if downloadFailedFor && downloadFailedFor === effectiveSrc}
		<div class="pdf-download-error" role="alert">Unable to download the PDF.</div>
	{/if}

	{#if status === 'loading'}
		<div class="pdf-state" role="status">Loading PDF…</div>
	{:else if status === 'password'}
		<div class="pdf-state pdf-error" role="alert">
			This PDF is password protected and cannot be previewed.
		</div>
	{:else if status === 'error'}
		<div class="pdf-state pdf-error" role="alert">
			{engineFailed ? 'Unable to load the PDF engine.' : 'Unable to load the PDF preview.'}
		</div>
	{:else if !effectiveSrc}
		<div class="pdf-state">
			<p class="pdf-state-title">Upload a PDF to preview</p>
			<p class="pdf-state-hint">Pass a PDF URL with the <code>src</code> prop or use the upload control.</p>
		</div>
	{:else}
		<div class="pdf-shell" style={`height: ${height}px;`} {@attach viewerShell.ref}>
		<DocumentViewerThumbnailSidebar inline={sidebarInline} open={sidebarOpen} {isDark}>
			{#if sidebarOpen}
				<PdfThumbnails
					{engine}
					sizes={baseSizes}
					rotations={pageRotations}
					{activePage}
					selected={selectedPages}
					onSelectPage={selectThumbnailPage}
				/>
			{/if}
		</DocumentViewerThumbnailSidebar>
		<div class="pdf-scroll-area" data-slot="pdf-viewer-scroll-area" bind:this={scrollArea}>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (Scrollable regions need a keyboard focus target.) -->
		<div
			class="pdf-viewport"
			data-slot="scroll-area-viewport"
			data-testid="pdf-viewport"
			role="group"
			aria-label="PDF pages"
			tabindex="0"
			style={`height: ${height}px;`}
		>
			<div
				class="pdf-spacer"
				style={`height: ${layout.totalHeight}px; width: ${layout.totalWidth}px;`}
			>
				{#each visiblePages as pageNumber (pageNumber)}
					{@const size = displaySizes[pageNumber - 1]}
					<div
						class="pdf-slot"
						style={`top: ${layout.tops[pageNumber - 1]}px; height: ${size?.height ?? 0}px;`}
					>
						<!-- Upstream's PagePointerProvider: pointer callbacks fire on the page box. -->
						<div
							class="pdf-page-pointer"
							role="presentation"
							data-pdf-viewer-page={pageNumber}
							style={`width: ${size?.width ?? 0}px; height: ${size?.height ?? 0}px;`}
							onpointerdown={(event) => onPagePointerDown?.(event, pageNumber)}
							onpointermove={(event) => onPagePointerMove?.(event, pageNumber)}
							onpointerup={(event) => onPagePointerUp?.(event, pageNumber)}
							onpointercancel={(event) => onPagePointerCancel?.(event, pageNumber)}
						>
							<PdfPage
								engine={engine}
								pageNumber={pageNumber}
								scale={zoom}
								rotation={pageRotations.get(pageNumber - 1) ?? 0}
								width={size?.width ?? 0}
								height={size?.height ?? 0}
								pageClass={pageClassName?.(pageNumber)}
								overlay={pageOverlay}
								highlights={highlightsByPage.get(pageNumber - 1)}
								visibleRect={visibleRect(pageNumber - 1)}
							/>
						</div>
					</div>
				{/each}
			</div>
		</div>
		</div>
		</div>
	{/if}
</div>

<style>
	.pdf-viewer {
		--pdf-bg: #ffffff;
		--pdf-fg: #171717;
		--pdf-muted: #525252;
		--pdf-border: #e5e5e5;
		--pdf-canvas-bg: #f5f5f5;
		--pdf-accent: rgb(0 0 0 / 6%);
		--pdf-ring: #3b82f6;
		display: flex;
		flex-direction: column;
		width: 100%;
		min-width: 0;
		overflow: hidden;
		background: var(--pdf-bg);
		color: var(--pdf-fg);
		border: 1px solid var(--pdf-border);
		border-radius: 0.75rem;
		font-family:
			system-ui,
			-apple-system,
			'Segoe UI',
			sans-serif;
		font-size: 13px;
	}

	.pdf-viewer.dark {
		--pdf-bg: #0a0a0a;
		--pdf-fg: #e5e5e5;
		--pdf-muted: #a3a3a3;
		--pdf-border: #262626;
		--pdf-canvas-bg: #171717;
		--pdf-accent: rgb(255 255 255 / 8%);
	}

	.pdf-toolbar {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--pdf-border);
		flex-wrap: wrap;
	}

	.pdf-button {
		flex: none;
		padding: 0.375rem 0.625rem;
		border: 1px solid var(--pdf-border);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-fg);
		font: inherit;
		cursor: pointer;
		line-height: 1.25;
	}

	.pdf-button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pdf-icon-button {
		display: inline-grid;
		place-items: center;
		padding: 0.3125rem;
	}

	.pdf-icon-button svg {
		width: 1rem;
		height: 1rem;
	}

	.pdf-pressed {
		background: var(--pdf-accent);
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pdf-ring) 40%, transparent);
	}

	.pdf-indicator {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		white-space: nowrap;
		color: var(--pdf-muted);
		font-size: 12px;
		padding: 0 0.25rem;
	}

	.pdf-page-button {
		min-width: 1.75rem;
		padding: 0.125rem 0.375rem;
		border: 0;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-fg);
		font: inherit;
		font-variant-numeric: tabular-nums;
		cursor: pointer;
	}

	.pdf-page-button:hover:not(:disabled) {
		background: var(--pdf-accent);
	}

	.pdf-page-input {
		box-sizing: border-box;
		width: 3.5rem;
		padding: 0.125rem 0.25rem;
		border: 1px solid var(--pdf-border);
		border-radius: 0.375rem;
		background: var(--pdf-bg);
		color: var(--pdf-fg);
		font: inherit;
		text-align: center;
	}

	.pdf-search {
		position: relative;
		display: inline-flex;
	}

	.pdf-search-panel {
		position: absolute;
		top: calc(100% + 0.375rem);
		right: 0;
		z-index: 40;
		display: grid;
		gap: 0.75rem;
		box-sizing: border-box;
		width: 18rem;
		padding: 0.75rem;
		border: 1px solid var(--pdf-border);
		border-radius: 0.5rem;
		background: var(--pdf-bg);
		box-shadow:
			0 10px 15px -3px rgb(0 0 0 / 0.1),
			0 4px 6px -4px rgb(0 0 0 / 0.1);
	}

	.pdf-search-input {
		box-sizing: border-box;
		width: 100%;
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--pdf-border);
		border-radius: 0.375rem;
		background: var(--pdf-bg);
		color: var(--pdf-fg);
		font: inherit;
	}

	.pdf-search-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.pdf-search-status {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 12px;
		color: var(--pdf-muted);
	}

	.pdf-search-nav {
		display: inline-flex;
		gap: 0.25rem;
	}

	.pdf-search-actions {
		display: flex;
		justify-content: flex-end;
	}

	.pdf-shell {
		position: relative;
		display: flex;
		min-height: 0;
		overflow: hidden;
	}

	.pdf-separator {
		width: 1px;
		align-self: stretch;
		margin: 0.125rem 0.25rem;
		background: var(--pdf-border);
	}

	.pdf-upload {
		cursor: pointer;
	}

	.pdf-file-input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
		overflow: hidden;
	}

	.pdf-zoom {
		position: relative;
		display: inline-flex;
	}

	/* The select keeps the native list; its own text is hidden under the percentage. */
	.pdf-zoom-select {
		width: 104px;
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--pdf-border);
		border-radius: 0.375rem;
		background: transparent;
		color: transparent;
		font: inherit;
		cursor: pointer;
	}

	.pdf-zoom-select:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pdf-zoom-select option {
		color: var(--pdf-fg);
		background: var(--pdf-bg);
	}

	.pdf-zoom-value {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		padding: 0 0.625rem;
		pointer-events: none;
		color: var(--pdf-fg);
	}

	.pdf-state {
		display: grid;
		place-items: center;
		align-content: center;
		gap: 0.25rem;
		min-height: 200px;
		padding: 1rem;
		text-align: center;
	}

	.pdf-state-title {
		margin: 0;
		font-weight: 600;
	}

	.pdf-state-hint {
		margin: 0;
		color: var(--pdf-muted);
	}

	.pdf-error {
		color: #b91c1c;
	}

	.dark .pdf-error {
		color: #f87171;
	}

	.pdf-download-error {
		padding: 0.375rem 0.75rem;
		border-bottom: 1px solid #fecaca;
		background: #fef2f2;
		color: #b91c1c;
		font-size: 12px;
	}

	.dark .pdf-download-error {
		border-bottom-color: #7f1d1d;
		background: #450a0a;
		color: #f87171;
	}

	.pdf-scroll-area {
		display: flex;
		flex: 1;
		min-width: 0;
	}

	.pdf-page-pointer {
		flex: none;
	}

	.pdf-viewport {
		flex: 1;
		min-width: 0;
		overflow: auto;
		background: var(--pdf-canvas-bg);
		/* Fit modes size pages from this width, so wide pages must not widen it. */
		contain: inline-size;
	}

	.pdf-spacer {
		position: relative;
		min-width: 100%;
	}

	.pdf-slot {
		position: absolute;
		left: 0;
		right: 0;
		display: flex;
		justify-content: center;
	}

	[data-testid="pdf-viewport"]:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: -2px;
	}
</style>
