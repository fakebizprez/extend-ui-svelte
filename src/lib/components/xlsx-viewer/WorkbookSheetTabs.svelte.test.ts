// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Component tests: run in the Vitest client (jsdom) project.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { WorkbookSheetTabs } from './index.js';

const SHEETS = ['Inventory', 'Summary', 'Notes'];

describe('WorkbookSheetTabs', () => {
	it('renders one tab per sheet with the active one selected', () => {
		render(WorkbookSheetTabs, {
			sheets: SHEETS,
			activeSheetIndex: 1,
			onActiveSheetIndexChange: () => {}
		});

		const tabs = screen.getAllByRole('tab');
		expect(screen.getByRole('tablist', { name: 'Sheets' })).toBeVisible();
		expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(SHEETS);
		expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
		// Roving focus, like Base UI Tabs: only one tab is in the tab order.
		expect(tabs.map((tab) => tab.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
	});

	it('reports the clicked sheet index', async () => {
		const onActiveSheetIndexChange = vi.fn();
		render(WorkbookSheetTabs, { sheets: SHEETS, activeSheetIndex: 0, onActiveSheetIndexChange });

		await fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
		expect(onActiveSheetIndexChange).toHaveBeenCalledWith(2);
	});

	it('moves focus only with the arrow, Home, and End keys, like upstream (no activateOnFocus)', async () => {
		const onActiveSheetIndexChange = vi.fn();
		render(WorkbookSheetTabs, { sheets: SHEETS, activeSheetIndex: 0, onActiveSheetIndexChange });
		const [inventory, summary, notes] = screen.getAllByRole('tab') as HTMLElement[];
		inventory?.focus();

		await fireEvent.keyDown(inventory as HTMLElement, { key: 'ArrowRight' });
		expect(summary).toHaveFocus();
		// The focused tab joins the tab order; the selection does not move.
		expect(summary).toHaveAttribute('tabindex', '0');
		expect(inventory).toHaveAttribute('tabindex', '-1');
		expect(inventory).toHaveAttribute('aria-selected', 'true');
		await fireEvent.keyDown(summary as HTMLElement, { key: 'ArrowRight' });
		expect(notes).toHaveFocus();
		// Focus loops at the ends.
		await fireEvent.keyDown(notes as HTMLElement, { key: 'ArrowRight' });
		expect(inventory).toHaveFocus();
		await fireEvent.keyDown(inventory as HTMLElement, { key: 'ArrowLeft' });
		expect(notes).toHaveFocus();
		await fireEvent.keyDown(notes as HTMLElement, { key: 'Home' });
		expect(inventory).toHaveFocus();
		await fireEvent.keyDown(inventory as HTMLElement, { key: 'End' });
		expect(notes).toHaveFocus();
		expect(onActiveSheetIndexChange).not.toHaveBeenCalled();

		// Enter/Space press the focused tab (a native button click) to activate it.
		await fireEvent.click(notes as HTMLElement);
		expect(onActiveSheetIndexChange).toHaveBeenCalledExactlyOnceWith(2);
	});

	it('returns the tab order to the active tab when focus leaves the list', async () => {
		render(WorkbookSheetTabs, {
			sheets: SHEETS,
			activeSheetIndex: 0,
			onActiveSheetIndexChange: () => {}
		});
		const [inventory, summary] = screen.getAllByRole('tab') as HTMLElement[];
		inventory?.focus();
		await fireEvent.keyDown(inventory as HTMLElement, { key: 'ArrowRight' });
		expect(summary).toHaveAttribute('tabindex', '0');

		await fireEvent.focusOut(summary as HTMLElement, { relatedTarget: document.body });
		expect(inventory).toHaveAttribute('tabindex', '0');
		expect(summary).toHaveAttribute('tabindex', '-1');
	});

	it('ignores a click on the tab that is already active, like upstream', async () => {
		const onActiveSheetIndexChange = vi.fn();
		render(WorkbookSheetTabs, { sheets: SHEETS, activeSheetIndex: 1, onActiveSheetIndexChange });

		await fireEvent.click(screen.getByRole('tab', { name: 'Summary' }));
		expect(onActiveSheetIndexChange).not.toHaveBeenCalled();
	});

	it('renders nothing for a single-sheet workbook, like upstream', () => {
		const { container } = render(WorkbookSheetTabs, {
			sheets: ['Only'],
			activeSheetIndex: 0,
			onActiveSheetIndexChange: () => {}
		});

		expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
		expect(container.textContent?.trim()).toBe('');
	});
});

describe('WorkbookSheetTabs sheet previews', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	const thumbnailUrl = (index: number) => `data:image/png;base64,sheet-${index}`;
	const renderTabs = (getThumbnail?: (index: number) => string | null | Promise<string | null>) =>
		render(WorkbookSheetTabs, {
			sheets: SHEETS,
			activeSheetIndex: 0,
			onActiveSheetIndexChange: () => {},
			getThumbnail
		});
	const placeTab = (name: string, left: number, top = 500) =>
		vi.spyOn(screen.getByRole('tab', { name }), 'getBoundingClientRect').mockReturnValue({
			left,
			top,
			width: 60,
			height: 30,
			right: left + 60,
			bottom: top + 30,
			x: left,
			y: top,
			toJSON: () => ({})
		});

	it('shows a sheet preview 500ms after its tab is hovered, as upstream', async () => {
		const getThumbnail = vi.fn(thumbnailUrl);
		renderTabs(getThumbnail);

		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Summary' }));
		await vi.advanceTimersByTimeAsync(499);
		expect(screen.queryByRole('img')).not.toBeInTheDocument();
		await vi.advanceTimersByTimeAsync(1);

		expect(screen.getByRole('img', { name: 'Summary preview' })).toHaveAttribute('src', thumbnailUrl(1));
		expect(getThumbnail).toHaveBeenCalledWith(1);
	});

	it('switches at once to another hovered tab and hides 80ms after the pointer leaves the tabs', async () => {
		renderTabs(thumbnailUrl);
		const strip = screen.getByRole('tablist');

		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Summary' }));
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Notes' }));
		await vi.advanceTimersByTimeAsync(0);
		expect(screen.getByRole('img', { name: 'Notes preview' })).toHaveAttribute('src', thumbnailUrl(2));

		// Coming back within 80ms keeps the preview open.
		await fireEvent.mouseLeave(strip);
		await vi.advanceTimersByTimeAsync(40);
		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Inventory' }));
		await vi.advanceTimersByTimeAsync(200);
		expect(screen.getByRole('img', { name: 'Inventory preview' })).toBeInTheDocument();

		await fireEvent.mouseLeave(strip);
		await vi.advanceTimersByTimeAsync(79);
		expect(screen.getByRole('img')).toBeInTheDocument();
		await vi.advanceTimersByTimeAsync(1);
		expect(screen.queryByRole('img')).not.toBeInTheDocument();

		// Leaving before the delay cancels the preview.
		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Summary' }));
		await vi.advanceTimersByTimeAsync(300);
		await fireEvent.mouseLeave(strip);
		await vi.advanceTimersByTimeAsync(1000);
		expect(screen.queryByRole('img')).not.toBeInTheDocument();
	});

	it('places the 220px card 12px above the tab, centered and inside the window', async () => {
		renderTabs(thumbnailUrl);
		placeTab('Summary', 10);
		placeTab('Notes', window.innerWidth - 40);

		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Summary' }));
		await vi.advanceTimersByTimeAsync(500);
		const card = screen.getByTestId('sheet-preview');
		// 220 wide and 140 tall (11:7): above the tab, clamped 8px from the left edge.
		expect(card.style.width).toBe('220px');
		expect(card.style.left).toBe('8px');
		expect(card.style.top).toBe(`${500 - 140 - 12}px`);

		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Notes' }));
		await vi.advanceTimersByTimeAsync(0);
		expect(screen.getByTestId('sheet-preview').style.left).toBe(`${window.innerWidth - 220 - 8}px`);
	});

	it('waits for thumbnails that resolve later, and shows none without one', async () => {
		let resolve: (url: string | null) => void = () => {};
		const getThumbnail = vi.fn(
			(index: number) =>
				index === 1 ? new Promise<string | null>((done) => (resolve = done)) : null
		);
		renderTabs(getThumbnail);

		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Summary' }));
		await vi.advanceTimersByTimeAsync(600);
		expect(screen.queryByRole('img')).not.toBeInTheDocument();
		resolve(thumbnailUrl(1));
		await vi.advanceTimersByTimeAsync(0);
		expect(screen.getByRole('img', { name: 'Summary preview' })).toBeInTheDocument();

		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Notes' }));
		await vi.advanceTimersByTimeAsync(0);
		expect(screen.queryByRole('img')).not.toBeInTheDocument();
	});

	it('shows no previews without getThumbnail', async () => {
		renderTabs();
		await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Summary' }));
		await vi.advanceTimersByTimeAsync(1000);
		expect(screen.queryByRole('img')).not.toBeInTheDocument();
	});
});
