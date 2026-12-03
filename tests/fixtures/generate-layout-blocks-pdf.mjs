// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Generates the layout-blocks sample: a 3-page PDF and the matching parsed OCR
// output (ParsedOcrOutput) whose block bounding boxes outline what is drawn.
// Usage: node tests/fixtures/generate-layout-blocks-pdf.mjs
//
// Writes static/fixtures/layout-blocks.pdf (served to the docs page and the
// e2e tests) and src/routes/layout-blocks/sample-output.json. Text is a short
// excerpt of "Attention Is All You Need", like upstream's sample.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');

// Letter pages in PDF points; OCR coordinates use upstream's 1275px page width.
const PAGE = { width: 612, height: 792 };
const OCR_SCALE = 1275 / PAGE.width;
const OCR_PAGE = { width: 1275, height: Math.round(PAGE.height * OCR_SCALE) };

/** @typedef {import('pdf-lib').PDFPage} PDFPage */
/** @typedef {import('pdf-lib').PDFFont} PDFFont */
/** @typedef {{ left: number, right: number, top: number, bottom: number }} Box */
/** @typedef {{ id: string, type: string, layoutClass?: string, content: string, confidence: number }} BlockSpec */

/** @type {object[]} */
const blocks = [];
/** @type {PDFDocument} */
let doc;
/** @type {{ regular: PDFFont, bold: PDFFont }} */
let fonts;

/** @param {Box} box */
function ocrBox(box) {
	// PDF space is y-up; OCR space is y-down in 1275px-wide page pixels.
	const pad = 3;
	return {
		left: Math.round((box.left - pad) * OCR_SCALE),
		top: Math.round((PAGE.height - box.top - pad) * OCR_SCALE),
		right: Math.round((box.right + pad) * OCR_SCALE),
		bottom: Math.round((PAGE.height - box.bottom + pad) * OCR_SCALE)
	};
}

/** @param {Box[]} boxes */
function union(boxes) {
	return {
		left: Math.min(...boxes.map((box) => box.left)),
		right: Math.max(...boxes.map((box) => box.right)),
		top: Math.max(...boxes.map((box) => box.top)),
		bottom: Math.min(...boxes.map((box) => box.bottom))
	};
}

/**
 * @param {PDFPage} page
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {number} size
 * @param {PDFFont} [font]
 * @returns {Box}
 */
function line(page, text, x, y, size, font = fonts.regular) {
	page.drawText(text, { x, y, size, font, color: rgb(0.1, 0.1, 0.1) });
	return { left: x, right: x + font.widthOfTextAtSize(text, size), top: y + size * 0.75, bottom: y - size * 0.25 };
}

/**
 * @param {PDFPage} _page
 * @param {number} pageNumber
 * @param {BlockSpec} spec
 * @param {Box[]} boxes
 */
function addBlock(_page, pageNumber, { id, type, layoutClass, content, confidence }, boxes) {
	blocks.push({
		id,
		type,
		content,
		metadata: {
			page: { number: pageNumber, ...OCR_PAGE },
			...(layoutClass ? { layoutClass } : {}),
			avgOcrConfidence: confidence
		},
		boundingBox: ocrBox(union(boxes))
	});
}

/**
 * @param {PDFPage} page
 * @param {string[]} lines
 * @param {number} x
 * @param {number} y
 */
function paragraph(page, lines, x, y, size = 11, leading = 15) {
	return lines.map((text, index) => line(page, text, x, y - index * leading, size));
}

/**
 * @param {PDFPage} page
 * @param {string[][]} rows
 * @param {number} x
 * @param {number} top
 * @param {number[]} widths
 */
