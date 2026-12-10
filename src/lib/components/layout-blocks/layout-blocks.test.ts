// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Tests for the layout-blocks helpers, ported from
// apps/v4/components/extend/layout-blocks.tsx.
import { describe, expect, it } from 'vitest';
import {
	blockToArea,
	blockToHighlightArea,
	blocksForPage,
	estimateOcrBlockRowHeight,
	estimateRowTop,
	getOcrBlockOverlayColors,
	getOcrBlocks,
	OCR_BLOCK_TYPE_RGB,
	pageAreaScrollTarget,
	renderBlockMarkdown,
	revealScrollTop,
	type OcrBlock,
	type ParsedOcrBlock,
	type ParsedOcrOutput
} from './layout-blocks.js';

function parsedBlock(overrides: Partial<ParsedOcrBlock> = {}): ParsedOcrBlock {
	return {
		id: 'block_1',
		type: 'text',
		content: 'Hello world',
		metadata: {
			page: { number: 1, width: 1275, height: 1651 },
			layoutClass: 'Text',
			minOcrConfidence: 0.9,
			avgOcrConfidence: 0.95
		},
		...overrides
	};
}

function parsedOutput(blocks: ParsedOcrBlock[]): ParsedOcrOutput {
	return { chunks: [{ blocks }] };
}

function ocrBlock(overrides: Partial<OcrBlock> = {}): OcrBlock {
	return {
		id: 'block_1',
		type: 'paragraph',
		text: 'Hello world',
		page: 1,
		pageWidth: 1275,
		pageHeight: 1651,
		confidence: 0.95,
		boundingBox: { left: 100, top: 200, right: 300, bottom: 400 },
		...overrides
	};
}

describe('getOcrBlocks', () => {
	it('maps raw OCR types to layout block types', () => {
		const cases: Array<[string, string | undefined, string?]> = [
			['heading', 'heading'],
			['section_heading', 'heading'],
			['text', 'paragraph'],
			['table', 'table'],
			['figure', 'figure'],
			['image', 'figure'],
			['header', 'header'],
			['footer', 'footer'],
			['page_number', 'page_number'],
			['text', 'list', 'List Item'],
			['unknown', undefined]
		];

		for (const [type, expected, layoutClass] of cases) {
			const blocks = getOcrBlocks(
				parsedOutput([
					parsedBlock({
						id: `block-${type}-${layoutClass ?? 'none'}`,
						type,
						metadata: {
							page: { number: 1, width: 100, height: 100 },
							layoutClass: layoutClass ?? 'Text'
						}
					})
				])
			);
			if (expected === undefined) {
				expect(blocks).toHaveLength(0);
			} else {
				expect(blocks).toHaveLength(1);
				expect(blocks[0]?.type).toBe(expected);
			}
		}
	});

	it('flattens chunks and carries page metadata and geometry', () => {
		const polygon = [
			{ x: 10, y: 20 },
			{ x: 30, y: 20 },
			{ x: 30, y: 40 },
			{ x: 10, y: 40 }
		];
		const boundingBox = { left: 10, top: 20, right: 30, bottom: 40 };
		const output: ParsedOcrOutput = {
			chunks: [
				{ blocks: [parsedBlock({ id: 'a', type: 'heading', content: '# Title' })] },
				{
					blocks: [
						parsedBlock({
							id: 'b',
							type: 'text',
							content: 'Body',
							metadata: {
								page: { number: 2, width: 100, height: 200 },
								layoutClass: 'Text',
								avgOcrConfidence: 0.8
							},
							polygon,
							boundingBox
						})
					]
				}
			]
		};

		const blocks = getOcrBlocks(output);

		expect(blocks).toHaveLength(2);
		expect(blocks[0]).toMatchObject({
			id: 'a',
			type: 'heading',
			text: '# Title',
			page: 1,
			pageWidth: 1275,
			pageHeight: 1651,
			confidence: 0.95
		});
		expect(blocks[1]).toMatchObject({
			id: 'b',
			type: 'paragraph',
			page: 2,
			pageWidth: 100,
			pageHeight: 200,
			confidence: 0.8,
			polygon,
			boundingBox
		});
	});

	it('falls back from average to minimum confidence and then to 1', () => {
		const withoutAvg = getOcrBlocks(
			parsedOutput([
				parsedBlock({
					metadata: {
						page: { number: 1, width: 100, height: 100 },
						minOcrConfidence: 0.7
					}
				})
			])
		);
		expect(withoutAvg[0]?.confidence).toBe(0.7);

		const withoutAny = getOcrBlocks(
			parsedOutput([
				parsedBlock({ metadata: { page: { number: 1, width: 100, height: 100 } } })
			])
		);
		expect(withoutAny[0]?.confidence).toBe(1);
	});

	it('drops blocks whose page dimensions are not positive', () => {
		const blocks = getOcrBlocks(
			parsedOutput([
				parsedBlock({
					id: 'bad',
					metadata: { page: { number: 1, width: 0, height: 100 } }
				}),
				parsedBlock({ id: 'good' })
			])
		);

		expect(blocks.map((block) => block.id)).toEqual(['good']);
	});
});

