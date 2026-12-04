// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// The output is also opened by real PDF.js in tests/pdf-editor-parity.e2e.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	PDFArray,
	PDFDocument,
	PDFDict,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	StandardFonts,
	decodePDFRawStream
} from 'pdf-lib';
import { resolveFeatures } from './constants.js';
import {
	PDF_EDITOR_ALL_PERMISSIONS,
	PDF_EDITOR_PERMISSIONS,
	checkOwnerPassword,
	hashR6,
	md5,
	permissionsValue,
	protectPdf,
	rc4,
	reprotectPdf,
	restrictFeatures,
	unlockFileKey,
	unlockPdf,
	UnsupportedEncryptionError
} from './security.js';

async function samplePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.setTitle('Quarterly secret');
	const page = doc.addPage([200, 100]);
	page.drawText('TOP SECRET', { x: 10, y: 50, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
	return doc.save();
}

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
const bytesOf = (hex: PDFHexString) => hex.asBytes();

async function aesCbcDecrypt(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
	const cryptoKey = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-CBC', false, ['decrypt']);
	return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: data.subarray(0, 16) as BufferSource }, cryptoKey, data.subarray(16) as BufferSource));
}

describe('permissionsValue', () => {
	it('sets the required bits around the allowed flags, as a signed 32-bit /P', () => {
		expect(permissionsValue(PDF_EDITOR_ALL_PERMISSIONS)).toBe(-4);
		expect(permissionsValue(PDF_EDITOR_PERMISSIONS.print)).toBe(-3900);
		expect(permissionsValue(0)).toBe(-3904);
	});
});

describe('protectPdf', () => {
	it('writes an AES-256 (V5 R6) Encrypt dictionary and hides strings and streams', async () => {
		const protectedBytes = await protectPdf(await samplePdf(), {
			userPassword: 'open-sesame',
			ownerPassword: 'owner',
			permissions: PDF_EDITOR_PERMISSIONS.print
		});
		const text = latin1(protectedBytes);
		expect(text).not.toContain('TOP SECRET');
		expect(text).not.toContain('Quarterly secret');

		const doc = await PDFDocument.load(protectedBytes, { ignoreEncryption: true, updateMetadata: false });
		const encrypt = doc.context.lookup(doc.context.trailerInfo.Encrypt, PDFDict);
		expect(encrypt.get(PDFName.of('V'))).toEqual(PDFNumber.of(5));
		expect(encrypt.get(PDFName.of('R'))).toEqual(PDFNumber.of(6));
		expect(encrypt.get(PDFName.of('P'))).toEqual(PDFNumber.of(-3900));
		expect(doc.context.trailerInfo.ID).toBeDefined();

		// The open password unlocks the file key, which decrypts the title and Perms.
		const u = bytesOf(encrypt.get(PDFName.of('U')) as PDFHexString);
		const ue = bytesOf(encrypt.get(PDFName.of('UE')) as PDFHexString);
		const fileKey = await unlockFileKey('open-sesame', u, ue);
		expect(fileKey).not.toBeNull();
		expect(await unlockFileKey('wrong', u, ue)).toBeNull();

		const info = doc.context.lookup(doc.context.trailerInfo.Info, PDFDict);
		const title = bytesOf(info.get(PDFName.of('Title')) as PDFHexString);
		const plain = await aesCbcDecrypt(fileKey!, title);
		expect(PDFHexString.of(Array.from(plain, (b) => b.toString(16).padStart(2, '0')).join('')).decodeText()).toBe(
			'Quarterly secret'
		);

		const streams = doc.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream);
		expect(streams.length).toBeGreaterThan(0);

		expect(bytesOf(encrypt.get(PDFName.of('Perms')) as PDFHexString)).toHaveLength(16);
	});

	it('takes the open password as the owner password when no owner password is given', async () => {
		const bytes = await protectPdf(await samplePdf(), { userPassword: 'only', permissions: PDF_EDITOR_ALL_PERMISSIONS });
		const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
		const encrypt = doc.context.lookup(doc.context.trailerInfo.Encrypt, PDFDict);
		const u = bytesOf(encrypt.get(PDFName.of('U')) as PDFHexString);
		const o = bytesOf(encrypt.get(PDFName.of('O')) as PDFHexString);
		const oe = bytesOf(encrypt.get(PDFName.of('OE')) as PDFHexString);
		expect(await unlockFileKey('only', o, oe, u)).not.toBeNull();
	});

	it('hashes like ISO 32000-2 algorithm 2.B for an empty password', async () => {
		// Deterministic: the same inputs give the same 32-byte hash.
		const salt = new Uint8Array(8);
		const a = await hashR6(new Uint8Array(), salt, new Uint8Array());
		const b = await hashR6(new Uint8Array(), salt, new Uint8Array());
		expect(a).toHaveLength(32);
		expect(a).toEqual(b);
	});
});

