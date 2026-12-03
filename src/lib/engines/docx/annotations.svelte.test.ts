// MIT License — Svelte 5 port of Extend UI docx-viewer engine. Upstream: extend-hq/ui (MIT).
// Comments, tracked changes and outline extraction. Runs in the jsdom (client)
// project: the integration tests render tests/fixtures/annotated.docx with the
// real docx-preview.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	applyDocxAnnotations,
	commentTargets,
	prepareDocxAnnotations,
	type DocxModel
} from './annotations.js';
import { renderDocx } from './index.js';

const text = (value: string) => ({ type: 'run', children: [{ type: 'text', text: value }] });

describe('prepareDocxAnnotations', () => {
	it('finds headings by style outline level, style name and direct outline level', () => {
		const model: DocxModel = {
			stylesPart: {
				styles: [
					{ id: 'Normal', name: 'Normal' },
					{ id: 'Big', name: 'Big title', paragraphProps: { outlineLevel: 0 } },
					{ id: 'Sub', name: 'heading 3' },
					{ id: 'SubChild', name: 'Custom', basedOn: 'Sub' }
				]
			},
			documentPart: {
				body: {
					children: [
						{ type: 'paragraph', styleName: 'Big', children: [text('One')] },
						{ type: 'paragraph', styleName: 'Normal', children: [text('Body')] },
						{ type: 'paragraph', styleName: 'SubChild', children: [text('Three')] },
						{ type: 'paragraph', outlineLevel: 1, children: [text('Two')] },
						{ type: 'paragraph', styleName: 'Big', children: [] }
					]
				}
			}
		};
		expect(prepareDocxAnnotations(model).outline).toEqual([
			{ id: 'heading-0', level: 1, text: 'One' },
			{ id: 'heading-1', level: 3, text: 'Three' },
			{ id: 'heading-2', level: 2, text: 'Two' }
		]);
	});

	it('records tracked changes and comments in document order', () => {
		const model: DocxModel = {
			documentPart: {
				body: {
					children: [
						{
							type: 'paragraph',
							children: [
								{ type: 'commentReference', id: '7' },
								{
									type: 'deleted',
									author: ' Ann ',
									date: '2026-01-01T00:00:00Z',
									children: [{ type: 'run', children: [{ type: 'deletedText', text: 'old' }] }]
								},
								{ type: 'commentRangeStart', id: '3' },
								{ type: 'inserted', author: 'Bo', children: [text('new')] },
								{ type: 'commentRangeEnd', id: '3' }
							]
						}
					]
				}
			},
			commentsPart: {
				comments: [
					{ id: '3', author: 'Cy', children: [{ type: 'paragraph', children: [text('Why?')] }] },
					{ id: '7', author: 'Di', children: [] }
				]
			}
		};
		const prepared = prepareDocxAnnotations(model);
		expect(prepared.changes).toMatchObject([
			{ id: 'change-0', kind: 'deletion', author: 'Ann', text: 'old', order: 1 },
			{ id: 'change-1', kind: 'insertion', author: 'Bo', text: 'new', date: undefined, order: 3 }
		]);
		expect(prepared.comments.map((comment) => [comment.id, comment.order, comment.text])).toEqual([
			['7', 0, ''],
			['3', 2, 'Why?']
		]);
		// Comment model elements were swapped for marker bookmarks.
		const paragraph = model.documentPart!.body!.children![0];
		expect(paragraph.children!.map((child) => child.type)).toEqual([
			'bookmarkStart',
			'deleted',
			'bookmarkStart',
			'inserted',
			'bookmarkStart'
		]);
	});
});

