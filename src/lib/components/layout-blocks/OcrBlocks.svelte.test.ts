// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import OcrBlocks from './OcrBlocks.svelte';
import { ATTENTION_OCR_OUTPUT, getOcrBlocks, OcrBlocks as Exported, PDF_URL } from './index.js';

describe('sample data', () => {
	it('exports the Attention paper OCR output and PDF path like upstream', () => {
		expect(PDF_URL).toBe('/samples/attention.pdf');
		const blocks = getOcrBlocks(ATTENTION_OCR_OUTPUT);
		expect(blocks.length).toBeGreaterThan(100);
		expect(blocks[0]).toMatchObject({ page: 1, type: 'header' });
		expect(new Set(blocks.map((block) => block.page)).size).toBe(15);
	});
});

describe('OcrBlocks', () => {
	it('lists the first twelve sample blocks, like upstream', () => {
		render(OcrBlocks);
		expect(Exported).toBe(OcrBlocks);
		const rows = screen.getAllByTestId('layout-block');
		expect(rows.length).toBeGreaterThan(0);
		expect(rows.length).toBeLessThanOrEqual(12);
		expect(screen.getByText('arXiv:1706.03762v7 [cs.CL] 2 Aug 2023')).toBeInTheDocument();
	});
});
