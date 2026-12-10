// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Component tests for the PDF + panel block (upstream OcrBlocksBlock).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import LayoutBlocksBlock from './LayoutBlocksBlock.svelte';
import { OcrBlocksBlock } from './index.js';
import type { ParsedOcrOutput } from './layout-blocks.js';

/** The page indicator splits "Page N of M" around the editable page-number button. */
function pageIndicatorText(text: string) {
	return (_content: string, element: Element | null) =>
		element?.getAttribute('data-testid') === 'pdf-page-indicator' &&
		element.textContent?.replace(/\s+/g, ' ').trim() === text;
}

const loadedSources = vi.hoisted(() => [] as unknown[]);

vi.mock('../../engines/pdf/index.js', () => ({
	createPdfEngine: () => {
		const listeners = new Set<(page: number) => void>();
		const engine = {
			pageCount: 0,
			currentPage: 0,
			load: async (source: unknown) => {
				loadedSources.push(source);
				engine.pageCount = 3;
				engine.currentPage = 1;
				for (const listener of listeners) listener(engine.currentPage);
				return engine.pageCount;
			},
			getPageSizes: async () => [
				{ width: 612, height: 792 },
				{ width: 612, height: 792 },
				{ width: 612, height: 792 }
			],
			renderPage: async () => ({ width: 612, height: 792 }),
			setCurrentPage: (page: number) => {
				engine.currentPage = page;
				for (const listener of listeners) listener(page);
			},
			onPageChange: (handler: (page: number) => void) => {
				listeners.add(handler);
				return () => listeners.delete(handler);
			},
			destroy: async () => {}
		};
		return engine;
	}
}));

const SRC = 'https://example.com/files/layout.pdf';
const page = { width: 1275, height: 1650 };

const OUTPUT: ParsedOcrOutput = {
	chunks: [
		{
			blocks: [
				{
					id: 'title',
					type: 'heading',
					content: '# Title',
					metadata: { page: { number: 1, ...page }, avgOcrConfidence: 0.99 },
					boundingBox: { left: 127.5, top: 165, right: 637.5, bottom: 330 }
				},
				{
					id: 'body',
					type: 'text',
					content: 'Body text',
					metadata: { page: { number: 1, ...page }, layoutClass: 'Text', avgOcrConfidence: 0.98 },
					boundingBox: { left: 127.5, top: 495, right: 1147.5, bottom: 825 }
				},
				{
					id: 'results',
					type: 'table',
					content: '| A | B |\n|---|---|\n| 1 | 2 |',
					metadata: { page: { number: 2, ...page }, avgOcrConfidence: 0.97 },
					boundingBox: { left: 0, top: 0, right: 637.5, bottom: 825 }
				}
			]
		}
	]
};

function overlay(id: string): HTMLElement {
	const element = document.querySelector<HTMLElement>(
		`[data-testid="ocr-block-overlay"][data-block-id="${id}"]`
	);
	if (!element) throw new Error(`no overlay for ${id}`);
	return element;
}

function row(id: string): HTMLElement {
	const element = document.querySelector<HTMLElement>(
		`[data-testid="layout-block"][data-block-id="${id}"]`
	);
	if (!element) throw new Error(`no row for ${id}`);
	return element;
}