describe('applyDocxAnnotations', () => {
	it('wraps commented text, tags changes and headings, and removes every marker', () => {
		const model: DocxModel = {
			documentPart: { body: { children: [] } },
			commentsPart: { comments: [{ id: '1', author: 'A' }, { id: '2', author: 'B' }] }
		};
		const prepared = prepareDocxAnnotations(model);
		prepared.changes.push({ id: 'change-0', kind: 'insertion', author: 'C', text: 'x', order: 0 });
		prepared.outline.push({ id: 'heading-0', level: 1, text: 'Title' });
		const root = document.createElement('div');
		const m = (value: string) => `<span id="__extend-docx-marker__${value}"></span>`;
		root.innerHTML =
			`<p>${m('h:heading-0')}Title</p>` +
			`<p>a ${m('cs:1')}<b>bold</b> ${m('cs:2')}both${m('ce:1')} end${m('ce:2')}${m('cr:1')}</p>` +
			`<p><ins>${m('ch:change-0')}x</ins></p>`;

		const result = applyDocxAnnotations(root, prepared);

		expect(root.querySelector('[id^="__extend-docx-marker__"]')).toBeNull();
		expect(root.querySelector('p')?.dataset.docxOutline).toBe('heading-0');
		expect(root.querySelector('ins')?.dataset.docxChange).toBe('change-0');
		expect(result.comments.map((comment) => comment.anchorText)).toEqual(['bold both', 'both end']);
		expect(commentTargets(root, '1').map((element) => element.textContent)).toEqual(['bold', 'both']);
		expect(commentTargets(root, '2').map((element) => element.textContent)).toEqual(['both', ' end']);
		// Overlapping comments share one anchor element.
		expect(root.querySelector('[data-docx-comment="1 2"]')?.textContent).toBe('both');
		expect(root.querySelector('[data-docx-comment-ref="1"]')).not.toBeNull();
	});

	it('drops annotations whose marker never rendered', () => {
		const prepared = {
			comments: [],
			changes: [{ id: 'change-0', kind: 'deletion' as const, author: '', text: '', order: 0 }],
			outline: [{ id: 'heading-0', level: 1, text: 'Gone' }]
		};
		expect(applyDocxAnnotations(document.createElement('div'), prepared)).toEqual({
			comments: [],
			changes: [],
			outline: []
		});
	});
});

describe('renderDocx with annotations (real docx-preview)', () => {
	const fixture = () => new Uint8Array(readFileSync('tests/fixtures/annotated.docx'));

	it('reports comments with threads, tracked changes and the outline', async () => {
		const container = document.createElement('div');
		const { annotations } = await renderDocx(fixture(), container, { annotations: true });

		expect(annotations?.outline.map(({ level, text }) => [level, text])).toEqual([
			[1, 'Master Services Agreement'],
			[2, 'Payment'],
			[1, 'Termination']
		]);
		expect(annotations?.changes.map(({ kind, author, text }) => [kind, author, text])).toEqual([
			['deletion', 'Jordan Lee', 'promptly'],
			['insertion', 'Jordan Lee', 'within 30 days']
		]);
		expect(
			annotations?.comments.map(({ id, author, text, anchorText, parentId, resolved }) => ({
				id,
				author,
				text,
				anchorText,
				parentId,
				resolved
			}))
		).toEqual([
			{
				id: '0',
				author: 'Avery Chen',
				text: 'Confirm net 30 with finance.',
				anchorText: 'payment terms',
				parentId: undefined,
				resolved: false
			},
			{
				id: '1',
				author: 'Jordan Lee',
				text: 'Finance approved net 30.',
				anchorText: 'payment terms',
				parentId: '0',
				resolved: false
			},
			{
				id: '2',
				author: 'Avery Chen',
				text: 'Typo fixed.',
				anchorText: 'written notice',
				parentId: undefined,
				resolved: true
			}
		]);
		expect(container.querySelector('del[data-docx-change]')?.textContent).toBe('promptly');
		expect(container.querySelector('ins[data-docx-change]')?.textContent).toBe('within 30 days');
		expect(container.querySelectorAll('[data-docx-outline]')).toHaveLength(3);
		expect(container.querySelector('[id^="__extend-docx-marker__"]')).toBeNull();
		// docx-preview's own comment popovers stay off.
		expect(container.querySelector('.docx-comment-popover')).toBeNull();
	});

	it('leaves deletions and markers out without annotations', async () => {
		const container = document.createElement('div');
		const result = await renderDocx(fixture(), container);

		expect(result.annotations).toBeUndefined();
		expect(container.textContent).not.toContain('promptly');
		expect(container.textContent).toContain('within 30 days');
		expect(container.querySelector('del, [data-docx-change], [data-docx-comment]')).toBeNull();
	});
});
