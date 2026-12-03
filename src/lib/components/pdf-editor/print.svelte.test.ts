// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import { parsePageRange, printImages } from './print.js';

describe('parsePageRange', () => {
	it('reads single pages and ranges like upstream\'s "1-3, 5, 8-10"', () => {
		expect(parsePageRange('1-3, 5, 8-10', 12)).toEqual([1, 2, 3, 5, 8, 9, 10]);
	});

	it('drops duplicates and keeps document order', () => {
		expect(parsePageRange('3, 1-2, 2', 5)).toEqual([1, 2, 3]);
	});

	it('accepts reversed ranges and spaces', () => {
		expect(parsePageRange(' 4 - 2 ', 5)).toEqual([2, 3, 4]);
	});

	it('rejects text that is not a page list', () => {
		expect(() => parsePageRange('a-b', 5)).toThrow('Enter pages like 1-3, 5.');
		expect(() => parsePageRange('', 5)).toThrow('Enter pages like 1-3, 5.');
		expect(() => parsePageRange('1,,2', 5)).toThrow('Enter pages like 1-3, 5.');
	});

	it('rejects pages outside the document', () => {
		expect(() => parsePageRange('0', 5)).toThrow('Pages must be between 1 and 5.');
		expect(() => parsePageRange('4-6', 5)).toThrow('Pages must be between 1 and 5.');
	});
});

describe('printImages', () => {
	it('prints the images from a hidden frame and removes it afterwards', async () => {
		Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:page'), writable: true });
		Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true });
		let frameWindow: Window | null = null;
		const print = vi.fn(() => frameWindow?.dispatchEvent(new Event('afterprint')));
		const done = printImages([new Blob(['a']), new Blob(['b'])], {
			// jsdom loads no images: report them loaded, then catch print().
			onFrame: (frame) => {
				frameWindow = frame.contentWindow;
				expect(frame.contentDocument!.images).toHaveLength(2);
				for (const image of frame.contentDocument!.images) image.dispatchEvent(new Event('load'));
				frameWindow!.print = print;
			}
		});
		await done;
		expect(print).toHaveBeenCalledTimes(1);
		expect(document.querySelector('iframe')).toBeNull();
		expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
	});
});