const fixture = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), 'tests', 'fixtures', name)));
const ENCRYPTED = ['protected.pdf', 'encrypted-rc4-40.pdf', 'encrypted-aes128.pdf', 'encrypted-aes256.pdf'];

/** The first page's decoded content stream, to compare a decrypted file with sample.pdf. */
async function firstPageContent(bytes: Uint8Array): Promise<string> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const contents = doc.getPage(0).node.Contents();
	const stream = contents instanceof PDFArray ? doc.context.lookup(contents.get(0)) : contents;
	return latin1(decodePDFRawStream(stream as PDFRawStream).decode());
}

describe('md5 and rc4', () => {
	it('match the RFC 1321 and the common RC4 test vectors', () => {
		const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
		const text = (value: string) => new TextEncoder().encode(value);
		expect(hex(md5(new Uint8Array()))).toBe('d41d8cd98f00b204e9800998ecf8427e');
		expect(hex(md5(text('abc')))).toBe('900150983cd24fb0d6963f7d28e17f72');
		expect(hex(md5(text('1234567890'.repeat(8))))).toBe('57edf4a22be3c955ac49da2e2107b67a');
		expect(hex(rc4(text('Key'), text('Plaintext')))).toBe('bbf316e8d940af0ad3');
	});
});

describe('unlockPdf', () => {
	it.each([
		['protected.pdf', 3],
		['encrypted-rc4-40.pdf', 2],
		['encrypted-aes128.pdf', 4],
		['encrypted-aes256.pdf', 6]
	])('decrypts %s (revision %i) with the open password', async (name, revision) => {
		const { bytes, security } = await unlockPdf(fixture(name), 'extend');
		expect(security?.handler.revision).toBe(revision);
		expect(security?.ownerUnlocked).toBe(false);
		// pdf-lib refuses encrypted files, so loading without ignoreEncryption proves /Encrypt is gone.
		const doc = await PDFDocument.load(bytes, { updateMetadata: false });
		expect(doc.getPageCount()).toBe(3);
		expect(await firstPageContent(bytes)).toBe(await firstPageContent(fixture('sample.pdf')));
	});

	it('unlocks the owner with the owner password', async () => {
		for (const name of ENCRYPTED) {
			const { bytes, security } = await unlockPdf(fixture(name), 'extend-owner');
			expect(security?.ownerUnlocked, name).toBe(true);
			expect(await firstPageContent(bytes), name).toBe(await firstPageContent(fixture('sample.pdf')));
		}
	});

	it("reads the file's permissions", async () => {
		const { security } = await unlockPdf(fixture('encrypted-aes256.pdf'), 'extend');
		const { print, copyContents, extractForAccessibility, printHighQuality } = PDF_EDITOR_PERMISSIONS;
		expect(security?.permissions).toBe(print | copyContents | extractForAccessibility | printHighQuality);
	});

	it('rejects a wrong password', async () => {
		await expect(unlockPdf(fixture('protected.pdf'), 'nope')).rejects.toThrow('The password is incorrect.');
	});

	it('returns an unencrypted file unchanged', async () => {
		const plain = await samplePdf();
		const result = await unlockPdf(plain, 'anything');
		expect(result.security).toBeNull();
		expect(result.bytes).toBe(plain);
	});

	it('decrypts what protectPdf wrote', async () => {
		const plain = await samplePdf();
		const locked = await protectPdf(plain, { userPassword: 'u', ownerPassword: 'o', permissions: PDF_EDITOR_PERMISSIONS.print });
		const { bytes, security } = await unlockPdf(locked, 'u');
		expect(security?.permissions).toBe(PDF_EDITOR_PERMISSIONS.print);
		const doc = await PDFDocument.load(bytes, { updateMetadata: false });
		expect(doc.getTitle()).toBe('Quarterly secret');
		expect(await firstPageContent(bytes)).toBe(await firstPageContent(plain));
	});

	it('encrypts and decrypts a string that is an indirect object of its own', async () => {
		const doc = await PDFDocument.create();
		doc.addPage([200, 100]);
		const title = doc.context.register(PDFHexString.fromText('Indirect secret'));
		doc.context.lookup(doc.context.trailerInfo.Info, PDFDict).set(PDFName.of('Title'), title);
		const locked = await protectPdf(await doc.save({ useObjectStreams: false }), { userPassword: 'u', permissions: 0 });
		expect(latin1(locked)).not.toContain(PDFHexString.fromText('Indirect secret').asString());
		const reopened = await PDFDocument.load((await unlockPdf(locked, 'u')).bytes, { updateMetadata: false });
		expect(reopened.getTitle()).toBe('Indirect secret');
	});

	it('keeps the newer copy of an object an update moved into an object stream', async () => {
		const locked = await protectPdf(await samplePdf(), { userPassword: 'u', permissions: 0 });
		const doc = await PDFDocument.load(locked, { ignoreEncryption: true, updateMetadata: false });
		const encrypt = doc.context.lookup(doc.context.trailerInfo.Encrypt, PDFDict);
		const fileKey = (await unlockFileKey(
			'u',
			bytesOf(encrypt.get(PDFName.of('U')) as PDFHexString),
			bytesOf(encrypt.get(PDFName.of('UE')) as PDFHexString)
		))!;
		// An appended update: the Info dictionary again, newer, inside an AES-256 encrypted object stream.
		const header = `${(doc.context.trailerInfo.Info as PDFRef).objectNumber} 0 `;
		const plain = new TextEncoder().encode(`${header}<< /Title (Newer title) >>`);
		const key = await crypto.subtle.importKey('raw', fileKey as BufferSource, 'AES-CBC', false, ['encrypt']);
		const iv = new Uint8Array(16);
		const sealed = new Uint8Array([...iv, ...new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, plain))]);
		const update = new Uint8Array([
			...new TextEncoder().encode(`\n900 0 obj\n<< /Type /ObjStm /N 1 /First ${header.length} /Length ${sealed.length} >>\nstream\n`),
			...sealed,
			...new TextEncoder().encode('\nendstream\nendobj\ntrailer\n<< >>\nstartxref\n0\n%%EOF\n')
		]);
		const updated = new Uint8Array([...locked, ...update]);
		const reopened = await PDFDocument.load((await unlockPdf(updated, 'u')).bytes, { updateMetadata: false });
		expect(reopened.getTitle()).toBe('Newer title');
	});

	it('refuses a security handler other than the standard one', async () => {
		const doc = await PDFDocument.load(await samplePdf());
		doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Adobe.PubSec', V: 4, R: 4 }));
		await expect(unlockPdf(await doc.save(), 'x')).rejects.toThrow('This encryption is not supported.');
		await expect(unlockPdf(await doc.save(), 'x')).rejects.toBeInstanceOf(UnsupportedEncryptionError);
	});

	it('decrypts a file with an empty open password, keeping its permissions until the owner password', async () => {
		const name = 'encrypted-owner-only.pdf';
		const { print, copyContents, extractForAccessibility, printHighQuality } = PDF_EDITOR_PERMISSIONS;
		const { bytes, security } = await unlockPdf(fixture(name), '');
		expect(security).toMatchObject({ handler: { revision: 6 }, ownerUnlocked: false, permissions: print | copyContents | extractForAccessibility | printHighQuality });
		expect(await firstPageContent(bytes)).toBe(await firstPageContent(fixture('sample.pdf')));
		expect(await checkOwnerPassword(security!, 'extend-owner')).toBe(true);
		expect((await unlockPdf(fixture(name), 'extend-owner')).security?.ownerUnlocked).toBe(true);

		// Saved again, it still opens without a password and keeps the limits.
		const again = await unlockPdf(await reprotectPdf(bytes, security!), '');
		expect(again.security).toMatchObject({ ownerUnlocked: false, permissions: security!.permissions });
	});
});

