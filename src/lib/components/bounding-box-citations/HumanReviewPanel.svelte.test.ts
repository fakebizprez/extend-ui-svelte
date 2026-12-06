// MIT License — Svelte 5 port of Extend UI bounding-box-citations. Upstream: extend-hq/ui (MIT).
// Component tests: run in the Vitest client (jsdom) project.
import { describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import HumanReviewPanel from './HumanReviewPanel.svelte';
import { REVIEW_FIELDS } from './review.js';

function card(key: string): HTMLElement {
	const element = document.querySelector<HTMLElement>(`[data-review-field="${key}"]`);
	if (!element) throw new Error(`no card for ${key}`);
	return element;
}

function grid(fieldKey: string, label: 'Actual' | 'Expected'): HTMLElement {
	return within(card(fieldKey)).getAllByRole('grid', { name: label })[0];
}

function cell(gridElement: HTMLElement, row: number, column: string): HTMLElement {
	const element = gridElement.querySelector<HTMLElement>(
		`[data-row="${row}"][data-column="${column}"]`
	);
	if (!element) throw new Error(`no cell ${row}:${column}`);
	return element;
}

function tabPanel(name: 'Form' | 'JSON'): HTMLElement {
	const tab = screen.getByRole('tab', { name });
	return document.getElementById(tab.getAttribute('aria-controls') ?? '')!;
}

function jsonPanel(): HTMLElement {
	return tabPanel('JSON');
}

describe('HumanReviewPanel', () => {
	it('renders a card per sample field with title, key, and type badge', () => {
		render(HumanReviewPanel);

		for (const field of REVIEW_FIELDS) {
			const element = card(field.key);
			expect(within(element).getByText(field.schema.title!)).toBeInTheDocument();
			expect(within(element).getAllByText(field.schema.type)[0]).toBeInTheDocument();
		}
		expect(within(card('statement_period')).getByText('statement_period')).toBeInTheDocument();
	});

	it('shows actual and expected values side by side for primitives', () => {
		render(HumanReviewPanel);

		const period = card('statement_period');
		expect(within(period).getByText('Actual')).toBeInTheDocument();
		expect(within(period).getByText('Jan 1-31, 2026')).toBeInTheDocument();
		expect(within(period).getByText('Date range covered by the bank statement.')).toBeInTheDocument();
		expect(within(period).getByLabelText('Expected statement_period')).toHaveValue(
			'January 1-31, 2026'
		);
		expect(within(card('ending_balance')).getByLabelText('Expected ending_balance')).toHaveValue(
			12858.18
		);
	});

	it('marks an edited field modified and undo restores the expected value', async () => {
		render(HumanReviewPanel);

		const period = card('statement_period');
		expect(period).toHaveAttribute('data-modified', 'false');
		expect(within(period).queryByRole('button', { name: 'Undo statement_period' })).toBeNull();

		const input = within(period).getByLabelText('Expected statement_period');
		await fireEvent.input(input, { target: { value: 'Jan 2026' } });
		expect(period).toHaveAttribute('data-modified', 'true');

		await fireEvent.click(within(period).getByRole('button', { name: 'Undo statement_period' }));
		expect(input).toHaveValue('January 1-31, 2026');
		expect(period).toHaveAttribute('data-modified', 'false');
	});

	it('sets a field to NULL', async () => {
		render(HumanReviewPanel);

		const balance = card('ending_balance');
		await fireEvent.click(within(balance).getByRole('button', { name: 'Set ending_balance to null' }));
		expect(within(balance).getByLabelText('Expected ending_balance')).toHaveValue(null);
		expect(balance).toHaveAttribute('data-modified', 'true');
		expect(jsonPanel().textContent).toContain('"ending_balance": null');
	});

	it('edits numbers as numbers and booleans with True/False toggles', async () => {
		render(HumanReviewPanel);

		const balance = within(card('ending_balance')).getByLabelText('Expected ending_balance');
		await fireEvent.input(balance, { target: { value: '100.5' } });
		expect(jsonPanel().textContent).toContain('"ending_balance": 100.5');

		const overdraft = card('overdraft_protection_enabled');
		const trueButton = within(overdraft).getByRole('button', { name: 'True' });
		const falseButton = within(overdraft).getByRole('button', { name: 'False' });
		expect(trueButton).toHaveAttribute('aria-pressed', 'true');
		await fireEvent.click(falseButton);
		expect(falseButton).toHaveAttribute('aria-pressed', 'true');
		expect(overdraft).toHaveAttribute('data-modified', 'true');
	});

	it('keeps a typed minus sign in the expected number input', async () => {
		render(HumanReviewPanel);

		const balanceCard = card('ending_balance');
		const balance = within(balanceCard).getByLabelText('Expected ending_balance') as HTMLInputElement;
		await fireEvent.input(balance, { target: { value: '-0' } });
		expect(balance.value).toBe('-0');
		await fireEvent.input(balance, { target: { value: '-0.5' } });
		expect(balance.value).toBe('-0.5');
		expect(jsonPanel().textContent).toContain('"ending_balance": -0.5');

		await fireEvent.click(within(balanceCard).getByRole('button', { name: 'Undo ending_balance' }));
		expect(balance.value).toBe('12858.18');
		await fireEvent.click(within(balanceCard).getByRole('button', { name: 'Set ending_balance to null' }));
		expect(balance.value).toBe('');
	});

	it('switches between the Form and JSON tabs', async () => {
		render(HumanReviewPanel);

		const formTab = screen.getByRole('tab', { name: 'Form' });
		const jsonTab = screen.getByRole('tab', { name: 'JSON' });
		expect(formTab).toHaveAttribute('aria-selected', 'true');
		expect(jsonPanel()).not.toBeVisible();

		await fireEvent.click(jsonTab);
		expect(jsonTab).toHaveAttribute('aria-selected', 'true');
		expect(jsonPanel()).toBeVisible();
		expect(tabPanel('Form')).not.toBeVisible();

		await fireEvent.keyDown(jsonTab, { key: 'ArrowLeft' });
		expect(formTab).toHaveAttribute('aria-selected', 'true');
	});

	it('shows a split diff of actual against the edited expected output', async () => {
		render(HumanReviewPanel);

		const diff = within(jsonPanel()).getByTestId('json-diff');
		const removed = diff.querySelectorAll('[data-kind="removed"]');
		const added = diff.querySelectorAll('[data-kind="added"]');
		expect([...removed].map((line) => line.textContent).join('\n')).toContain('"Jan 1-31, 2026"');
		expect([...added].map((line) => line.textContent).join('\n')).toContain('"January 1-31, 2026"');

		await fireEvent.input(within(card('statement_period')).getByLabelText('Expected statement_period'), {
			target: { value: 'Jan 1-31, 2026' }
		});
		const addedAfter = [...diff.querySelectorAll('[data-kind="added"]')].map((line) => line.textContent);
		expect(addedAfter.join('\n')).not.toContain('statement_period');
	});

	it('expands collapsed unchanged lines in the diff', async () => {
		const fields = [
			{
				key: 'items',
				schema: { type: 'array' as const, items: { type: 'string' as const } },
				actual: Array.from({ length: 20 }, (_, index) => `v${index}`),
				expected: Array.from({ length: 20 }, (_, index) => (index === 19 ? 'changed' : `v${index}`))
			}
		];
		render(HumanReviewPanel, { fields });
		await fireEvent.click(screen.getByRole('tab', { name: 'JSON' }));

		const toggle = within(jsonPanel()).getByRole('button', { name: /unmodified lines/ });
		const v2Lines = () =>
			[...jsonPanel().querySelectorAll('[data-kind]')].filter((line) =>
				line.textContent?.includes('"v2",')
			);
		expect(v2Lines()).toHaveLength(0);
		await fireEvent.click(toggle);
		expect(v2Lines()).toHaveLength(2);
	});

	it('hides expected values, undo, Set to NULL, and the diff when showExpected is false', () => {
		render(HumanReviewPanel, { showExpected: false });

		const period = card('statement_period');
		expect(within(period).queryByText('Expected')).toBeNull();
		expect(within(period).queryByLabelText('Expected statement_period')).toBeNull();
		expect(within(period).queryByRole('button', { name: 'Set statement_period to null' })).toBeNull();
		expect(within(card('transactions')).queryByRole('grid', { name: 'Expected' })).toBeNull();
		expect(within(jsonPanel()).queryByTestId('json-diff')).toBeNull();
		expect(within(jsonPanel()).getByTestId('json-code').textContent).toContain('"Jan 1-31, 2026"');
	});

	it('renders array fields as Actual and Expected grids with row counts and headers', () => {
		render(HumanReviewPanel);

		const actual = grid('transactions', 'Actual');
		const expected = grid('transactions', 'Expected');
		expect(within(card('transactions')).getAllByText('2 rows')).toHaveLength(2);
		for (const title of ['Date', 'Description', 'Amount', 'Category', 'Merchant', 'Tags']) {
			expect(within(actual).getByRole('columnheader', { name: title })).toBeInTheDocument();
		}
		expect(cell(actual, 1, 'amount')).toHaveTextContent('-86.42');
		expect(cell(expected, 1, 'amount')).toHaveTextContent('-68.42');
		expect(cell(actual, 0, 'merchant')).toHaveTextContent('3 fields');
		expect(cell(actual, 0, 'tags')).toHaveTextContent('2 items');
	});

	it('edits an expected grid cell on double-click and commits with Enter', async () => {
		render(HumanReviewPanel);

		const expected = grid('transactions', 'Expected');
		await fireEvent.dblClick(cell(expected, 1, 'amount'));
		const editor = within(expected).getByRole('textbox', { name: 'Edit cell' });
		expect(editor).toHaveValue('-68.42');
		await fireEvent.input(editor, { target: { value: '-70' } });
		await fireEvent.keyDown(editor, { key: 'Enter' });

		expect(within(expected).queryByRole('textbox', { name: 'Edit cell' })).toBeNull();
		expect(cell(expected, 1, 'amount')).toHaveTextContent('-70');
		expect(card('transactions')).toHaveAttribute('data-modified', 'true');
		expect(cell(expected, 1, 'amount').closest('[role="row"]')).toBeTruthy();
	});

	it('cancels a grid edit with Escape', async () => {
		render(HumanReviewPanel);

		const expected = grid('transactions', 'Expected');
		await fireEvent.dblClick(cell(expected, 0, 'category'));
		const editor = within(expected).getByRole('textbox', { name: 'Edit cell' });
		await fireEvent.input(editor, { target: { value: 'Other' } });
		await fireEvent.keyDown(editor, { key: 'Escape' });
		expect(cell(expected, 0, 'category')).toHaveTextContent('Deposit');
		expect(card('transactions')).toHaveAttribute('data-modified', 'false');
	});

	it('keeps focus on the field clicked after a grid edit', async () => {
		render(HumanReviewPanel);

		const expected = grid('transactions', 'Expected');
		await fireEvent.dblClick(cell(expected, 0, 'category'));
		const editor = within(expected).getByRole('textbox', { name: 'Edit cell' });
		await fireEvent.input(editor, { target: { value: 'Other' } });

		const other = within(card('statement_period')).getByLabelText('Expected statement_period');
		other.focus();
		await tick();

		expect(document.activeElement).toBe(other);
		expect(cell(expected, 0, 'category')).toHaveTextContent('Other');
	});

	it('returns focus to the grid when an edit ends from the keyboard', async () => {
		render(HumanReviewPanel);

		const expected = grid('transactions', 'Expected');
		await fireEvent.dblClick(cell(expected, 0, 'category'));
		await fireEvent.keyDown(within(expected).getByRole('textbox', { name: 'Edit cell' }), {
			key: 'Enter'
		});
		expect(document.activeElement).toBe(expected);
		expect(cell(expected, 1, 'category')).toHaveAttribute('aria-selected', 'true');
	});

	it('keeps the actual grid read-only', async () => {
		render(HumanReviewPanel);

		const actual = grid('transactions', 'Actual');
		await fireEvent.dblClick(cell(actual, 0, 'category'));
		const editor = within(actual).getByRole('textbox', { name: 'Edit cell' });
		expect(editor).toHaveAttribute('readonly');
		await fireEvent.input(editor, { target: { value: 'Other' } });
		await fireEvent.keyDown(editor, { key: 'Enter' });
		expect(cell(actual, 0, 'category')).toHaveTextContent('Deposit');
	});

	it('mirrors a cell selection onto the other grid', async () => {
		render(HumanReviewPanel);

		const actual = grid('transactions', 'Actual');
		const expected = grid('transactions', 'Expected');
		await fireEvent.click(cell(actual, 1, 'amount'));
		expect(cell(actual, 1, 'amount')).toHaveAttribute('aria-selected', 'true');
		expect(cell(expected, 1, 'amount')).toHaveAttribute('data-mirrored', 'true');
	});

	/** Selects description..merchant on both rows: two text, one number, one complex column. */
	async function selectDescriptionToMerchant(gridElement: HTMLElement): Promise<void> {
		await fireEvent.click(cell(gridElement, 0, 'description'));
		await fireEvent.click(cell(gridElement, 1, 'merchant'), { shiftKey: true });
	}

	it('clears the selected cells with Delete, skipping object and array cells', async () => {
		render(HumanReviewPanel);

		const expected = grid('transactions', 'Expected');
		await selectDescriptionToMerchant(expected);
		await fireEvent.keyDown(expected, { key: 'Delete' });

		for (const row of [0, 1]) {
			expect(cell(expected, row, 'description')).toHaveTextContent(/^$/);
			expect(cell(expected, row, 'amount')).toHaveTextContent(/^$/);
			expect(cell(expected, row, 'category')).toHaveTextContent(/^$/);
			expect(cell(expected, row, 'merchant')).toHaveTextContent('3 fields');
		}
		expect(cell(expected, 0, 'date')).not.toHaveTextContent(/^$/);
		expect(card('transactions')).toHaveAttribute('data-modified', 'true');
	});

	it('does not clear cells in the read-only actual grid', async () => {
		render(HumanReviewPanel);

		const actual = grid('transactions', 'Actual');
		await selectDescriptionToMerchant(actual);
		await fireEvent.keyDown(actual, { key: 'Delete' });
		expect(cell(actual, 0, 'category')).toHaveTextContent('Deposit');
	});

	it('copies the selection as tab-separated text, also from the read-only grid', async () => {
		render(HumanReviewPanel);

		const actual = grid('transactions', 'Actual');
		await fireEvent.click(cell(actual, 0, 'amount'));
		await fireEvent.click(cell(actual, 1, 'category'), { shiftKey: true });
		const setData = vi.fn();
		await fireEvent.copy(actual, { clipboardData: { setData } });

		const text = (row: number, column: string) => cell(actual, row, column).textContent?.trim();
		expect(setData).toHaveBeenCalledWith(
			'text/plain',
			`${text(0, 'amount')}\t${text(0, 'category')}\n${text(1, 'amount')}\t${text(1, 'category')}`
		);
	});

	it('cut copies the selection and clears it', async () => {
		render(HumanReviewPanel);

		const expected = grid('transactions', 'Expected');
		await fireEvent.click(cell(expected, 0, 'category'));
		const setData = vi.fn();
		await fireEvent.cut(expected, { clipboardData: { setData } });

		expect(setData).toHaveBeenCalledWith('text/plain', 'Deposit');
		expect(cell(expected, 0, 'category')).toHaveTextContent(/^$/);
	});

	it('pastes tab-separated text from the anchor cell, parsing numbers', async () => {
		render(HumanReviewPanel);

		const expected = grid('transactions', 'Expected');
		await fireEvent.click(cell(expected, 0, 'description'));
		const getData = vi.fn(() => 'Payroll\t1500\nRent\t12 units');
		await fireEvent.paste(expected, { clipboardData: { getData } });

		expect(getData).toHaveBeenCalledWith('text/plain');
		expect(cell(expected, 0, 'description')).toHaveTextContent('Payroll');
		expect(cell(expected, 0, 'amount')).toHaveTextContent('1500');
		expect(cell(expected, 1, 'description')).toHaveTextContent('Rent');
		// Not a whole number ('12 units'): the cell keeps its value, like glide's number cell.
		expect(cell(expected, 1, 'amount')).toHaveTextContent('-68.42');
	});

	it('ignores paste in the read-only actual grid', async () => {
		render(HumanReviewPanel);

		const actual = grid('transactions', 'Actual');
		await fireEvent.click(cell(actual, 0, 'category'));
		await fireEvent.paste(actual, { clipboardData: { getData: () => 'Other' } });
		expect(cell(actual, 0, 'category')).toHaveTextContent('Deposit');
	});

	it('drills into a nested object cell on both grids and edits it', async () => {
		render(HumanReviewPanel);

		await fireEvent.dblClick(cell(grid('transactions', 'Expected'), 1, 'merchant'));
		const views = within(card('transactions')).getAllByTestId('array-nested-view');
		expect(views).toHaveLength(2);
		for (const view of views) expect(view).toHaveTextContent('Merchant / row 2');

		const expectedView = views[1];
		const risk = within(expectedView).getByLabelText('Expected risk_level');
		expect(risk).toHaveValue('low');
		await fireEvent.input(risk, { target: { value: 'high' } });
		expect(jsonPanel().textContent).toContain('"risk_level": "high"');

		await fireEvent.click(within(views[0]).getByRole('button', { name: 'Back to parent array' }));
		expect(within(card('transactions')).queryAllByTestId('array-nested-view')).toHaveLength(0);
	});

	it('drills into a nested array cell with its own grid', async () => {
		render(HumanReviewPanel);

		await fireEvent.dblClick(cell(grid('transactions', 'Actual'), 1, 'tags'));
		const views = within(card('transactions')).getAllByTestId('array-nested-view');
		expect(views[0]).toHaveTextContent('Tags / row 2');
		const nestedExpected = within(views[1]).getByRole('grid', { name: 'Tags' });
		expect(within(views[1]).getByText('3 rows')).toBeInTheDocument();
		expect(cell(nestedExpected, 2, 'value')).toHaveTextContent('needs_review');

		await fireEvent.dblClick(cell(nestedExpected, 2, 'value'));
		const editor = within(nestedExpected).getByRole('textbox', { name: 'Edit cell' });
		await fireEvent.input(editor, { target: { value: 'flagged' } });
		await fireEvent.keyDown(editor, { key: 'Enter' });
		expect(jsonPanel().textContent).toContain('"flagged"');
	});

	it('opens a complex cell from the keyboard with Enter', async () => {
		render(HumanReviewPanel);

		const actual = grid('transactions', 'Actual');
		await fireEvent.click(cell(actual, 0, 'merchant'));
		await fireEvent.keyDown(actual, { key: 'Enter' });
		expect(within(card('transactions')).getAllByTestId('array-nested-view')).toHaveLength(2);
	});

	it('renders object fields as nested cards with their own undo', async () => {
		render(HumanReviewPanel);

		const account = card('account_details');
		expect(within(account).getAllByText('Properties')).toHaveLength(2);
		expect(within(account).getAllByText('5 fields').length).toBeGreaterThan(0);
		const address = card('account_details.mailing_address');
		const city = within(address).getByLabelText('Expected account_details.mailing_address.city');
		expect(city).toHaveValue('New York');
		expect(within(address).getByText('Brooklyn')).toBeInTheDocument();

		await fireEvent.input(city, { target: { value: 'Queens' } });
		expect(card('account_details.mailing_address.city')).toHaveAttribute('data-modified', 'true');
		expect(account).toHaveAttribute('data-modified', 'true');
		await fireEvent.click(
			within(card('account_details.mailing_address.city')).getByRole('button', {
				name: 'Undo account_details.mailing_address.city'
			})
		);
		expect(city).toHaveValue('New York');
		expect(account).toHaveAttribute('data-modified', 'false');
		expect(within(card('account_details')).getAllByRole('grid', { name: 'Expected' })).toHaveLength(1);
	});

	it('reports focus with the innermost field and highlights the active card', async () => {
		const onFieldFocus = vi.fn();
		const onLocationHover = vi.fn();
		const { rerender } = render(HumanReviewPanel, { onFieldFocus, onLocationHover });

		await fireEvent.focusIn(within(card('overdraft_protection_enabled')).getByRole('button', { name: 'True' }));
		expect(onFieldFocus).toHaveBeenLastCalledWith(
			expect.objectContaining({ key: 'overdraft_protection_enabled' })
		);
		expect(onLocationHover).toHaveBeenLastCalledWith({
			page: 2,
			area: { left: 9.5, top: 12, width: 81, height: 11.5 }
		});

		await fireEvent.focusIn(card('account_details.holder_name'));
		expect(onFieldFocus).toHaveBeenLastCalledWith(
			expect.objectContaining({ key: 'account_details.holder_name' })
		);

		await rerender({ activeFieldKey: 'account_details.holder_name' });
		expect(card('account_details.holder_name')).toHaveAttribute('data-active', 'true');
		expect(card('account_details')).toHaveAttribute('data-active', 'true');
		expect(card('statement_period')).toHaveAttribute('data-active', 'false');
	});

	it('reports hover locations for cards and array cells', async () => {
		const onLocationHover = vi.fn();
		const resolveLocation = vi.fn((path: string) =>
			path === 'transactions[1].amount' ? { page: 3, area: { left: 1, top: 2, width: 3, height: 4 } } : undefined
		);
		render(HumanReviewPanel, { onLocationHover, resolveLocation });

		await fireEvent.mouseEnter(card('statement_period'));
		expect(onLocationHover).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }));
		await fireEvent.mouseLeave(card('statement_period'));
		expect(onLocationHover).toHaveBeenLastCalledWith(undefined);

		await fireEvent.mouseEnter(cell(grid('transactions', 'Actual'), 1, 'amount'));
		expect(resolveLocation).toHaveBeenCalledWith('transactions[1].amount');
		expect(onLocationHover).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3 }));
	});

	it('resets edits when new fields arrive and honors initial values', async () => {
		const { rerender } = render(HumanReviewPanel, {
			values: { ...Object.fromEntries(REVIEW_FIELDS.map((field) => [field.key, field.expected])), statement_period: 'Seed' }
		});
		const input = () => within(card('statement_period')).getByLabelText('Expected statement_period');
		expect(input()).toHaveValue('Seed');

		await rerender({ fields: REVIEW_FIELDS.slice(0, 1) });
		expect(input()).toHaveValue('January 1-31, 2026');
	});

	it('reflects parent-controlled dark mode and merges class with className', () => {
		render(HumanReviewPanel, { isDark: true, class: 'one', className: 'two' });
		const root = screen.getByTestId('human-review-panel');
		expect(root).toHaveClass('dark', 'one', 'two');
		expect(root).toHaveAttribute('data-dark', 'true');
	});
});

