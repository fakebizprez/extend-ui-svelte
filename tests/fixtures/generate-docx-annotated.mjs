// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Generates tests/fixtures/annotated.docx: a two-page .docx with headings, an
// internal link to a bookmark, comments (one reply, one resolved) and tracked
// changes, built with jszip. Also writes a served copy to
// static/fixtures/annotated.docx for the docs demo and Playwright.
// Usage: node tests/fixtures/generate-docx-annotated.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml';
const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
  <Override PartName="/word/commentsExtended.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

const DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
  <Relationship Id="rId3" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/>
</Relationships>`;

/** @param {string} text */
const run = (text) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
/** @param {string} style @param {string} text @param {string} [extra] */
const heading = (style, text, extra = '') =>
	`<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${extra}${run(text)}</w:p>`;
/** @param {number} id */
const commentRef = (id) =>
	`<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`;

const DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:r="${R}">
  <w:body>
    ${heading('Heading1', 'Master Services Agreement')}
    <w:p>${run('Jump to ')}<w:hyperlink w:anchor="termination"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t>Termination</w:t></w:r></w:hyperlink></w:p>
    ${heading('Heading2', 'Payment')}
    <w:p>
      ${run('Invoices follow the ')}
      <w:commentRangeStart w:id="0"/><w:commentRangeStart w:id="1"/>
      ${run('payment terms')}
      <w:commentRangeEnd w:id="0"/>${commentRef(0)}<w:commentRangeEnd w:id="1"/>${commentRef(1)}
      ${run(' agreed by both parties.')}
    </w:p>
    <w:p>
      ${run('Fees are due ')}
      <w:del w:id="10" w:author="Jordan Lee" w:date="2026-01-16T09:00:00Z"><w:r><w:delText>promptly</w:delText></w:r></w:del>
      <w:ins w:id="11" w:author="Jordan Lee" w:date="2026-01-16T09:00:00Z">${run('within 30 days')}</w:ins>
      ${run(' after invoice.')}
    </w:p>
    <w:p><w:r><w:br w:type="page"/></w:r></w:p>
    ${heading('Heading1', 'Termination', '<w:bookmarkStart w:id="0" w:name="termination"/><w:bookmarkEnd w:id="0"/>')}
    <w:p>
      ${run('Either party may end this agreement with ')}
      <w:commentRangeStart w:id="2"/>${run('written notice')}<w:commentRangeEnd w:id="2"/>${commentRef(2)}
      ${run('.')}
    </w:p>
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>
  </w:body>
</w:document>`;

/**
 * @param {number} id @param {string} author @param {string} initials
 * @param {string} date @param {string} paraId @param {string} text
 */
const comment = (id, author, initials, date, paraId, text) => `
  <w:comment w:id="${id}" w:author="${author}" w:initials="${initials}" w:date="${date}">
    <w:p w14:paraId="${paraId}" w14:textId="77777777">${run(text)}</w:p>
  </w:comment>`;

const COMMENTS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="${W}" xmlns:w14="${W14}">${comment(
	0,
	'Avery Chen',
	'AC',
	'2026-01-15T10:00:00Z',
	'10000001',
	'Confirm net 30 with finance.'
)}${comment(1, 'Jordan Lee', 'JL', '2026-01-16T09:30:00Z', '10000002', 'Finance approved net 30.')}${comment(
	2,
	'Avery Chen',
	'AC',
	'2026-01-17T14:15:00Z',
	'10000003',
	'Typo fixed.'
)}
</w:comments>`;

const COMMENTS_EXTENDED = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w15:commentsEx xmlns:w15="${W15}">
  <w15:commentEx w15:paraId="10000001" w15:done="0"/>
  <w15:commentEx w15:paraId="10000002" w15:paraIdParent="10000001" w15:done="0"/>
  <w15:commentEx w15:paraId="10000003" w15:done="1"/>
</w15:commentsEx>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W}">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr>
  </w:style>
  <w:style w:type="character" w:styleId="Hyperlink">
    <w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr>
  </w:style>
  <w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/></w:style>
</w:styles>`;

const CORE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>Annotated DOCX fixture</dc:title>
</cp:coreProperties>`;

const zip = new JSZip();
zip.file('[Content_Types].xml', CONTENT_TYPES);
zip.file('_rels/.rels', RELS);
zip.file('word/document.xml', DOCUMENT);
zip.file('word/styles.xml', STYLES);
zip.file('word/comments.xml', COMMENTS);
zip.file('word/commentsExtended.xml', COMMENTS_EXTENDED);
zip.file('word/_rels/document.xml.rels', DOCUMENT_RELS);
zip.file('docProps/core.xml', CORE);

const dir = dirname(fileURLToPath(import.meta.url));
const outPath = join(dir, 'annotated.docx');
const servedPath = join(dir, '..', '..', 'static', 'fixtures', 'annotated.docx');
const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
writeFileSync(outPath, buffer);
writeFileSync(servedPath, buffer);
console.log(`wrote ${outPath} (${buffer.length} bytes)`);
console.log(`wrote ${servedPath} (${buffer.length} bytes)`);