function table(page, rows, x, top, widths, rowHeight = 20) {
	const width = widths.reduce((sum, value) => sum + value, 0);
	/** @type {Box[]} */
	const boxes = [];
	rows.forEach((cells, rowIndex) => {
		const rowTop = top - rowIndex * rowHeight;
		if (rowIndex === 0) {
			page.drawRectangle({ x, y: rowTop - rowHeight, width, height: rowHeight, color: rgb(0.94, 0.94, 0.95) });
		}
		page.drawLine({ start: { x, y: rowTop - rowHeight }, end: { x: x + width, y: rowTop - rowHeight }, thickness: 0.6, color: rgb(0.6, 0.6, 0.6) });
		let cellX = x;
		cells.forEach((cell, cellIndex) => {
			line(page, cell, cellX + 6, rowTop - 14, 10, rowIndex === 0 ? fonts.bold : fonts.regular);
			cellX += widths[cellIndex];
		});
	});
	page.drawRectangle({ x, y: top - rows.length * rowHeight, width, height: rows.length * rowHeight, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.6 });
	boxes.push({ left: x, right: x + width, top, bottom: top - rows.length * rowHeight });
	return boxes;
}

/** @param {PDFPage} page @param {number} pageNumber */
function header(page, pageNumber) {
	addBlock(page, pageNumber, { id: `p${pageNumber}-header`, type: 'header', layoutClass: 'Header', content: 'Extend UI Svelte · layout blocks sample', confidence: 0.98 }, [
		line(page, 'Extend UI Svelte · layout blocks sample', 72, 756, 9)
	]);
}

/** @param {PDFPage} page @param {number} pageNumber */
function pageNumberBlock(page, pageNumber) {
	addBlock(page, pageNumber, { id: `p${pageNumber}-page-number`, type: 'page_number', content: String(pageNumber), confidence: 0.999 }, [
		line(page, String(pageNumber), 303, 30, 10)
	]);
}