describe('HumanReviewPanel array grid multi-cell selection (glide rect selection)', () => {
	const selected = (gridElement: HTMLElement) =>
		[...gridElement.querySelectorAll<HTMLElement>('[role="gridcell"][aria-selected="true"]')].map(
			(element) => `${element.dataset.row}:${element.dataset.column}`
		);
	const mirrored = (gridElement: HTMLElement) =>
		[...gridElement.querySelectorAll<HTMLElement>('[role="gridcell"][data-mirrored="true"]')].map(
			(element) => `${element.dataset.row}:${element.dataset.column}`
		);

	it('shift-click selects the rectangle from the anchor and mirrors it', async () => {
		render(HumanReviewPanel);
		const expected = grid('transactions', 'Expected');
		const actual = grid('transactions', 'Actual');

		await fireEvent.click(cell(expected, 0, 'date'));
		await fireEvent.click(cell(expected, 1, 'amount'), { shiftKey: true });

		const rectangle = ['0:date', '0:description', '0:amount', '1:date', '1:description', '1:amount'];
		expect(selected(expected)).toEqual(rectangle);
		expect(mirrored(actual)).toEqual(rectangle);
		expect(cell(expected, 0, 'date')).toHaveAttribute('data-anchor', 'true');
		expect(cell(expected, 1, 'amount')).not.toHaveAttribute('data-anchor');
	});

	it('dragging across cells selects the rectangle under the pointer', async () => {
		render(HumanReviewPanel);
		const actual = grid('transactions', 'Actual');

		await fireEvent.pointerDown(cell(actual, 0, 'description'), { button: 0 });
		await fireEvent.pointerEnter(cell(actual, 1, 'amount'));
		await fireEvent.pointerEnter(cell(actual, 1, 'category'));
		await fireEvent.pointerUp(window);
		// Moving after the button is released no longer extends the selection.
		await fireEvent.pointerEnter(cell(actual, 1, 'tags'));

		expect(selected(actual)).toEqual([
			'0:description',
			'0:amount',
			'0:category',
			'1:description',
			'1:amount',
			'1:category'
		]);
	});

	it('grows and shrinks the range with shift+arrows, selects all, and clears with Escape', async () => {
		render(HumanReviewPanel);
		const expected = grid('transactions', 'Expected');

		await fireEvent.click(cell(expected, 0, 'amount'));
		// Keys reach the grid from a focused cell too.
		await fireEvent.keyDown(cell(expected, 0, 'amount'), { key: 'ArrowDown', shiftKey: true });
		await fireEvent.keyDown(expected, { key: 'ArrowRight', shiftKey: true });
		expect(selected(expected)).toEqual(['0:amount', '0:category', '1:amount', '1:category']);
		await fireEvent.keyDown(expected, { key: 'ArrowRight', shiftKey: true });
		await fireEvent.keyDown(expected, { key: 'ArrowLeft', shiftKey: true });
		expect(selected(expected)).toHaveLength(4);

		await fireEvent.keyDown(expected, { key: 'a', ctrlKey: true });
		expect(selected(expected)).toHaveLength(12);
		await fireEvent.keyDown(expected, { key: 'Escape' });
		expect(selected(expected)).toEqual([]);
	});

	it('selects whole rows from the row numbers and columns from the headers', async () => {
		render(HumanReviewPanel);
		const actual = grid('transactions', 'Actual');
		const marker = (row: number) => actual.querySelector<HTMLElement>(`[data-row-marker="${row}"]`)!;
		const header = (column: string) =>
			actual.querySelector<HTMLElement>(`[data-column-header="${column}"]`)!;

		await fireEvent.click(marker(1));
		expect(selected(actual)).toHaveLength(6);
		expect(marker(1)).toHaveAttribute('aria-selected', 'true');
		await fireEvent.click(marker(0), { ctrlKey: true, metaKey: true });
		expect(selected(actual)).toHaveLength(12);

		await fireEvent.click(header('amount'));
		expect(selected(actual)).toEqual(['0:amount', '1:amount']);
		expect(header('amount')).toHaveAttribute('aria-selected', 'true');
		await fireEvent.click(header('category'), { ctrlKey: true, metaKey: true });
		expect(selected(actual)).toEqual(['0:amount', '0:category', '1:amount', '1:category']);
	});

	it("reports every selected cell's citation location with its field key", async () => {
		const onSelectedLocationsChange = vi.fn();
		const resolveLocation = (path: string) => {
			const match = /^transactions\[(\d)\]\.(\w+)$/.exec(path);
			if (!match) return undefined;
			const row = Number(match[1]);
			const left = ['date', 'description', 'amount'].indexOf(match[2]) * 20;
			return { page: 2, area: { left, top: 40 + row * 5, width: 15, height: 4 } };
		};
		render(HumanReviewPanel, { resolveLocation, onSelectedLocationsChange });
		const expected = grid('transactions', 'Expected');

		await fireEvent.click(cell(expected, 1, 'amount'));
		expect(onSelectedLocationsChange).toHaveBeenLastCalledWith(
			[{ page: 2, area: { left: 40, top: 45, width: 15, height: 4 } }],
			'transactions'
		);

		await fireEvent.click(cell(expected, 0, 'description'), { shiftKey: true });
		const [locations, fieldKey] = onSelectedLocationsChange.mock.lastCall!;
		expect(fieldKey).toBe('transactions');
		// Anchor first, then reading order: four cells, four boxes.
		expect(
			locations.map((location: { area: { left: number; top: number } }) => [
				location.area.left,
				location.area.top
			])
		).toEqual([
			[40, 45],
			[20, 40],
			[40, 40],
			[20, 45]
		]);

		await fireEvent.keyDown(expected, { key: 'Escape' });
		expect(onSelectedLocationsChange).toHaveBeenLastCalledWith([], 'transactions');
	});
});

describe('HumanReviewPanel JSON diff word highlights', () => {
	it('highlights the changed words inside a changed line pair, like @pierre/diffs word-alt', () => {
		render(HumanReviewPanel);
		const diff = within(jsonPanel()).getByTestId('json-diff');

		const line = (kind: 'removed' | 'added') =>
			[...diff.querySelectorAll<HTMLElement>(`[data-kind="${kind}"]`)].find((element) =>
				element.textContent?.includes('statement_period')
			)!;
		const spans = (element: HTMLElement) =>
			[...element.querySelectorAll('[data-diff-span]')].map((span) => span.textContent);
		expect(spans(line('removed'))).toEqual(['Jan']);
		expect(spans(line('added'))).toEqual(['January']);
		// Unchanged lines carry no word spans.
		expect(diff.querySelector('[data-kind="context"] [data-diff-span]')).toBeNull();
	});
});
