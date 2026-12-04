<!--
	MIT License — Svelte 5 port of Extend UI pptx-viewer (PptxViewerPreview). Upstream: extend-hq/ui (MIT).
	Deliberate changes vs the React PptxViewerPreview ({ className, defaultThumbnailSidebarOpen,
	defaultZoom, fileName, initialSlide, showDownload, showToolbar, showUpload, src, toolbarActions }):
	- Also exported as the upstream name PptxViewerPreview; `className` is an alias of `class`.
	- Rendering goes through the pptx-browser engine wrapper (#lib/engines/pptx) instead
	  of @extend-ai/react-pptx, which is React-only. Slides are canvases, so slide text
	  cannot be selected or searched.
	- Zoom, the thumbnail sidebar and slide navigation follow upstream: defaultZoom takes a
	  percentage or fit-page, fit-width or automatic (resolved like react-pptx, with
	  100% as the slide's natural size); defaultThumbnailSidebarOpen opens the shared
	  DocumentViewerThumbnailSidebar; initialSlide (1-based) is scrolled to the top once loaded;
	  previous/next and the slide-number box scroll smoothly, thumbnails jump. The zoom
	  picker is a native select.
	- Upload and Download stay as toolbar buttons instead of upstream's actions menu.
	  Uploads accept .pptx only: the engine cannot read legacy .ppt.
	- The toolbar also shows the file name.
	- Port additions: height (slide area, px) and overscan (slides kept rendered beyond
	  each edge of the viewport). The earlier port additions slideHeight and slideWidth
	  are gone: the zoom sets the slide size, as upstream.
	- Dark mode is parent-controlled (isDark) per project contract; upstream follows the app
	  theme automatically. Like upstream it renders no theme switch, so onIsDarkChange is
	  accepted for contract parity and never called.
-->
<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { loadDeck, type PptxDeck } from '../../engines/pptx/index.js';
	import {
		DocumentViewerThumbnailSidebar,
		useElementWidth,
		useInlineThumbnailSidebar
	} from '../document-viewer-sidebar/index.js';
	import PptxSlide from './PptxSlide.svelte';
	import PptxThumbnails from './PptxThumbnails.svelte';
	import {
		anchoredScrollTop,
		centeredScrollTop,
		currentSlideAt,
		DEFAULT_ZOOM,
		initialSlideIndex,
		MAX_ZOOM,
		nextZoom,
		normalizeZoomLevel,
		parseSlideDraft,
		parseZoomValue,
		resolveZoom,
		slideListLayout,
		slideTop,
		slideWindow,
		VIEWPORT_PADDING_X,
		VIEWPORT_PADDING_Y,
		ZOOM_MODES,
		ZOOM_OPTIONS,
		zoomSelectOptions,
		zoomSelectValue,
		type PptxZoomLevel,
		type SlideListLayout
	} from './slide-layout.js';

	interface Props {
		/** Deck URL to fetch and render. Empty means the empty state. */
		src?: string;
		/** Display name shown in the toolbar. Defaults to the src basename. */
		fileName?: string;
		/** Show the toolbar. */
		showToolbar?: boolean;
		/** Show the download button. */
		showDownload?: boolean;
		/** Show the upload button. */
		showUpload?: boolean;
		/** Extra toolbar content, matching the upstream `toolbarActions` prop. */
		toolbarActions?: Snippet;
		/** Starting zoom: a percentage (100 is natural size) or 'fit-page', 'fit-width' or 'automatic'. */
		defaultZoom?: PptxZoomLevel;
		/** Open the thumbnail sidebar at first render. */
		defaultThumbnailSidebarOpen?: boolean;
		/** 1-based slide to show first. */
		initialSlide?: number;
		/** Height of the slide area in px (the toolbar is added on top). */
		height?: number;
		/** Slides kept rendered beyond each edge of the viewport. */
		overscan?: number;
		/** Parent-controlled dark mode flag. */
		isDark?: boolean;
		/** Accepted for contract parity; the viewer renders no theme switch, so it is never called. */
		onIsDarkChange?: (isDark: boolean) => void;
		class?: string;
		/** Alias of `class`, matching the upstream React prop. */
		className?: string;
	}

	let {
		src,
		fileName,
		showToolbar = true,
		showDownload = true,
		showUpload = true,
		toolbarActions,
		defaultZoom = DEFAULT_ZOOM,
		defaultThumbnailSidebarOpen = false,
		initialSlide = 1,
		height = 560,
		overscan = 1,
		isDark = false,
		class: classProp = '',
		className = ''
	}: Props = $props();

	const PPTX_UPLOAD_ACCEPT =
		'.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation';
	const THUMBNAIL_FOLLOW_DELAY_MS = 250;
	const INSTANT_NAVIGATION_TIMEOUT_MS = 250;
	const SMOOTH_NAVIGATION_TIMEOUT_MS = 1000;
	/** Within this distance of the top, the first slide is current (upstream). */
	const SCROLL_TOP_EPSILON_PX = 24;
	const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp', ' ', 'Spacebar']);

	type Status = 'empty' | 'loading' | 'ready' | 'error';

	// Starts loading; the effect below corrects to the empty state when no src is given.
	let status = $state<Status>('loading');
	// Raw state: the loaded deck is large and needs no deep reactivity.
	let deck = $state.raw<PptxDeck | null>(null);
	let error = $state('');
	// Like upstream, an upload applies only while `src` is unchanged; a new src wins.
	let upload = $state.raw<{ file: File; sourceUrl: string | undefined } | null>(null);
	const uploadedFile = $derived(upload && upload.sourceUrl === src ? upload.file : null);
	// Drop a stale upload for good so returning to its old src does not revive it.
	$effect(() => {
		if (upload && upload.sourceUrl !== src) upload = null;
	});
	const sourceKey = $derived(
		uploadedFile
			? `upload:${uploadedFile.name}-${uploadedFile.size}-${uploadedFile.lastModified}`
			: (src ?? '')
	);
	const hasPresentation = $derived(Boolean(src || uploadedFile));
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let preparingDownload = $state(false);
	/** The last download failure and the deck it was for; a new deck hides it. */
	let downloadFailure = $state<{ source: unknown; message: string } | null>(null);
	const downloadError = $derived(downloadFailure && downloadFailure.source === (uploadedFile ?? src) ? downloadFailure.message : '');

	let sidebarOpen = $state(untrack(() => defaultThumbnailSidebarOpen));
	// Mounted the first time it opens, then kept so it slides closed with its thumbnails.
	let sidebarMounted = $state(untrack(() => defaultThumbnailSidebarOpen));
	const sidebarVisible = $derived(sidebarOpen && hasPresentation);
	$effect(() => {
		if (sidebarVisible) sidebarMounted = true;
	});
	const viewerShell = useElementWidth<HTMLDivElement>();
	const sidebarInline = $derived(useInlineThumbnailSidebar(viewerShell.width));

	// Writable deriveds: the toolbar, scrolling and thumbnails set them, and a new
	// source (or a new defaultZoom / initialSlide) resets them, as upstream.
	let zoomLevel = $derived.by<PptxZoomLevel>(() => {
		void sourceKey;
		return normalizeZoomLevel(defaultZoom);
	});
	let activeSlideIndex = $derived.by(() => {
		void sourceKey;
		return initialSlideIndex(initialSlide);
	});
	let sidebarActiveSlideIndex = $state(untrack(() => activeSlideIndex));
	let editingSlide = $state(false);
	let slideDraft = $state('');

	let viewport = $state<HTMLDivElement | null>(null);
	let viewportClientWidth = $state(0);
	let viewportClientHeight = $state(0);
	let scrollTop = $state(0);

	/** A toolbar or thumbnail jump in flight: its target stays current until the scroll lands. */
	let pendingNavigation: { target: number; sawIntermediate: boolean; timeoutId: number } | null =
		null;
	/** Layout the scroll position was last anchored to, for keeping the place on zoom. */
	let anchorLayout: SlideListLayout | null = null;

	const slideCount = $derived(deck?.slideCount ?? 0);
	const slideSize = $derived(deck?.slideSize ?? { width: 960, height: 540 });
	const resolvedZoom = $derived(
		resolveZoom(
			zoomLevel,
			{
				width: viewportClientWidth > 0 ? Math.max(1, viewportClientWidth - VIEWPORT_PADDING_X * 2) : 0,
				height: viewportClientHeight > 0 ? Math.max(1, viewportClientHeight - VIEWPORT_PADDING_Y * 2) : 0
			},
			slideSize
		)
	);
	const layout = $derived(slideListLayout(slideCount, slideSize, resolvedZoom));
	const rendered = $derived(slideWindow(layout, slideCount, scrollTop, viewportClientHeight || height, overscan));
	const controlsDisabled = $derived(!hasPresentation || status !== 'ready');
	const displaySlide = $derived(slideCount ? activeSlideIndex + 1 : 1);
	const displayName = $derived(
		uploadedFile?.name ??
			(fileName?.trim() ? fileName : src ? basename(src) : 'presentation.pptx')
	);
	const rootClass = $derived(
		['pptx-viewer', isDark && 'dark', classProp, className].filter(Boolean).join(' ')
	);

	function basename(url: string): string {
		const raw = (url.split('?')[0] ?? '').split('/').pop() ?? '';
		if (!raw) return 'presentation.pptx';
		try {
			return decodeURIComponent(raw);
		} catch {
			return raw;
		}
	}

	function cancelPendingNavigation(): void {
		if (!pendingNavigation) return;
		window.clearTimeout(pendingNavigation.timeoutId);
		pendingNavigation = null;
	}

	// Client-only loading: $effect never runs on the server, and loadDeck
	// dynamic-imports the browser engine, so SSR renders the loading state.
	$effect(() => {
		const url = src;
		const file = uploadedFile;
		untrack(() => {
			cancelPendingNavigation();
			anchorLayout = null;
			editingSlide = false;
			scrollTop = 0;
		});
		if (!url && !file) {
			status = 'empty';
			error = '';
			deck = null;
			return;
		}
		let cancelled = false;
		let loaded: PptxDeck | null = null;
		status = 'loading';
		error = '';
		deck = null;
		(async () => {
			try {
				let bytes: ArrayBuffer;
				if (file) {
					bytes = await file.arrayBuffer();
				} else {
					const response = await fetch(url as string);
					if (!response.ok) {
						throw new Error(`Failed to load presentation (${response.status})`);
					}
					bytes = await response.arrayBuffer();
				}
				if (cancelled) return;
				loaded = await loadDeck(new Uint8Array(bytes));
				if (cancelled) {
					loaded.destroy();
					return;
				}
				deck = loaded;
				const count = loaded.slideCount;
				activeSlideIndex = Math.min(activeSlideIndex, Math.max(0, count - 1));
				status = 'ready';
			} catch (failure: unknown) {
				if (cancelled) return;
				error = failure instanceof Error ? failure.message : 'Could not load presentation.';
				status = 'error';
			}
		})();
		return () => {
			cancelled = true;
			loaded?.destroy();
		};
	});

	// The thumbnail sidebar follows the current slide after a short pause, as upstream.
	$effect(() => {
		const index = activeSlideIndex;
		const timeoutId = window.setTimeout(() => {
			sidebarActiveSlideIndex = index;
		}, THUMBNAIL_FOLLOW_DELAY_MS);
		return () => window.clearTimeout(timeoutId);
	});

	// Cancel a pending jump when the viewer goes away.
	$effect(() => () => cancelPendingNavigation());

	function measureViewport(element: HTMLDivElement): void {
		viewportClientWidth = element.clientWidth;
		viewportClientHeight = element.clientHeight;
	}

	const observeViewport: Attachment<HTMLDivElement> = (element) => {
		measureViewport(element);
		if (typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => measureViewport(element));
		observer.observe(element);
		return () => observer.disconnect();
	};

	// Keep the place when the zoom (or a fit zoom's viewport) changes, as upstream:
	// the current slide stays where it was on screen.
	$effect(() => {
		const next = layout;
		const count = slideCount;
		const element = viewport;
		untrack(() => {
			const previous = anchorLayout;
			anchorLayout = next;
			if (!element || !previous || count === 0) return;
			if (previous.stride === next.stride && previous.slideWidth === next.slideWidth) return;
			const anchor = Math.min(Math.max(0, activeSlideIndex), count - 1);
			const top = anchoredScrollTop(previous, next, anchor, element.scrollTop);
			const centerX = element.scrollLeft + element.clientWidth / 2;
			const ratioX = previous.contentWidth > 0 ? centerX / previous.contentWidth : 0.5;
			element.scrollTop = top;
			element.scrollLeft = Math.max(0, ratioX * next.contentWidth - element.clientWidth / 2);
			scrollTop = element.scrollTop;
		});
	});

	/** Deck whose initial slide has been shown; a later initialSlide change navigates instead. */
	let initialShownFor: PptxDeck | null = null;

	// Show the initial slide once the deck is on screen, as upstream: a slide past
	// the first is scrolled to the top of the viewport. A later initialSlide change
	// jumps to it, centered.
	$effect(() => {
		const element = viewport;
		const readyDeck = deck;
		if (status !== 'ready' || !element || !readyDeck) return;
		const index = initialSlideIndex(initialSlide, slideCount);
		untrack(() => {
			measureViewport(element);
			const firstShow = initialShownFor !== readyDeck;
			initialShownFor = readyDeck;
			// Wait for the measured zoom's slide list before scrolling into it.
			void tick().then(() => {
				if (viewport !== element || deck !== readyDeck) return;
				if (!firstShow) {
					// The reset above already made it current; scroll to it anyway.
					navigateToSlide(index, 'instant', true);
					return;
				}
				activeSlideIndex = index;
				if (index > 0) scrollViewportTo(slideTop(layout, index), 'instant');
			});
		});
	});

	function prefersReducedMotion(): boolean {
		return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	}

	function scrollViewportTo(top: number, behavior: ScrollBehavior): void {
		const element = viewport;
		if (!element) return;
		if (behavior === 'smooth' && typeof element.scrollTo === 'function') {
			element.scrollTo({ top, behavior: 'smooth' });
			return;
		}
		element.scrollTop = top;
		scrollTop = element.scrollTop;
	}

	/** Jump to a slide, centered, as upstream: the target is current until the scroll gets there. */
	function navigateToSlide(index: number, behavior: ScrollBehavior, force = false): void {
		if (slideCount === 0) return;
		const target = Math.min(Math.max(0, Math.round(index)), slideCount - 1);
		// Like react-pptx's goToSlide, the current slide does not scroll.
		if (!force && target === activeSlideIndex && !pendingNavigation) return;
		const resolvedBehavior = behavior === 'smooth' && prefersReducedMotion() ? 'instant' : behavior;
		cancelPendingNavigation();
		const timeoutId = window.setTimeout(
			() => {
				if (pendingNavigation?.target !== target) return;
				pendingNavigation = null;
				activeSlideIndex = target;
			},
			resolvedBehavior === 'smooth' ? SMOOTH_NAVIGATION_TIMEOUT_MS : INSTANT_NAVIGATION_TIMEOUT_MS
		);
		pendingNavigation = { target, sawIntermediate: false, timeoutId };
		activeSlideIndex = target;
		scrollViewportTo(centeredScrollTop(layout, target, viewportClientHeight), resolvedBehavior);
	}

	function syncFirstSlideAtTop(element: HTMLDivElement): boolean {
		if (element.scrollTop > SCROLL_TOP_EPSILON_PX) return false;
		activeSlideIndex = 0;
		return true;
	}

	function handleScroll(event: Event): void {
		const element = event.currentTarget as HTMLDivElement;
		scrollTop = element.scrollTop;
		const current = currentSlideAt(layout, slideCount, element.scrollTop, element.clientHeight);
		const pending = pendingNavigation;
		if (pending) {
			if (current !== pending.target) {
				pending.sawIntermediate = true;
				return;
			}
			// A smooth scroll reports the target before it moves: wait until it has
			// passed another slide and arrived.
			if (!pending.sawIntermediate) return;
			cancelPendingNavigation();
		}
		if (syncFirstSlideAtTop(element)) return;
		activeSlideIndex = current;
	}

	/** Wheel, touch, pointer or scroll keys take over from a jump in flight, as upstream. */
	function handleUserScrollIntent(event: Event): void {
		const element = event.currentTarget as HTMLDivElement;
		if (pendingNavigation) {
			if (typeof element.scrollTo === 'function') {
				element.scrollTo({ top: element.scrollTop, left: element.scrollLeft, behavior: 'instant' });
			}
			cancelPendingNavigation();
		}
		syncFirstSlideAtTop(element);
	}

	function setZoom(level: PptxZoomLevel): void {
		zoomLevel = normalizeZoomLevel(level);
	}

	function startSlideEdit(): void {
		slideDraft = String(displaySlide);
		editingSlide = true;
	}

	function applySlideDraft(value: string): void {
		slideDraft = value;
		const index = parseSlideDraft(value, slideCount);
		if (index !== null) navigateToSlide(index, 'smooth');
	}

	const focusOnMount: Attachment<HTMLInputElement> = (element) => {
		element.focus();
		element.select();
	};

	function ensurePresentationExtension(name: string): string {
		const lower = name.toLowerCase();
		return lower.endsWith('.pptx') || lower.endsWith('.ppt') ? name : `${name}.pptx`;
	}

	function handleUpload(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0] ?? null;
		input.value = '';
		if (file) upload = { file, sourceUrl: src };
	}

	function downloadBlob(blob: Blob, name: string): void {
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = name;
		anchor.rel = 'noopener';
		document.body.append(anchor);
		anchor.click();
		anchor.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
	}

	// Like upstream: a URL source is fetched and saved as a blob so the name holds cross-origin.
	async function handleDownload(): Promise<void> {
		const name = ensurePresentationExtension(displayName);
		if (uploadedFile) {
			downloadBlob(uploadedFile, name);
			return;
		}
		if (!src || preparingDownload) return;
		preparingDownload = true;
		downloadFailure = null;
		const source = src;
		try {
			const response = await fetch(source);
			if (!response.ok) throw new Error(`Failed to download presentation (${response.status})`);
			downloadBlob(await response.blob(), name);
		} catch (failure) {
			console.error(failure);
			downloadFailure = { source, message: failure instanceof Error ? failure.message : 'Failed to download presentation' };
		} finally {
			preparingDownload = false;
		}
	}
</script>

<div class={rootClass} data-dark={String(isDark)} data-testid="pptx-viewer">
	<!-- Always mounted, like upstream: the empty-state button uses it even when showUpload is off. -->
	<input
		type="file"
		data-testid="pptx-file-input"
		accept={PPTX_UPLOAD_ACCEPT}
		hidden
		bind:this={fileInputEl}
		onchange={handleUpload}
	/>
	{#if showToolbar}
		<div class="pptx-toolbar" role="toolbar" aria-label="PowerPoint viewer toolbar" data-testid="pptx-toolbar">
			<div class="pptx-toolbar-group">
				<button
					type="button"
					class="pptx-button pptx-icon-button"
					class:pptx-pressed={sidebarOpen}
					aria-label="Toggle thumbnails"
					aria-pressed={sidebarOpen}
					title="Toggle thumbnails"
					disabled={controlsDisabled}
					onclick={() => (sidebarOpen = !sidebarOpen)}
				>
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
						<rect x="2.5" y="3.5" width="19" height="17" rx="3.5" />
						<path d="M9 3.5v17" />
					</svg>
				</button>
				<span class="pptx-separator" aria-hidden="true"></span>
				<button
					type="button"
					class="pptx-button pptx-icon-button"
					aria-label="Previous slide"
					title="Previous slide"
					disabled={controlsDisabled || activeSlideIndex <= 0}
					onclick={() => navigateToSlide(activeSlideIndex - 1, 'smooth')}
				>
					&#8249;
				</button>
				<span class="pptx-indicator" data-testid="pptx-slide-indicator">
					Slide
					{#if editingSlide}
						<input
							{@attach focusOnMount}
							class="pptx-slide-input"
							aria-label="Slide number"
							inputmode="numeric"
							pattern="[0-9]*"
							value={slideDraft}
							oninput={(event) => applySlideDraft(event.currentTarget.value)}
							onblur={() => (editingSlide = false)}
							onkeydown={(event) => {
								if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
							}}
						/>
					{:else}
						<button
							type="button"
							class="pptx-slide-button"
							aria-label={`Current slide ${displaySlide}. Edit slide number`}
							disabled={controlsDisabled || !slideCount}
							onclick={startSlideEdit}
						>
							{displaySlide}
						</button>
					{/if}
					of <span data-testid={slideCount ? 'slide-count' : undefined}>{slideCount || '-'}</span>
				</span>
				<button
					type="button"
					class="pptx-button pptx-icon-button"
					aria-label="Next slide"
					title="Next slide"
					disabled={controlsDisabled || activeSlideIndex >= slideCount - 1}
					onclick={() => navigateToSlide(activeSlideIndex + 1, 'smooth')}
				>
					&#8250;
				</button>
			</div>
			<span class="pptx-name" data-testid="presentation-name">{displayName}</span>
			<div class="pptx-toolbar-group pptx-toolbar-end">
				<button
					type="button"
					class="pptx-button pptx-icon-button"
					aria-label="Zoom out"
					title="Zoom out"
					disabled={controlsDisabled || resolvedZoom <= ZOOM_OPTIONS[0]}
					onclick={() => setZoom(nextZoom(resolvedZoom, -1))}
				>
					&minus;
				</button>
				<span class="pptx-zoom">
					<select
						class="pptx-zoom-select"
						aria-label="Zoom level"
						value={zoomSelectValue(zoomLevel)}
						disabled={controlsDisabled}
						onchange={(event) => setZoom(parseZoomValue(event.currentTarget.value))}
					>
						{#each ZOOM_MODES as mode (mode.value)}
							<option value={mode.value}>{mode.label}</option>
						{/each}
						{#each zoomSelectOptions(resolvedZoom) as option (option)}
							<option value={String(option)}>{option}%</option>
						{/each}
					</select>
					<!-- Upstream's trigger always shows the current percentage, even in a fit mode. -->
					<span class="pptx-zoom-value" data-testid="pptx-zoom-label" aria-hidden="true">
						{Math.round(resolvedZoom)}%
					</span>
				</span>
				<button
					type="button"
					class="pptx-button pptx-icon-button"
					aria-label="Zoom in"
					title="Zoom in"
					disabled={controlsDisabled || resolvedZoom >= MAX_ZOOM}
					onclick={() => setZoom(nextZoom(resolvedZoom, 1))}
				>
					+
				</button>
				{#if toolbarActions}
					<span class="pptx-separator" aria-hidden="true"></span>
					{@render toolbarActions()}
				{/if}
				{#if showUpload || showDownload}
					<span class="pptx-separator" aria-hidden="true"></span>
				{/if}
				{#if showUpload}
					<button type="button" class="pptx-button" onclick={() => fileInputEl?.click()}>
						Upload
					</button>
				{/if}
				{#if showDownload}
					<button
						type="button"
						class="pptx-button"
						disabled={!hasPresentation || controlsDisabled || preparingDownload}
						onclick={handleDownload}
					>
						Download
					</button>
				{/if}
			</div>
		</div>
	{/if}
	{#if downloadError}
		<div class="pptx-download-error pptx-error" role="alert" data-testid="pptx-download-error">
			{downloadError}
		</div>
	{/if}

	<div class="pptx-shell" style:height={`${height}px`} {@attach viewerShell.ref}>
		<DocumentViewerThumbnailSidebar inline={sidebarInline} open={sidebarVisible} {isDark}>
			{#if sidebarMounted && hasPresentation}
				<PptxThumbnails
					{deck}
					{slideCount}
					activeSlideIndex={sidebarActiveSlideIndex}
					displayFileName={displayName}
					isLoading={status === 'loading'}
					open={sidebarVisible}
					{isDark}
					onSelectSlide={(index) => navigateToSlide(index, 'instant')}
				/>
			{/if}
		</DocumentViewerThumbnailSidebar>

		{#if status === 'empty'}
			<div class="pptx-state">
				<p class="pptx-state-title">Upload a PowerPoint presentation to preview</p>
				<p class="pptx-state-hint">
					Pass a PPTX URL with the <code>src</code> prop or upload a PPTX file.
				</p>
				<button type="button" class="pptx-button" onclick={() => fileInputEl?.click()}>
					Upload PowerPoint
				</button>
			</div>
		{:else if status === 'loading'}
			<div class="pptx-state" role="status">Loading presentation…</div>
		{:else if status === 'error'}
			<div class="pptx-state" role="alert">
				<p class="pptx-state-title pptx-error">Unable to display PowerPoint</p>
				<p class="pptx-state-hint">{error}</p>
			</div>
		{:else if slideCount === 0}
			<div class="pptx-state">
				<p class="pptx-state-hint">This presentation has no slides.</p>
			</div>
		{:else if deck !== null}
			{@const readyDeck = deck}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A scrollable region needs a keyboard focus target; the listeners only notice manual scrolling, which stops a jump in flight.) -->
			<div
				bind:this={viewport}
				{@attach observeViewport}
				class="pptx-viewport"
				role="group"
				aria-label="PowerPoint presentation"
				tabindex="0"
				data-testid="pptx-viewport"
				data-zoom={Math.round(resolvedZoom * 100) / 100}
				onscroll={handleScroll}
				onwheel={handleUserScrollIntent}
				ontouchstart={handleUserScrollIntent}
				onpointerdown={handleUserScrollIntent}
				onkeydown={(event) => {
					if (SCROLL_KEYS.has(event.key)) handleUserScrollIntent(event);
				}}
			>
				<div
					class="pptx-spacer"
					style:height={`${layout.contentHeight}px`}
					style:width={`max(100%, ${layout.contentWidth}px)`}
				>
					{#each { length: rendered.end - rendered.start } as _, offset (rendered.start + offset)}
						{@const index = rendered.start + offset}
						<div
							class="pptx-slide-slot"
							style:top={`${slideTop(layout, index)}px`}
							style:left={`calc(50% - ${layout.slideWidth / 2}px)`}
						>
							<PptxSlide
								deck={readyDeck}
								{index}
								{slideCount}
								width={layout.slideWidth}
								height={layout.slideHeight}
							/>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.pptx-viewer {
		--pptx-bg: #ffffff;
		--pptx-fg: #171717;
		--pptx-muted: #525252;
		--pptx-border: #e5e5e5;
		--pptx-accent: rgb(0 0 0 / 6%);
		--pptx-ring: #3b82f6;
		--pptx-stage: #f5f5f5;
		--pptx-slide-ring: rgb(0 0 0 / 8%);
		display: flex;
		flex-direction: column;
		width: 100%;
		overflow: hidden;
		background: var(--pptx-bg);
		color: var(--pptx-fg);
		border: 1px solid var(--pptx-border);
		border-radius: 0.75rem;
		font-family:
			system-ui,
			-apple-system,
			'Segoe UI',
			sans-serif;
		font-size: 13px;
	}

	.pptx-viewer.dark {
		--pptx-bg: #0a0a0a;
		--pptx-fg: #e5e5e5;
		--pptx-muted: #a3a3a3;
		--pptx-border: #262626;
		--pptx-accent: rgb(255 255 255 / 8%);
		--pptx-stage: #171717;
		--pptx-slide-ring: rgb(255 255 255 / 12%);
	}

	.pptx-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		min-height: 3rem;
		padding: 0.5rem 0.75rem;
		box-sizing: border-box;
		border-bottom: 1px solid var(--pptx-border);
	}

	.pptx-toolbar-group {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.25rem;
	}

	.pptx-toolbar-end {
		margin-left: auto;
	}

	.pptx-name {
		flex: 1 1 6rem;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}

	.pptx-button {
		flex: none;
		padding: 0.375rem 0.625rem;
		border: 1px solid var(--pptx-border);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pptx-fg);
		font: inherit;
		cursor: pointer;
	}

	.pptx-icon-button {
		display: inline-grid;
		place-items: center;
		min-width: 2rem;
		min-height: 2rem;
		padding: 0.3125rem;
		border-color: transparent;
		font-size: 16px;
		line-height: 1;
	}

	.pptx-icon-button svg {
		width: 1rem;
		height: 1rem;
	}

	.pptx-button:hover:not(:disabled) {
		background: var(--pptx-accent);
	}

	.pptx-button:focus-visible,
	.pptx-slide-button:focus-visible,
	.pptx-zoom-select:focus-visible,
	.pptx-viewport:focus-visible {
		outline: 2px solid var(--pptx-ring);
		outline-offset: 1px;
	}

	.pptx-button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pptx-pressed {
		background: var(--pptx-accent);
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pptx-ring) 40%, transparent);
	}

	.pptx-separator {
		width: 1px;
		height: 1rem;
		margin: 0 0.25rem;
		background: var(--pptx-border);
	}

	.pptx-indicator {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}

	.pptx-slide-button {
		min-width: 1.75rem;
		padding: 0.125rem 0.375rem;
		border: 0;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pptx-fg);
		font: inherit;
		font-variant-numeric: tabular-nums;
		cursor: pointer;
	}

	.pptx-slide-button:hover:not(:disabled) {
		background: var(--pptx-accent);
	}

	.pptx-slide-button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pptx-slide-input {
		box-sizing: border-box;
		width: 3.5rem;
		padding: 0.125rem 0.25rem;
		border: 1px solid var(--pptx-border);
		border-radius: 0.375rem;
		background: var(--pptx-bg);
		color: var(--pptx-fg);
		font: inherit;
		text-align: center;
	}

	.pptx-zoom {
		position: relative;
		display: inline-flex;
	}

	/* The select keeps the native list; its own text is hidden under the percentage. */
	.pptx-zoom-select {
		width: 104px;
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--pptx-border);
		border-radius: 0.375rem;
		background: transparent;
		color: transparent;
		font: inherit;
		cursor: pointer;
	}

	.pptx-zoom-select:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pptx-zoom-select option {
		color: var(--pptx-fg);
		background: var(--pptx-bg);
	}

	.pptx-zoom-value {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		padding: 0 0.625rem;
		pointer-events: none;
		color: var(--pptx-fg);
		font-variant-numeric: tabular-nums;
	}

	.pptx-zoom-select:disabled + .pptx-zoom-value {
		opacity: 0.45;
	}

	.pptx-shell {
		position: relative;
		display: flex;
		min-height: 0;
		overflow: hidden;
		background: var(--pptx-stage);
	}

	.pptx-viewport {
		position: relative;
		flex: 1 1 auto;
		min-width: 0;
		overflow: auto;
		overflow-anchor: none;
		scrollbar-gutter: stable;
		outline: none;
	}

	.pptx-spacer {
		position: relative;
	}

	.pptx-slide-slot {
		position: absolute;
		contain: layout paint style;
	}

	.pptx-state {
		display: grid;
		flex: 1 1 auto;
		place-items: center;
		align-content: center;
		gap: 0.25rem;
		min-height: 200px;
		padding: 1rem;
		text-align: center;
	}

	.pptx-state-title {
		margin: 0;
		font-weight: 600;
	}

	.pptx-state-hint {
		margin: 0;
		color: var(--pptx-muted);
	}

	.pptx-error {
		color: #b91c1c;
	}

	.pptx-download-error {
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--pptx-border);
	}

	.dark .pptx-error {
		color: #f87171;
	}
</style>