describe('LayoutBlocksBlock (upstream OcrBlocksBlock)', () => {
	let scrollTo: ReturnType<typeof vi.fn>;
	beforeEach(() => {
		scrollTo = vi.fn();
		// jsdom has no Element.scrollTo.
		HTMLElement.prototype.scrollTo = scrollTo as unknown as HTMLElement['scrollTo'];
	});
	afterEach(() => {
		delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo;
	});

	it('outlines each block on its page, the first one active, in its type colors', async () => {
		render(LayoutBlocksBlock, { src: SRC, output: OUTPUT });
		await screen.findByText(pageIndicatorText('Page 1 of 3'));

		const pageOne = document.querySelector('[data-page-number="1"]')!;
		const onPageOne = [...pageOne.querySelectorAll<HTMLElement>('[data-testid="ocr-block-overlay"]')];
		expect(onPageOne.map((element) => element.dataset.blockId)).toEqual(['title', 'body']);
		expect(overlay('results').closest('[data-page-number]')).toHaveAttribute('data-page-number', '2');

		// blockToArea placement in page percentages.
		expect(overlay('title').style.left).toBe('10%');
		expect(overlay('title').style.top).toBe('10%');
		expect(overlay('title').style.width).toBe('40%');

		// Active: upstream `overlay` (500/70 border, 500/10 fill); others `mutedOverlay`.
		expect(overlay('title')).toHaveAttribute('data-active', 'true');
		expect(overlay('title').style.borderColor).toBe('rgba(139, 92, 246, 0.7)');
		expect(overlay('title').style.backgroundColor).toBe('rgba(139, 92, 246, 0.1)');
		expect(overlay('body')).toHaveAttribute('data-active', 'false');
		expect(overlay('body').style.borderColor).toBe('rgba(59, 130, 246, 0.35)');
		expect(row('title')).toHaveAttribute('data-active', 'true');
	});

	it('hovering a block in the list highlights its box and scrolls the PDF there', async () => {
		const onBlockFocus = vi.fn();
		render(LayoutBlocksBlock, { src: SRC, output: OUTPUT, onBlockFocus });
		await screen.findByText(pageIndicatorText('Page 1 of 3'));

		await fireEvent.mouseEnter(row('results'));

		expect(overlay('results')).toHaveAttribute('data-active', 'true');
		expect(overlay('results').style.borderColor).toBe('rgba(245, 158, 11, 0.7)');
		expect(overlay('title')).toHaveAttribute('data-active', 'false');
		expect(onBlockFocus).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'results' }));
		// The viewer's scrollToPageArea handle moves to the block's page.
		await screen.findByText(pageIndicatorText('Page 2 of 3'));
	});

	it('hovering or clicking a box on the page focuses that block in the list', async () => {
		const onBlockFocus = vi.fn();
		render(LayoutBlocksBlock, { src: SRC, output: OUTPUT, onBlockFocus });
		await screen.findByText(pageIndicatorText('Page 1 of 3'));
		scrollTo.mockClear();

		await fireEvent.pointerEnter(overlay('body'));
		expect(row('body')).toHaveAttribute('data-active', 'true');
		expect(overlay('body')).toHaveAttribute('data-active', 'true');
		expect(onBlockFocus).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'body' }));
		// The box is already under the pointer: the PDF stays put.
		expect(scrollTo).not.toHaveBeenCalled();
		expect(screen.getByTestId('pdf-viewport').scrollTop).toBe(0);

		await fireEvent.click(overlay('results'));
		expect(row('results')).toHaveAttribute('data-active', 'true');
		expect(screen.getByRole('button', { name: 'Table block, page 2' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
	});

	it('takes upstream `file` and the exported OcrBlocksBlock name', async () => {
		render(OcrBlocksBlock, { file: SRC, output: OUTPUT, isDark: true });
		await screen.findByText(pageIndicatorText('Page 1 of 3'));
		expect(screen.getByTestId('layout-blocks-block')).toHaveClass('dark');
		expect(document.querySelectorAll('[data-testid="ocr-block-overlay"]').length).toBeGreaterThan(0);
	});

	it('defaults to the upstream sample PDF and OCR output', async () => {
		render(LayoutBlocksBlock);
		await screen.findByText(pageIndicatorText('Page 1 of 3'));
		expect(loadedSources.at(-1)).toBe('/samples/attention.pdf');
		expect(
			screen.getAllByText('arXiv:1706.03762v7 [cs.CL] 2 Aug 2023').length
		).toBeGreaterThan(0);
	});

	it('puts the PDF and the list in upstream resizable shell, list 34% wide', async () => {
		render(LayoutBlocksBlock, { src: SRC, output: OUTPUT });
		const separator = screen.getByRole('separator', { name: 'Resize panels' });
		expect(separator).toHaveAttribute('aria-valuenow', '34');
		const viewport = await screen.findByTestId('pdf-viewport');
		expect(viewport.closest('[data-panel]')).toHaveAttribute('data-panel', 'left');
		expect(screen.getByTestId('layout-blocks').closest('[data-panel]')).toHaveAttribute(
			'data-panel',
			'right'
		);
	});
});
