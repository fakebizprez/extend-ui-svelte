// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Generates a small rubber-stamp library in upstream's manifest format
// (EmbedPDF default-stamps), served for the PDF editor's `stampManifests`
// demo and e2e tests, so neither needs the CDN.
// Usage: node tests/fixtures/generate-stamps.mjs
//
// Writes static/fixtures/stamps/manifest.json and static/fixtures/stamps/stamps.pdf.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', '..', 'static', 'fixtures', 'stamps');

const STAMPS = [
	{ id: 'paid', subject: 'Paid', color: rgb(0.09, 0.5, 0.24) },
	{ id: 'received', subject: 'Received', color: rgb(0.15, 0.39, 0.92) }
];

async function main() {
	const pdf = await PDFDocument.create();
	pdf.setTitle('Office stamps');
	const font = await pdf.embedFont(StandardFonts.HelveticaBold);
	for (const stamp of STAMPS) {
		const text = stamp.subject.toUpperCase();
		const width = font.widthOfTextAtSize(text, 24) + 32;
		const page = pdf.addPage([width, 48]);
		page.drawRectangle({ x: 2, y: 2, width: width - 4, height: 44, borderColor: stamp.color, borderWidth: 3 });
		page.drawText(text, { x: 16, y: 17, size: 24, font, color: stamp.color });
	}
	mkdirSync(out, { recursive: true });
	writeFileSync(join(out, 'stamps.pdf'), await pdf.save());
	const manifest = {
		id: 'office',
		name: 'Office stamps',
		categories: ['sidebar'],
		pdf: 'stamps.pdf',
		stamps: STAMPS.map((stamp, pageIndex) => ({ id: stamp.id, pageIndex, name: 'Custom', subject: stamp.subject }))
	};
	writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, '\t')}\n`);
}

await main();