describe('blockToHighlightArea', () => {
	it('converts a bounding box to page percentages', () => {
		const area = blockToHighlightArea(
			ocrBlock({
				pageWidth: 1000,
				pageHeight: 2000,
				boundingBox: { left: 100, top: 200, right: 300, bottom: 600 }
			})
		);

		expect(area).toEqual({ left: 10, top: 10, width: 20, height: 20 });
	});

	it('derives the box from the polygon when no bounding box is given', () => {
		const area = blockToHighlightArea(
			ocrBlock({
				pageWidth: 100,
				pageHeight: 100,
				boundingBox: undefined,
				polygon: [
					{ x: 10, y: 20 },
					{ x: 30, y: 50 }
				]
			})
		);

		expect(area).toEqual({ left: 10, top: 20, width: 20, height: 30 });
	});

	it('rotates landscape block coordinates against a portrait page', () => {
		const area = blockToHighlightArea(
			ocrBlock({
				pageWidth: 200,
				pageHeight: 100,
				boundingBox: { left: 20, top: 10, right: 60, bottom: 30 }
			}),
			{ width: 100, height: 200 }
		);

		// Unrotated: left 10, top 10, width 20, height 20. Rotation 1 swaps axes.
		expect(area).toEqual({ left: 10, top: 70, width: 20, height: 20 });
	});

	it('leaves portrait blocks on portrait pages unrotated', () => {
		const area = blockToHighlightArea(
			ocrBlock({
				pageWidth: 100,
				pageHeight: 200,
				boundingBox: { left: 10, top: 20, right: 30, bottom: 60 }
			}),
			{ width: 100, height: 200 }
		);

		expect(area).toEqual({ left: 10, top: 10, width: 20, height: 20 });
	});
});

describe('blockToArea', () => {
	it('returns a CSS style string with percentage geometry', () => {
		const style = blockToArea(
			ocrBlock({
				pageWidth: 1000,
				pageHeight: 2000,
				boundingBox: { left: 100, top: 200, right: 300, bottom: 600 }
			})
		);

		expect(style).toContain('left:10%');
		expect(style).toContain('top:10%');
		expect(style).toContain('width:20%');
		expect(style).toContain('height:20%');
	});
});

describe('renderBlockMarkdown', () => {
	it('renders headings, emphasis, and lists', () => {
		const html = renderBlockMarkdown('# Title\n\nSome **bold** text\n\n- one\n- two');

		expect(html).toContain('<h1');
		expect(html).toContain('Title');
		expect(html).toContain('<strong>bold</strong>');
		expect(html).toContain('<li>one</li>');
	});

	it('renders GFM tables', () => {
		const html = renderBlockMarkdown('| a | b |\n|---|---|\n| 1 | 2 |');

		expect(html).toContain('<table');
		expect(html).toContain('<td>1</td>');
	});

	it('converts caption tags to figcaptions', () => {
		const html = renderBlockMarkdown('<figure>Plot<caption>Figure 1</caption></figure>');

		expect(html).not.toMatch(/<\/?caption>/i);
		expect(html).toContain('<figcaption>');
	});

	it('strips scripts and event-handler attributes', () => {
		const html = renderBlockMarkdown(
			'Hello<script>alert(1)</scr' + 'ipt>\n\n<img src="x" onerror="alert(1)">'
		);

		expect(html).not.toContain('<script');
		expect(html).not.toContain('onerror');
		expect(html).toContain('Hello');
	});

	it('returns an empty string for empty input', () => {
		expect(renderBlockMarkdown('')).toBe('');
	});
});