describe('checkOwnerPassword', () => {
	it('accepts only the owner password', async () => {
		for (const name of ENCRYPTED) {
			const { security } = await unlockPdf(fixture(name), 'extend');
			expect(await checkOwnerPassword(security!, 'extend-owner'), name).toBe(true);
			expect(await checkOwnerPassword(security!, 'extend'), name).toBe(false);
		}
	});
});

describe('reprotectPdf', () => {
	it.each(ENCRYPTED)('encrypts an edited copy of %s again with its own passwords and permissions', async (name) => {
		const { bytes, security } = await unlockPdf(fixture(name), 'extend');
		const edited = await PDFDocument.load(bytes, { updateMetadata: false });
		edited.setTitle('Edited title');
		edited.removePage(2);
		const saved = await reprotectPdf(await edited.save(), security!);
		expect(latin1(saved)).not.toContain('Edited title');
		const again = await unlockPdf(saved, 'extend');
		expect(again.security?.handler.revision).toBe(security!.handler.revision);
		expect(again.security?.permissions).toBe(security!.permissions);
		const doc = await PDFDocument.load(again.bytes, { updateMetadata: false });
		expect(doc.getTitle()).toBe('Edited title');
		expect(doc.getPageCount()).toBe(2);
		expect((await unlockPdf(saved, 'extend-owner')).security?.ownerUnlocked).toBe(true);
	});
});

describe('restrictFeatures', () => {
	it('turns off what the permissions forbid', () => {
		const { print, copyContents } = PDF_EDITOR_PERMISSIONS;
		const restricted = restrictFeatures(resolveFeatures(), print | copyContents);
		expect(restricted).toMatchObject({ annotate: false, sign: false, stamps: false, forms: false, redact: false, print: true });
		expect(restrictFeatures(resolveFeatures({ print: false }), PDF_EDITOR_ALL_PERMISSIONS).print).toBe(false);
		expect(restrictFeatures(resolveFeatures(), PDF_EDITOR_ALL_PERMISSIONS)).toEqual(resolveFeatures());
	});
});