async function main() {
	doc = await PDFDocument.create();
	fonts = {
		regular: await doc.embedFont(StandardFonts.Helvetica),
		bold: await doc.embedFont(StandardFonts.HelveticaBold)
	};

	// Page 1: title, authors, abstract, list, results table, footer.
	let page = doc.addPage([PAGE.width, PAGE.height]);
	header(page, 1);
	addBlock(page, 1, { id: 'p1-title', type: 'heading', layoutClass: 'Heading', content: '# Attention Is All You Need', confidence: 0.994 }, [
		line(page, 'Attention Is All You Need', 72, 700, 24, fonts.bold)
	]);
	addBlock(page, 1, { id: 'p1-authors', type: 'text', layoutClass: 'Text', content: 'Ashish Vaswani, Noam Shazeer, Niki Parmar, and colleagues.', confidence: 0.992 }, [
		line(page, 'Ashish Vaswani, Noam Shazeer, Niki Parmar, and colleagues.', 72, 670, 11)
	]);
	addBlock(page, 1, { id: 'p1-abstract-heading', type: 'section_heading', layoutClass: 'Subheading', content: '### Abstract', confidence: 0.995 }, [
		line(page, 'Abstract', 72, 634, 14, fonts.bold)
	]);
	const abstract = [
		'The dominant sequence transduction models are based on complex recurrent or',
		'convolutional neural networks. We propose a new simple network architecture,',
		'the Transformer, based solely on attention mechanisms, dispensing with',
		'recurrence and convolutions entirely.'
	];
	addBlock(page, 1, { id: 'p1-abstract', type: 'text', layoutClass: 'Text', content: abstract.join(' ').replace('the Transformer', 'the **Transformer**'), confidence: 0.995 }, paragraph(page, abstract, 72, 610));
	addBlock(page, 1, { id: 'p1-list', type: 'text', layoutClass: 'List Item', content: '- dispenses with recurrence\n- dispenses with convolutions', confidence: 0.99 }, [
		line(page, '•  dispenses with recurrence', 84, 536, 11),
		line(page, '•  dispenses with convolutions', 84, 520, 11)
	]);
	addBlock(page, 1, { id: 'p1-table', type: 'table', layoutClass: 'Table', content: '| Model | BLEU |\n|---|---|\n| Transformer (base) | 27.3 |\n| Transformer (big) | 28.4 |', confidence: 0.97 }, table(page, [
		['Model', 'BLEU'],
		['Transformer (base)', '27.3'],
		['Transformer (big)', '28.4']
	], 72, 486, [200, 80]));
	addBlock(page, 1, { id: 'p1-footer', type: 'footer', layoutClass: 'Footer', content: '31st Conference on Neural Information Processing Systems (NIPS 2017).', confidence: 0.993 }, [
		line(page, '31st Conference on Neural Information Processing Systems (NIPS 2017).', 72, 52, 8)
	]);
	pageNumberBlock(page, 1);

	// Page 2: section heading, paragraph, figure with caption.
	page = doc.addPage([PAGE.width, PAGE.height]);
	header(page, 2);
	addBlock(page, 2, { id: 'p2-heading', type: 'section_heading', layoutClass: 'Subheading', content: '## Model Architecture', confidence: 0.995 }, [
		line(page, 'Model Architecture', 72, 700, 18, fonts.bold)
	]);
	const architecture = [
		'Most competitive neural sequence transduction models have an encoder-decoder',
		'structure. The Transformer follows this overall architecture using stacked',
		'self-attention and point-wise, fully connected layers for both the encoder',
		'and decoder.'
	];
	addBlock(page, 2, { id: 'p2-paragraph', type: 'text', layoutClass: 'Text', content: architecture.join(' '), confidence: 0.991 }, paragraph(page, architecture, 72, 672));
	page.drawRectangle({ x: 156, y: 330, width: 300, height: 250, color: rgb(0.96, 0.96, 0.98), borderColor: rgb(0.55, 0.55, 0.6), borderWidth: 1 });
	const figureLabel = line(page, 'Model architecture diagram', 226, 450, 13);
	const caption = line(page, 'Figure 1: The Transformer - model architecture.', 160, 312, 10);
	addBlock(page, 2, { id: 'p2-figure', type: 'figure', layoutClass: 'Figure', content: '<figure>Model architecture diagram<caption>Figure 1: The Transformer - model architecture.</caption></figure>', confidence: 0.96 }, [
		{ left: 156, right: 456, top: 580, bottom: 330 },
		figureLabel,
		caption
	]);
	pageNumberBlock(page, 2);

	// Page 3: results heading, paragraph, second table.
	page = doc.addPage([PAGE.width, PAGE.height]);
	header(page, 3);
	addBlock(page, 3, { id: 'p3-heading', type: 'section_heading', layoutClass: 'Subheading', content: '## Results', confidence: 0.995 }, [
		line(page, 'Results', 72, 700, 18, fonts.bold)
	]);
	const results = [
		'On the WMT 2014 English-to-German translation task, the big transformer model',
		'outperforms the best previously reported models by more than 2.0 BLEU.'
	];
	addBlock(page, 3, { id: 'p3-paragraph', type: 'text', layoutClass: 'Text', content: results.join(' '), confidence: 0.99 }, paragraph(page, results, 72, 672));
	addBlock(page, 3, { id: 'p3-table', type: 'table', layoutClass: 'Table', content: '| Model | EN-DE | EN-FR |\n|---|---|---|\n| ConvS2S | 25.16 | 40.46 |\n| Transformer (big) | 28.4 | 41.8 |', confidence: 0.97 }, table(page, [
		['Model', 'EN-DE', 'EN-FR'],
		['ConvS2S', '25.16', '40.46'],
		['Transformer (big)', '28.4', '41.8']
	], 72, 620, [200, 80, 80]));
	pageNumberBlock(page, 3);

	const bytes = await doc.save();
	const pdfTarget = join(repoRoot, 'static', 'fixtures', 'layout-blocks.pdf');
	mkdirSync(dirname(pdfTarget), { recursive: true });
	writeFileSync(pdfTarget, bytes);
	const jsonTarget = join(repoRoot, 'src', 'routes', 'layout-blocks', 'sample-output.json');
	writeFileSync(jsonTarget, `${JSON.stringify({ chunks: [{ blocks }] }, null, '\t')}\n`);
	console.log(`wrote ${pdfTarget} (${bytes.length} bytes) and ${jsonTarget} (${blocks.length} blocks)`);
}

await main();