describe('estimateOcrBlockRowHeight', () => {
	const base: OcrBlock = {
		id: 'b',
		type: 'paragraph',
		text: 'Short.',
		page: 1,
		pageWidth: 1275,
		pageHeight: 1651,
		confidence: 0.9
	};

	it('never estimates below the upstream 92px minimum', () => {
		expect(estimateOcrBlockRowHeight(base)).toBe(92);
	});

	it('adds 20px per wrapped line of about 42 characters, like upstream', () => {
		// 210 chars -> 5 lines -> 62 chrome + 100 content + 8 gap.
		expect(estimateOcrBlockRowHeight({ ...base, text: 'x'.repeat(210) })).toBe(170);
	});

	it('adds extra room for tables and figures', () => {
		const lines = 'a\nb\nc\nd';
		expect(estimateOcrBlockRowHeight({ ...base, text: lines })).toBe(150);
		expect(estimateOcrBlockRowHeight({ ...base, type: 'table', text: lines })).toBe(178);
		expect(estimateOcrBlockRowHeight({ ...base, type: 'figure', text: lines })).toBe(194);
	});
});

describe('renderBlockMarkdown sanitizer (upstream: rehype-sanitize default schema)', () => {
	it('blocks javascript: URLs even when entity-encoded or obfuscated', () => {
		for (const href of [
			'javascript:alert(1)',
			'&#106;avascript:alert(1)',
			'&#x6A;avascript:alert(1)',
			'&#0000106&#0000097vascript:alert(1)',
			'java&Tab;script:alert(1)',
			'javascript&colon;alert(1)',
			' JaVaScRiPt:alert(1)',
			'vbscript:msgbox(1)',
			'data:text/html,<script>alert(1)</script>'
		]) {
			const html = renderBlockMarkdown(`<a href="${href}">x</a>`);
			expect(html, href).not.toMatch(/href=/i);
			expect(html, href).toContain('>x</a>');
		}
	});

	it('keeps http, https, mailto, and relative links', () => {
		expect(renderBlockMarkdown('[a](https://example.com/x?y=1&z=2)')).toContain(
			'href="https://example.com/x?y=1&amp;z=2"'
		);
		expect(renderBlockMarkdown('<a href="mailto:a@b.co">m</a>')).toContain('href="mailto:a@b.co"');
		expect(renderBlockMarkdown('<a href="/docs#top">r</a>')).toContain('href="/docs#top"');
	});

	it('allows only http(s) image sources, like upstream', () => {
		expect(renderBlockMarkdown('<img src="https://e.com/a.png" alt="a">')).toContain(
			'src="https://e.com/a.png"'
		);
		expect(renderBlockMarkdown('<img src="data:image/png;base64,AAAA">')).not.toMatch(/src=/i);
	});

	it('drops dangerous elements and strips on* and srcdoc attributes', () => {
		const html = renderBlockMarkdown(
			[
				'<script>alert(1)</script>',
				'<style>body{display:none}</style>',
				'<iframe srcdoc="<script>alert(1)</script>"></iframe>',
				'<object data="x.swf"></object><embed src="x.swf">',
				'<img src="https://e.com/a.png" onerror="alert(1)">',
				'<p onclick="alert(1)" style="color:red" class="x" id="y">kept</p>',
				'<svg onload="alert(1)"><script>alert(2)</script></svg>'
			].join('\n\n')
		);
		expect(html).not.toMatch(/<(script|style|iframe|object|embed|svg)\b/i);
		expect(html).not.toMatch(/\son\w+=|srcdoc|style=|alert/i);
		// Like upstream's default schema: the id is kept behind the clobber prefix.
		expect(html).toContain('<p id="user-content-y">kept</p>');
	});

	it('keeps the OCR figure tags upstream allows', () => {
		const html = renderBlockMarkdown('<figure type="chart">Diagram<caption>Figure 1</caption></figure>');
		expect(html).toContain('<figure type="chart">');
		expect(html).toContain('<figcaption>Figure 1</figcaption>');
	});

	it('uses soft line breaks like upstream react-markdown (no breaks: true)', () => {
		const html = renderBlockMarkdown('line one\nline two');
		expect(html).not.toContain('<br');
		expect(html).toContain('line one\nline two');
	});
});

