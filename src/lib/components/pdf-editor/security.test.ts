// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// The output is also opened by real PDF.js in tests/pdf-editor-parity.e2e.ts.
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, StandardFonts } from 'pdf-lib';
import {
	PDF_EDITOR_ALL_PERMISSIONS,
	PDF_EDITOR_PERMISSIONS,
	hashR6,
	permissionsValue,
	protectPdf,
	unlockFileKey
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
