// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Generates tests/fixtures/deck.pptx (and the copy in static/fixtures) for the
// PPTX viewer's navigation, zoom and thumbnail tests: 12 slides, each with a
// "Slide N" title and a full-width band in its own color, so a rendered
// canvas can be told apart by color. Run: node tests/fixtures/generate-pptx-deck.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPptx, slideXml, textBox } from './generate-pptx.mjs';

const fixturesDir = dirname(fileURLToPath(import.meta.url));
const staticDir = join(fixturesDir, '../../static/fixtures');

/** Band color and topic per slide; tests/pptx-viewer.e2e.ts repeats the ones it checks. */
const DECK_SLIDES = [
	{ color: 'DC2626', topic: 'Agenda' },
	{ color: 'F59E0B', topic: 'Market' },
	{ color: '16A34A', topic: 'Customers' },
	{ color: '2563EB', topic: 'Product' },
	{ color: '9333EA', topic: 'Roadmap' },
	{ color: 'DB2777', topic: 'Pricing' },
	{ color: '0891B2', topic: 'Sales' },
	{ color: '65A30D', topic: 'Hiring' },
	{ color: 'EA580C', topic: 'Finance' },
	{ color: '4F46E5', topic: 'Risks' },
	{ color: 'BE123C', topic: 'Asks' },
	{ color: '14B8A6', topic: 'Thank you' }
];

/**
 * @param {number} number 1-based slide number
 * @param {{ color: string, topic: string }} slide
 */
function deckSlide(number, { color, topic }) {
	return slideXml(
		textBox(2, `Title ${number}`, 685800, 571500, 7772400, 1143000, `Slide ${number}`, 40) +
			`<p:sp>
      <p:nvSpPr><p:cNvPr id="3" name="Band"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="0" y="3086100"/><a:ext cx="9144000" cy="1371600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="2800"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>${topic}</a:t></a:r></a:p></p:txBody>
    </p:sp>`
	);
}

const bytes = await buildPptx(DECK_SLIDES.map((slide, index) => deckSlide(index + 1, slide)));
for (const dir of [fixturesDir, staticDir]) {
	const outPath = join(dir, 'deck.pptx');
	writeFileSync(outPath, bytes);
	console.log(`wrote ${outPath} (${bytes.length} bytes, ${DECK_SLIDES.length} slides)`);
}