describe('renderBlockMarkdown matches upstream output', () => {
	// Expected HTML is what upstream's react-markdown + remark-gfm + rehype-raw +
	// rehype-sanitize(OCR_MARKDOWN_SCHEMA) pipeline renders. Whitespace between
	// tags differs between markdown engines, so it is collapsed before comparing.
	const collapse = (html: string) => html.replace(/>\s+</g, '><').trim();
	const cases: Array<[string, string]> = [
		['# Attention Is All You Need', '<h1>Attention Is All You Need</h1>'],
		[
			'The **Transformer** relies on *attention* and ~~recurrence~~.',
			'<p>The <strong>Transformer</strong> relies on <em>attention</em> and <del>recurrence</del>.</p>'
		],
		['- first\n- second', '<ul><li>first</li><li>second</li></ul>'],
		[
			'| Model | BLEU |\n|---|---|\n| Transformer | 28.4 |',
			'<table><thead><tr><th>Model</th><th>BLEU</th></tr></thead><tbody><tr><td>Transformer</td><td>28.4</td></tr></tbody></table>'
		],
		[
			'<figure type="chart">Model architecture<caption>Figure 1: The Transformer</caption></figure>',
			'<figure type="chart">Model architecture<figcaption>Figure 1: The Transformer</figcaption></figure>'
		],
		// Default schema clobbering: ids get the user-content- prefix.
		['<span id="results">BLEU</span>', '<p><span id="user-content-results">BLEU</span></p>']
	];

	for (const [markdown, expected] of cases) {
		it(`renders ${JSON.stringify(markdown.slice(0, 32))} like upstream`, () => {
			expect(collapse(renderBlockMarkdown(markdown))).toBe(expected);
		});
	}
});

describe('block highlights on the PDF page', () => {
	function block(id: string, page: number, type: OcrBlock['type'] = 'paragraph'): OcrBlock {
		return {
			id,
			type,
			text: id,
			page,
			pageWidth: 1275,
			pageHeight: 1650,
			confidence: 1,
			boundingBox: { left: 0, top: 0, right: 10, bottom: 10 }
		};
	}

	it('uses upstream BLOCK_STYLES overlay colors: 70%/10% when active, 35%/5% when muted', () => {
		expect(getOcrBlockOverlayColors('heading', true)).toEqual({
			borderColor: 'rgba(139, 92, 246, 0.7)',
			backgroundColor: 'rgba(139, 92, 246, 0.1)'
		});
		expect(getOcrBlockOverlayColors('heading', false)).toEqual({
			borderColor: 'rgba(139, 92, 246, 0.35)',
			backgroundColor: 'rgba(139, 92, 246, 0.05)'
		});
		// violet, blue, emerald, amber, rose, cyan, slate, zinc (Tailwind -500).
		expect(OCR_BLOCK_TYPE_RGB).toEqual({
			heading: '139, 92, 246',
			paragraph: '59, 130, 246',
			list: '16, 185, 129',
			table: '245, 158, 11',
			figure: '244, 63, 94',
			header: '6, 182, 212',
			footer: '100, 116, 139',
			page_number: '113, 113, 122'
		});
	});

	it('picks the blocks of one page', () => {
		const blocks = [block('a', 1), block('b', 2), block('c', 1)];
		expect(blocksForPage(blocks, 1).map((entry) => entry.id)).toEqual(['a', 'c']);
		expect(blocksForPage(blocks, 3)).toEqual([]);
	});

	it('aims a page area like upstream scrollToPageArea: its top 25% down the viewport', () => {
		expect(
			pageAreaScrollTarget({
				viewport: {
					top: 100,
					left: 0,
					scrollTop: 400,
					scrollLeft: 0,
					clientWidth: 600,
					clientHeight: 800
				},
				area: { top: 900, left: 50 }
			})
		).toEqual({ top: 400 + 800 - 200, left: 0 });
		// Never negative; the x coordinate centres when the page is wider than the viewport.
		expect(
			pageAreaScrollTarget({
				viewport: {
					top: 0,
					left: 0,
					scrollTop: 0,
					scrollLeft: 100,
					clientWidth: 400,
					clientHeight: 400
				},
				area: { top: 20, left: 500 }
			})
		).toEqual({ top: 0, left: 100 + 500 - 200 });
	});

	it('reveals a list row with the least scrolling', () => {
		const base = { scrollTop: 200, viewportHeight: 300 };
		expect(revealScrollTop({ ...base, itemTop: 250, itemHeight: 80 })).toBeNull();
		expect(revealScrollTop({ ...base, itemTop: 120, itemHeight: 80 })).toBe(120);
		expect(revealScrollTop({ ...base, itemTop: 460, itemHeight: 80 })).toBe(240);
		// Taller than the viewport: align its top.
		expect(revealScrollTop({ ...base, itemTop: 600, itemHeight: 500 })).toBe(600);
	});

	it('estimates where an unrendered row starts from the nearest rendered one', () => {
		const estimate = () => 100;
		const anchors = [
			{ index: 10, top: 1000 },
			{ index: 11, top: 1130 }
		];
		expect(estimateRowTop(anchors, 20, estimate)).toBe(1130 + 9 * 100);
		expect(estimateRowTop(anchors, 4, estimate)).toBe(1000 - 6 * 100);
		expect(estimateRowTop([], 3, estimate)).toBe(300);
	});
});
