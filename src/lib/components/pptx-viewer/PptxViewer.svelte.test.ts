// MIT License — Svelte 5 port of Extend UI pptx-viewer. Upstream: extend-hq/ui (MIT).
// Component tests: run in the Vitest client (jsdom) project. The engine is
// mocked because jsdom has no canvas 2D context; real rendering is covered by
// tests/pptx-viewer.e2e.ts against the sample and deck fixtures. jsdom measures
// no layout, so the viewport is 0x0 here and fit zoom modes resolve to 100%.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import PptxViewer from './PptxViewer.svelte';
import { PptxViewerPreview, type PptxViewerPreviewProps } from './index.js';

const { mockLoadDeck } = vi.hoisted(() => ({ mockLoadDeck: vi.fn() }));

vi.mock('../../engines/pptx/index.js', () => ({
	loadDeck: mockLoadDeck,
	DEFAULT_RENDER_WIDTH: 1280
}));

interface FakeDeck {
	slideCount: number;
	slideSize: { width: number; height: number };
	renderSlide: ReturnType<typeof vi.fn>;
	destroy: ReturnType<typeof vi.fn>;
}

function fakeDeck(slideCount: number): FakeDeck {
	return {
		slideCount,
		slideSize: { width: 960, height: 540 },
		renderSlide: vi.fn(async (_index: number, canvas: HTMLCanvasElement) => {
			canvas.setAttribute('data-rendered-slide', String(_index));
		}),
		destroy: vi.fn()
	};
}

function stubFetchOk(): ReturnType<typeof vi.fn> {
	const fetchMock = vi.fn(async () => ({
		ok: true,
		status: 200,
		arrayBuffer: async () => new ArrayBuffer(8)
	}));
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

function slideCanvases(container: HTMLElement): NodeListOf<HTMLCanvasElement> {
	return container.querySelectorAll('[data-testid="pptx-viewport"] canvas[data-testid="slide-canvas"]');
}

function currentSlideButton(): HTMLElement {
	return screen.getByRole('button', { name: /^Current slide \d+\. Edit slide number$/ });
}

function slideFigure(index: number): HTMLElement {
	return screen.getByRole('figure', { name: `Slide ${index + 1} of ${slideCountOnScreen()}` });
}

/** jsdom has no `inert`, so Svelte sets it as a plain property rather than the attribute. */
function isInert(element: HTMLElement): boolean {
	return element.hasAttribute('inert') || (element as HTMLElement & { inert?: boolean }).inert === true;
}

function slideCountOnScreen(): string {
	return screen.getByTestId('slide-count').textContent ?? '';
}

beforeEach(() => {
	mockLoadDeck.mockReset();
	mockLoadDeck.mockResolvedValue(fakeDeck(2));
	stubFetchOk();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('PptxViewer', () => {
	it('shows a loading state while the deck loads, then the slide count', async () => {
		let resolveDeck!: (deck: FakeDeck) => void;
		mockLoadDeck.mockReturnValueOnce(
			new Promise<FakeDeck>((resolve) => {
				resolveDeck = resolve;
			})
		);
		render(PptxViewer, { src: '/sample.pptx' });

		expect(screen.getByRole('status')).toHaveTextContent('Loading presentation');
		resolveDeck(fakeDeck(2));

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		expect(screen.queryByRole('status')).not.toBeInTheDocument();
	});

	it('renders one canvas per slide once loaded', async () => {
		const deck = fakeDeck(2);
		mockLoadDeck.mockResolvedValueOnce(deck);
		const { container } = render(PptxViewer, { src: '/sample.pptx' });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		expect(slideCanvases(container)).toHaveLength(2);
		expect(deck.renderSlide).toHaveBeenCalledTimes(2);
		expect(deck.renderSlide).toHaveBeenCalledWith(
			0,
			expect.any(HTMLCanvasElement),
			expect.any(Number)
		);
		expect(deck.renderSlide).toHaveBeenCalledWith(
			1,
			expect.any(HTMLCanvasElement),
			expect.any(Number)
		);
	});

	it('virtualizes a large deck instead of rendering every slide', async () => {
		mockLoadDeck.mockResolvedValueOnce(fakeDeck(100));
		const { container } = render(PptxViewer, { src: '/sample.pptx', height: 200, overscan: 1 });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('100');

		const rendered = slideCanvases(container).length;
		expect(rendered).toBeGreaterThan(0);
		expect(rendered).toBeLessThan(10);
		expect(container.querySelector('canvas[data-slide-index="99"]')).not.toBeInTheDocument();

		// At 100% the 960x540 slides sit 24 px apart below a 24 px top padding.
		const viewport = screen.getByTestId('pptx-viewport');
		expect(viewport).toHaveAttribute('data-zoom', '100');
		viewport.scrollTop = 24 + 99 * (540 + 24);
		await fireEvent.scroll(viewport);

		expect(await screen.findByText('Slide 100 of 100')).toBeInTheDocument();
		expect(container.querySelector('canvas[data-slide-index="99"]')).toBeInTheDocument();
		expect(currentSlideButton()).toHaveTextContent('100');
	});

	it('steps through slides with the previous and next buttons', async () => {
		mockLoadDeck.mockResolvedValueOnce(fakeDeck(5));
		render(PptxViewer, { src: '/sample.pptx' });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('5');
		const previous = screen.getByRole('button', { name: 'Previous slide' });
		const next = screen.getByRole('button', { name: 'Next slide' });
		expect(currentSlideButton()).toHaveTextContent('1');
		expect(previous).toBeDisabled();

		await fireEvent.click(next);
		expect(currentSlideButton()).toHaveTextContent('2');
		expect(previous).toBeEnabled();
		expect(screen.getByTestId('pptx-viewport').scrollTop).toBeGreaterThan(0);

		await fireEvent.click(next);
		await fireEvent.click(next);
		await fireEvent.click(next);
		expect(currentSlideButton()).toHaveTextContent('5');
		expect(next).toBeDisabled();

		await fireEvent.click(previous);
		expect(currentSlideButton()).toHaveTextContent('4');
	});

	it('jumps to a slide typed into the slide number field', async () => {
		mockLoadDeck.mockResolvedValueOnce(fakeDeck(12));
		render(PptxViewer, { src: '/sample.pptx' });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('12');
		await fireEvent.click(currentSlideButton());
		const input = screen.getByRole('textbox', { name: 'Slide number' });
		expect(input).toHaveFocus();
		expect(input).toHaveValue('1');

		await fireEvent.input(input, { target: { value: '7' } });
		await fireEvent.keyDown(input, { key: 'Enter' });

		expect(screen.queryByRole('textbox', { name: 'Slide number' })).not.toBeInTheDocument();
		expect(currentSlideButton()).toHaveTextContent('7');
		expect(screen.getByText('Slide 7 of 12')).toBeInTheDocument();
	});

	it('clamps an out-of-range slide number to the last slide', async () => {
		mockLoadDeck.mockResolvedValueOnce(fakeDeck(3));
		render(PptxViewer, { src: '/sample.pptx' });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('3');
		await fireEvent.click(currentSlideButton());
		const input = screen.getByRole('textbox', { name: 'Slide number' });
		await fireEvent.input(input, { target: { value: '99' } });
		await fireEvent.blur(input);

		expect(currentSlideButton()).toHaveTextContent('3');
	});

	it('zooms in and out through the upstream zoom steps', async () => {
		render(PptxViewer, { src: '/sample.pptx' });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		const viewport = screen.getByTestId('pptx-viewport');
		expect(screen.getByTestId('pptx-zoom-label')).toHaveTextContent('100%');
		expect(slideFigure(0)).toHaveStyle({ width: '960px', height: '540px' });

		await fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
		expect(screen.getByTestId('pptx-zoom-label')).toHaveTextContent('125%');
		expect(viewport).toHaveAttribute('data-zoom', '125');
		expect(slideFigure(0)).toHaveStyle({ width: '1200px', height: '675px' });

		await fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
		expect(screen.getByTestId('pptx-zoom-label')).toHaveTextContent('75%');
		expect(slideFigure(0)).toHaveStyle({ width: '720px', height: '405px' });
	});

	it('picks a zoom level or fit mode from the zoom menu', async () => {
		render(PptxViewer, { src: '/sample.pptx' });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		const select = screen.getByRole('combobox', { name: 'Zoom level' }) as HTMLSelectElement;
		expect(Array.from(select.options, (option) => option.textContent)).toEqual([
			'Fit page',
			'Fit width',
			'Automatic',
			'25%',
			'50%',
			'75%',
			'100%',
			'125%',
			'150%',
			'175%',
			'200%',
			'300%',
			'400%'
		]);

		await fireEvent.change(select, { target: { value: '50' } });
		expect(screen.getByTestId('pptx-zoom-label')).toHaveTextContent('50%');
		expect(slideFigure(0)).toHaveStyle({ width: '480px' });

		// jsdom measures no viewport, so a fit mode falls back to the slide's own size.
		await fireEvent.change(select, { target: { value: 'fit-width' } });
		expect(select).toHaveValue('fit-width');
		expect(screen.getByTestId('pptx-zoom-label')).toHaveTextContent('100%');
	});

	it('starts at defaultZoom and disables zoom in at the 400% limit', async () => {
		render(PptxViewer, { src: '/sample.pptx', defaultZoom: 400 });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		expect(screen.getByTestId('pptx-zoom-label')).toHaveTextContent('400%');
		expect(screen.getByRole('button', { name: 'Zoom in' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Zoom out' })).toBeEnabled();
	});

	it('opens to initialSlide', async () => {
		mockLoadDeck.mockResolvedValueOnce(fakeDeck(12));
		render(PptxViewer, { src: '/sample.pptx', initialSlide: 6 });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('12');
		await vi.waitFor(() => expect(currentSlideButton()).toHaveTextContent('6'));
		expect(screen.getByTestId('pptx-viewport').scrollTop).toBe(24 + 5 * (540 + 24));
		expect(screen.getByText('Slide 6 of 12')).toBeInTheDocument();
	});

	it('disables the navigation and zoom controls until a deck is ready', async () => {
		render(PptxViewer, {});

		await screen.findByText('Upload a PowerPoint presentation to preview');
		for (const name of ['Toggle thumbnails', 'Previous slide', 'Next slide', 'Zoom in', 'Zoom out']) {
			expect(screen.getByRole('button', { name })).toBeDisabled();
		}
		expect(screen.getByRole('combobox', { name: 'Zoom level' })).toBeDisabled();
		expect(screen.getByTestId('pptx-slide-indicator')).toHaveTextContent('Slide 1 of -');
	});

	describe('thumbnail sidebar', () => {
		it('is closed by default and toggles from the toolbar', async () => {
			render(PptxViewer, { src: '/sample.pptx' });

			expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
			const toggle = screen.getByRole('button', { name: 'Toggle thumbnails' });
			expect(toggle).toHaveAttribute('aria-pressed', 'false');
			expect(screen.queryByRole('listbox', { name: 'PowerPoint slides' })).not.toBeInTheDocument();

			await fireEvent.click(toggle);
			expect(toggle).toHaveAttribute('aria-pressed', 'true');
			const list = screen.getByRole('listbox', { name: 'PowerPoint slides' });
			expect(within(list).getAllByRole('option').map((option) => option.getAttribute('aria-label'))).toEqual([
				'Slide 1',
				'Slide 2'
			]);
			expect(isInert(list)).toBe(false);

			// Closing keeps the list mounted to slide away, but takes it out of reach.
			await fireEvent.click(toggle);
			expect(toggle).toHaveAttribute('aria-pressed', 'false');
			expect(isInert(screen.getByTestId('pptx-thumbnails'))).toBe(true);
		});

		it('opens with defaultThumbnailSidebarOpen and draws each thumbnail', async () => {
			const deck = fakeDeck(3);
			mockLoadDeck.mockResolvedValueOnce(deck);
			render(PptxViewer, { src: '/sample.pptx', defaultThumbnailSidebarOpen: true });

			const list = await screen.findByRole('listbox', { name: 'PowerPoint slides' });
			await vi.waitFor(() => {
				const options = within(list).getAllByTestId('pptx-thumbnail');
				expect(options).toHaveLength(3);
				for (const option of options) expect(option).toHaveAttribute('data-status', 'ready');
			});
			const first = within(list).getByRole('option', { name: 'Slide 1' });
			expect(first).toHaveAttribute('aria-selected', 'true');
			expect(first).toHaveAttribute('aria-current', 'page');
			expect(list).toHaveAttribute('aria-activedescendant', first.id);
			// One render per slide in the main view and one per thumbnail.
			expect(deck.renderSlide).toHaveBeenCalledTimes(2 + 3);
		});

		it('marks a thumbnail whose render fails', async () => {
			const deck = fakeDeck(2);
			deck.renderSlide.mockImplementation(async (index: number, canvas: HTMLCanvasElement) => {
				if (index === 1 && canvas.closest('[data-testid="pptx-thumbnail"]')) throw new Error('bad slide');
			});
			mockLoadDeck.mockResolvedValueOnce(deck);
			render(PptxViewer, { src: '/sample.pptx', defaultThumbnailSidebarOpen: true });

			const second = await screen.findByRole('option', { name: 'Slide 2' });
			await vi.waitFor(() => expect(second).toHaveAttribute('data-status', 'error'));
			expect(screen.getByRole('option', { name: 'Slide 1' })).toHaveAttribute('data-status', 'ready');
		});

		it('jumps to a slide when its thumbnail is clicked', async () => {
			mockLoadDeck.mockResolvedValueOnce(fakeDeck(4));
			render(PptxViewer, { src: '/sample.pptx', defaultThumbnailSidebarOpen: true });

			await fireEvent.click(await screen.findByRole('option', { name: 'Slide 3' }));

			expect(currentSlideButton()).toHaveTextContent('3');
			expect(screen.getByText('Slide 3 of 4')).toBeInTheDocument();
			// The highlight follows the current slide after upstream's short delay.
			await vi.waitFor(() =>
				expect(screen.getByRole('option', { name: 'Slide 3' })).toHaveAttribute('aria-selected', 'true')
			);
			expect(screen.getByRole('option', { name: 'Slide 1' })).toHaveAttribute('aria-selected', 'false');
		});

		it('moves between slides with the arrow, Home and End keys', async () => {
			mockLoadDeck.mockResolvedValueOnce(fakeDeck(4));
			render(PptxViewer, { src: '/sample.pptx', defaultThumbnailSidebarOpen: true });

			const list = await screen.findByRole('listbox', { name: 'PowerPoint slides' });
			await screen.findByRole('option', { name: 'Slide 1' });

			await fireEvent.keyDown(list, { key: 'ArrowDown' });
			expect(currentSlideButton()).toHaveTextContent('2');
			await vi.waitFor(() =>
				expect(list.getAttribute('aria-activedescendant')).toMatch(/-slide-2$/)
			);

			await fireEvent.keyDown(list, { key: 'End' });
			expect(currentSlideButton()).toHaveTextContent('4');
			await vi.waitFor(() =>
				expect(list.getAttribute('aria-activedescendant')).toMatch(/-slide-4$/)
			);
			await fireEvent.keyDown(list, { key: 'ArrowDown' });
			expect(currentSlideButton()).toHaveTextContent('4');

			await fireEvent.keyDown(list, { key: 'Home' });
			expect(currentSlideButton()).toHaveTextContent('1');
			await vi.waitFor(() =>
				expect(list.getAttribute('aria-activedescendant')).toMatch(/-slide-1$/)
			);
			await fireEvent.keyDown(list, { key: 'ArrowUp' });
			expect(currentSlideButton()).toHaveTextContent('1');
		});

		it('shows a loading placeholder while the deck loads', async () => {
			let resolveDeck!: (deck: FakeDeck) => void;
			mockLoadDeck.mockReturnValueOnce(
				new Promise<FakeDeck>((resolve) => {
					resolveDeck = resolve;
				})
			);
			render(PptxViewer, { src: '/sample.pptx', defaultThumbnailSidebarOpen: true });

			const list = screen.getByRole('listbox', { name: 'PowerPoint slides' });
			expect(list).toHaveAttribute('aria-busy', 'true');
			expect(within(list).queryAllByRole('option')).toHaveLength(0);

			resolveDeck(fakeDeck(2));
			await vi.waitFor(() => expect(within(list).getAllByRole('option')).toHaveLength(2));
			expect(list).not.toHaveAttribute('aria-busy');
		});
	});

	it('shows the upstream empty state with an Upload PowerPoint button when no src is given', async () => {
		render(PptxViewer, { showUpload: false });

		expect(
			await screen.findByText('Upload a PowerPoint presentation to preview')
		).toBeVisible();
		expect(mockLoadDeck).not.toHaveBeenCalled();
		expect(screen.queryByTestId('slide-count')).not.toBeInTheDocument();
		// Like upstream, the empty-state button works even when the toolbar hides Upload.
		const input = screen.getByTestId('pptx-file-input') as HTMLInputElement;
		const click = vi.spyOn(input, 'click').mockImplementation(() => {});
		await fireEvent.click(screen.getByRole('button', { name: 'Upload PowerPoint' }));
		expect(click).toHaveBeenCalledTimes(1);
	});

	it('says a deck with zero slides has no slides, like upstream', async () => {
		mockLoadDeck.mockResolvedValueOnce(fakeDeck(0));
		render(PptxViewer, { src: '/empty.pptx' });

		expect(await screen.findByText('This presentation has no slides.')).toBeVisible();
	});

	it('shows an error when the deck fails to load', async () => {
		mockLoadDeck.mockRejectedValueOnce(new Error('not a presentation'));
		render(PptxViewer, { src: '/sample.pptx' });

		expect(await screen.findByRole('alert')).toHaveTextContent('Unable to display PowerPoint');
		expect(screen.getByRole('alert')).toHaveTextContent('not a presentation');
		expect(screen.queryByTestId('slide-count')).not.toBeInTheDocument();
	});

	it('shows an error when the fetch fails', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }))
		);
		render(PptxViewer, { src: '/missing.pptx' });

		expect(await screen.findByRole('alert')).toHaveTextContent('404');
		expect(mockLoadDeck).not.toHaveBeenCalled();
	});

	it('displays the file name when given', async () => {
		render(PptxViewer, { src: '/sample.pptx', fileName: 'quarterly-review.pptx' });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		expect(screen.getByTestId('presentation-name')).toHaveTextContent('quarterly-review.pptx');
	});

	it('derives the file name from the src when none is given', async () => {
		render(PptxViewer, { src: '/decks/sample.pptx?token=abc' });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		expect(screen.getByTestId('presentation-name')).toHaveTextContent('sample.pptx');
	});

	it('hides the toolbar when showToolbar is false but still renders slides', async () => {
		const { container } = render(PptxViewer, { src: '/sample.pptx', showToolbar: false });

		await vi.waitFor(() => {
			expect(slideCanvases(container)).toHaveLength(2);
		});
		expect(screen.queryByTestId('pptx-toolbar')).not.toBeInTheDocument();
	});

	it('reflects the parent-controlled dark mode', async () => {
		const { unmount } = render(PptxViewer, { src: '/sample.pptx', isDark: false });

		const viewer = await screen.findByTestId('pptx-viewer');
		expect(viewer).toHaveAttribute('data-dark', 'false');
		expect(viewer.classList.contains('dark')).toBe(false);
		unmount();

		render(PptxViewer, { src: '/sample.pptx', isDark: true });
		const darkViewer = await screen.findByTestId('pptx-viewer');
		expect(darkViewer).toHaveAttribute('data-dark', 'true');
		expect(darkViewer.classList.contains('dark')).toBe(true);
	});

	it('renders no theme toggle of its own, like upstream', async () => {
		const onIsDarkChange = vi.fn();
		render(PptxViewer, { src: '/sample.pptx', isDark: false, onIsDarkChange });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		expect(screen.queryByRole('switch')).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /dark mode/i })).not.toBeInTheDocument();
		expect(onIsDarkChange).not.toHaveBeenCalled();
	});

	it('accepts className as an alias of class on the root', async () => {
		render(PptxViewer, { class: 'from-class', className: 'from-class-name' });

		expect(await screen.findByTestId('pptx-viewer')).toHaveClass(
			'pptx-viewer',
			'from-class',
			'from-class-name'
		);
	});

	it('is exported under the upstream name PptxViewerPreview', () => {
		expect(PptxViewerPreview).toBe(PptxViewer);
	});

	it('accepts props typed with the upstream PptxViewerPreviewProps export', async () => {
		const props: PptxViewerPreviewProps = { src: '/sample.pptx', fileName: 'typed.pptx' };
		render(PptxViewerPreview, props);

		expect(await screen.findByTestId('presentation-name')).toHaveTextContent('typed.pptx');
	});

	it('renders upstream toolbarActions inside the toolbar', async () => {
		const toolbarActions = createRawSnippet(() => ({
			render: () => '<button type="button">Share deck</button>'
		}));
		render(PptxViewer, { src: '/sample.pptx', toolbarActions });

		const toolbar = await screen.findByTestId('pptx-toolbar');
		expect(toolbar).toContainElement(screen.getByRole('button', { name: 'Share deck' }));
	});

	it('downloads a URL source by fetching it as a blob, like upstream', async () => {
		const blob = new Blob(['pptx']);
		const fetchMock = vi.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => new ArrayBuffer(8),
			blob: async () => blob
		}));
		vi.stubGlobal('fetch', fetchMock);
		vi.stubGlobal(
			'URL',
			Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:pptx'), revokeObjectURL: vi.fn() })
		);
		const clicked: string[] = [];
		const click = vi
			.spyOn(HTMLAnchorElement.prototype, 'click')
			.mockImplementation(function (this: HTMLAnchorElement) {
				clicked.push(`${this.href}|${this.download}`);
			});
		try {
			render(PptxViewer, { src: '/decks/quarterly' });
			expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');

			await fireEvent.click(screen.getByRole('button', { name: 'Download' }));

			await vi.waitFor(() => expect(clicked).toEqual(['blob:pptx|quarterly.pptx']));
			expect(fetchMock).toHaveBeenLastCalledWith('/decks/quarterly');
		} finally {
			click.mockRestore();
		}
	});

	it('shows an error when the download fetch fails, then clears it on success', async () => {
		vi.stubGlobal(
			'URL',
			Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:pptx'), revokeObjectURL: vi.fn() })
		);
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
		try {
			render(PptxViewer, { src: '/decks/quarterly' });
			expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
			const fetchMock = vi.fn(async () => ({ ok: false, status: 500, blob: async () => new Blob() }));
			vi.stubGlobal('fetch', fetchMock);

			await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
			expect(await screen.findByTestId('pptx-download-error')).toHaveTextContent(
				'Failed to download presentation (500)'
			);
			expect(click).not.toHaveBeenCalled();

			fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
			await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
			await vi.waitFor(() =>
				expect(screen.getByTestId('pptx-download-error')).toHaveTextContent('Failed to fetch')
			);

			fetchMock.mockResolvedValueOnce({ ok: true, status: 200, blob: async () => new Blob(['x']) });
			await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
			await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
			expect(screen.queryByTestId('pptx-download-error')).not.toBeInTheDocument();
		} finally {
			click.mockRestore();
		}
	});

	it('hides a failed download error once another deck is loaded', async () => {
		const { rerender } = render(PptxViewer, { src: '/decks/quarterly' });
		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, blob: async () => new Blob() })));
		try {
			await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
			await screen.findByTestId('pptx-download-error');

			await rerender({ src: '/decks/annual' });
			expect(screen.queryByTestId('pptx-download-error')).not.toBeInTheDocument();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('hides download and upload controls when disabled', async () => {
		render(PptxViewer, { src: '/sample.pptx', showDownload: false, showUpload: false });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument();
		// The hidden input stays mounted for the empty-state button, like upstream.
		expect(screen.getByTestId('pptx-file-input')).toHaveAttribute('type', 'file');
	});

	it('loads an uploaded presentation in place of the src', async () => {
		render(PptxViewer, { src: '/sample.pptx' });
		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		mockLoadDeck.mockResolvedValueOnce(fakeDeck(5));

		const input = screen.getByTestId('pptx-file-input') as HTMLInputElement;
		expect(input).toHaveAttribute('accept', expect.stringContaining('.pptx'));
		const file = new File([new Uint8Array([1, 2, 3])], 'board.pptx');
		await fireEvent.change(input, { target: { files: [file] } });

		await vi.waitFor(() => expect(screen.getByTestId('slide-count')).toHaveTextContent('5'));
		expect(screen.getByTestId('presentation-name')).toHaveTextContent('board.pptx');
		expect(Array.from(mockLoadDeck.mock.lastCall?.[0] as Uint8Array)).toEqual([1, 2, 3]);
	});

	it('a new src replaces an uploaded presentation, like upstream', async () => {
		const { rerender } = render(PptxViewer, { src: '/sample.pptx' });
		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		mockLoadDeck.mockResolvedValueOnce(fakeDeck(5));
		const input = screen.getByTestId('pptx-file-input') as HTMLInputElement;
		await fireEvent.change(input, { target: { files: [new File(['x'], 'board.pptx')] } });
		await vi.waitFor(() => expect(screen.getByTestId('slide-count')).toHaveTextContent('5'));

		mockLoadDeck.mockResolvedValueOnce(fakeDeck(3));
		await rerender({ src: '/other.pptx' });

		await vi.waitFor(() => expect(screen.getByTestId('slide-count')).toHaveTextContent('3'));
		expect(screen.getByTestId('presentation-name')).toHaveTextContent('other.pptx');
	});

	it('destroys the deck on unmount', async () => {
		const deck = fakeDeck(2);
		mockLoadDeck.mockResolvedValueOnce(deck);
		const { unmount } = render(PptxViewer, { src: '/sample.pptx' });

		expect(await screen.findByTestId('slide-count')).toHaveTextContent('2');
		unmount();

		expect(deck.destroy).toHaveBeenCalled();
	});
});
