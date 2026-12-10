// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { fireEvent, render, screen } from '@testing-library/svelte';
import Toggle from './Toggle.svelte';
import ToggleGroup from './ToggleGroup.svelte';
import ToggleGroupItem from './ToggleGroupItem.svelte';
import ToggleGroupHarness from './ToggleGroupHarness.svelte';
import ToggleReorderHarness from './ToggleReorderHarness.svelte';
import { toggleGroupVariants, toggleVariants } from './index.js';

function label(text: string) {
	return createRawSnippet(() => ({ render: () => `<span>${text}</span>` }));
}

describe('Toggle', () => {
	it('renders an unpressed toggle button by default', () => {
		render(Toggle, { children: label('Bold'), 'aria-label': 'Bold' });

		const button = screen.getByRole('button', { name: 'Bold' });
		expect(button).toHaveAttribute('data-slot', 'toggle');
		expect(button).toHaveAttribute('aria-pressed', 'false');
		expect(button).not.toHaveAttribute('data-pressed');
	});

	it('starts pressed from defaultPressed and toggles uncontrolled state on click', async () => {
		const onPressedChange = vi.fn();
		render(Toggle, {
			children: label('Bold'),
			'aria-label': 'Bold',
			defaultPressed: true,
			onPressedChange
		});

		const button = screen.getByRole('button', { name: 'Bold' });
		expect(button).toHaveAttribute('aria-pressed', 'true');
		expect(button).toHaveAttribute('data-pressed');

		await fireEvent.click(button);
		expect(onPressedChange).toHaveBeenCalledWith(false, expect.anything());
		expect(button).toHaveAttribute('aria-pressed', 'false');

		await fireEvent.click(button);
		expect(onPressedChange).toHaveBeenCalledWith(true, expect.anything());
		expect(button).toHaveAttribute('aria-pressed', 'true');
	});

	it('stays controlled by the pressed prop until the parent updates it', async () => {
		const onPressedChange = vi.fn();
		const view = render(Toggle, {
			children: label('Bold'),
			'aria-label': 'Bold',
			pressed: false,
			onPressedChange
		});

		const button = screen.getByRole('button', { name: 'Bold' });
		await fireEvent.click(button);
		expect(onPressedChange).toHaveBeenCalledWith(true, expect.anything());
		expect(button).toHaveAttribute('aria-pressed', 'false');

		await view.rerender({ children: label('Bold'), 'aria-label': 'Bold', pressed: true, onPressedChange });
		expect(button).toHaveAttribute('aria-pressed', 'true');
	});

	it('does nothing while disabled', async () => {
		const onPressedChange = vi.fn();
		render(Toggle, {
			children: label('Bold'),
			'aria-label': 'Bold',
			disabled: true,
			onPressedChange
		});

		const button = screen.getByRole('button', { name: 'Bold' });
		expect(button).toBeDisabled();
		await fireEvent.click(button);
		expect(onPressedChange).not.toHaveBeenCalled();
		expect(button).toHaveAttribute('aria-pressed', 'false');
	});

	it('applies variant, size, and consumer classes', () => {
		render(Toggle, {
			children: label('Bold'),
			'aria-label': 'Bold',
			variant: 'outline',
			size: 'sm',
			class: 'extra'
		});

		const button = screen.getByRole('button', { name: 'Bold' });
		expect(button.className).toContain('border-input');
		expect(button.className).toContain('extra');
		expect(toggleVariants({ variant: 'outline' })).toContain('border-input');
		expect(toggleVariants({ size: 'sm' })).toContain('h-8');
		expect(toggleVariants({ size: 'lg' })).toContain('h-10');
	});

	it('reflects the parent dark-mode flag and never fires onIsDarkChange itself', async () => {
		const onIsDarkChange = vi.fn();
		const { container, rerender } = render(Toggle, {
			children: label('Bold'),
			'aria-label': 'Bold',
			isDark: false,
			onIsDarkChange
		});

		expect(container.firstElementChild).not.toHaveClass('dark');
		await rerender({
			children: label('Bold'),
			'aria-label': 'Bold',
			isDark: true,
			onIsDarkChange
		});
		expect(container.firstElementChild).toHaveClass('dark');

		await fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
		expect(onIsDarkChange).not.toHaveBeenCalled();
	});
});

describe('ToggleGroup', () => {
	it('renders a group with orientation and spacing metadata', () => {
		render(ToggleGroup, { children: label('<span>x</span>') });

		const group = screen.getByRole('group');
		expect(group).toHaveAttribute('data-slot', 'toggle-group');
		expect(group).toHaveAttribute('data-orientation', 'horizontal');
		expect(group).toHaveAttribute('data-spacing', 'default');
		expect(group.className).toContain('gap-1');
	});

	it('selects and deselects multiple items', async () => {
		const onValueChange = vi.fn();
		render(ToggleGroupHarness, { multiple: true, onValueChange });

		const bold = screen.getByRole('button', { name: 'Bold' });
		const italic = screen.getByRole('button', { name: 'Italic' });
		expect(bold).toHaveAttribute('data-slot', 'toggle-group-item');

		await fireEvent.click(bold);
		expect(onValueChange).toHaveBeenCalledWith(['bold'], expect.anything());
		expect(bold).toHaveAttribute('aria-pressed', 'true');

		await fireEvent.click(italic);
		expect(onValueChange).toHaveBeenCalledWith(['bold', 'italic'], expect.anything());
		expect(italic).toHaveAttribute('aria-pressed', 'true');

		await fireEvent.click(bold);
		expect(onValueChange).toHaveBeenCalledWith(['italic'], expect.anything());
		expect(bold).toHaveAttribute('aria-pressed', 'false');
	});

	it('replaces the selection by default, like Base UI (multiple defaults to false)', async () => {
		const onValueChange = vi.fn();
		render(ToggleGroupHarness, { onValueChange });

		const bold = screen.getByRole('button', { name: 'Bold' });
		const italic = screen.getByRole('button', { name: 'Italic' });

		await fireEvent.click(bold);
		expect(onValueChange).toHaveBeenCalledWith(['bold'], expect.anything());

		await fireEvent.click(italic);
		expect(onValueChange).toHaveBeenCalledWith(['italic'], expect.anything());
		expect(bold).toHaveAttribute('aria-pressed', 'false');
		expect(italic).toHaveAttribute('aria-pressed', 'true');

		await fireEvent.click(italic);
		expect(onValueChange).toHaveBeenCalledWith([], expect.anything());
		expect(italic).toHaveAttribute('aria-pressed', 'false');
	});

	it('starts from defaultValue and stays controlled by value', async () => {
		const onValueChange = vi.fn();
		const view = render(ToggleGroupHarness, { defaultValue: ['bold'], onValueChange });
		expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
		view.unmount();

		const controlled = render(ToggleGroupHarness, { value: [], onValueChange });
		const bold = screen.getByRole('button', { name: 'Bold' });
		await fireEvent.click(bold);
		expect(onValueChange).toHaveBeenCalledWith(['bold'], expect.anything());
		expect(bold).toHaveAttribute('aria-pressed', 'false');

		await controlled.rerender({ value: ['bold'], onValueChange });
		expect(bold).toHaveAttribute('aria-pressed', 'true');
	});

	it('disables every item when the group is disabled', async () => {
		const onValueChange = vi.fn();
		render(ToggleGroupHarness, { disabled: true, onValueChange });

		const bold = screen.getByRole('button', { name: 'Bold' });
		expect(bold).toBeDisabled();
		await fireEvent.click(bold);
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it('supports vertical orientation, joined spacing, class, and dark mode', () => {
		render(ToggleGroupHarness, {
			orientation: 'vertical',
			spacing: 'none',
			class: 'extra',
			isDark: true
		});

		const group = screen.getByRole('group');
		expect(group).toHaveAttribute('data-orientation', 'vertical');
		expect(group).toHaveAttribute('data-spacing', 'none');
		expect(group.className).toContain('flex-col');
		expect(group).toHaveClass('extra');
		expect(group).toHaveClass('dark');
		expect(toggleGroupVariants({ spacing: 'none' })).not.toContain('gap-1');
	});

	it('re-exports the item component from the barrel', () => {
		expect(ToggleGroupItem).toBeDefined();
		expect(ToggleGroup).toBeDefined();
	});
});

describe('ToggleGroup keyboard', () => {
	it('moves focus between items with the arrow keys and loops at the ends', async () => {
		render(ToggleGroupHarness);
		const bold = screen.getByRole('button', { name: 'Bold' });
		const italic = screen.getByRole('button', { name: 'Italic' });

		bold.focus();
		await fireEvent.keyDown(bold, { key: 'ArrowRight' });
		expect(italic).toHaveFocus();
		await fireEvent.keyDown(italic, { key: 'ArrowRight' });
		expect(bold).toHaveFocus();
		await fireEvent.keyDown(bold, { key: 'ArrowLeft' });
		expect(italic).toHaveFocus();
		await fireEvent.keyDown(italic, { key: 'Home' });
		expect(bold).toHaveFocus();
		await fireEvent.keyDown(bold, { key: 'End' });
		expect(italic).toHaveFocus();
	});

	it('uses up and down in a vertical group and stops at the ends without loopFocus', async () => {
		render(ToggleGroupHarness, { orientation: 'vertical', loopFocus: false });
		const bold = screen.getByRole('button', { name: 'Bold' });
		const italic = screen.getByRole('button', { name: 'Italic' });

		bold.focus();
		await fireEvent.keyDown(bold, { key: 'ArrowRight' });
		expect(bold).toHaveFocus();
		await fireEvent.keyDown(bold, { key: 'ArrowDown' });
		expect(italic).toHaveFocus();
		await fireEvent.keyDown(italic, { key: 'ArrowDown' });
		expect(italic).toHaveFocus();
	});
});

describe('Toggle className alias', () => {
	it('merges className and class onto Toggle, ToggleGroup, and items', () => {
		render(Toggle, { children: label('Bold'), 'aria-label': 'Bold', class: 'a', className: 'b' });
		const button = screen.getByRole('button', { name: 'Bold' });
		expect(button).toHaveClass('a');
		expect(button).toHaveClass('b');
	});

	it('merges className onto the ToggleGroup root and its items', () => {
		render(ToggleGroupHarness, { className: 'group-alias', itemClassName: 'item-alias' });
		expect(screen.getByRole('group')).toHaveClass('group-alias');
		expect(screen.getByRole('button', { name: 'Bold' })).toHaveClass('item-alias');
	});
});

describe('ToggleGroup roving tab stop', () => {
	const tabbable = () =>
		screen.getAllByRole('button').filter((button) => button.getAttribute('tabindex') === '0');
	const threeItems = (disabledFirst = false) => [
		{ value: 'left', label: 'Left', disabled: disabledFirst },
		{ value: 'center', label: 'Center' },
		{ value: 'right', label: 'Right' }
	];

	it('gives the group one tab stop on the first enabled item when nothing is pressed', () => {
		render(ToggleGroupHarness, { items: threeItems(true) });

		expect(tabbable()).toEqual([screen.getByRole('button', { name: 'Center' })]);
		expect(screen.getByRole('button', { name: 'Right' })).toHaveAttribute('tabindex', '-1');
	});

	it('starts the tab stop on the first item even when a later one is pressed, like Base UI 1.4.1', () => {
		render(ToggleGroupHarness, { items: threeItems(), defaultValue: ['right'] });

		expect(tabbable()).toEqual([screen.getByRole('button', { name: 'Left' })]);
	});

	it('orders the tab stop by DOM position when an item is added at the front', async () => {
		const view = render(ToggleGroupHarness, { items: threeItems().slice(1) });
		expect(tabbable()).toEqual([screen.getByRole('button', { name: 'Center' })]);

		await view.rerender({ items: threeItems() });
		expect(tabbable()).toEqual([screen.getByRole('button', { name: 'Left' })]);
	});

	it('moves the tab stop to the new first item when items are reordered', async () => {
		const view = render(ToggleReorderHarness, {
			items: [
				{ label: 'A', value: 'a' },
				{ label: 'B', value: 'b' }
			]
		});
		expect(tabbable()).toEqual([screen.getByRole('button', { name: 'A' })]);

		await view.rerender({
			items: [
				{ label: 'B', value: 'b' },
				{ label: 'A', value: 'a' }
			]
		});
		expect(tabbable()).toEqual([screen.getByRole('button', { name: 'B' })]);
	});

	it('keeps exactly one tab stop when an item value changes after mount', async () => {
		const view = render(ToggleReorderHarness, {
			items: [
				{ label: 'A', value: 'a' },
				{ label: 'B', value: 'b' }
			]
		});

		await view.rerender({
			items: [
				{ label: 'A', value: 'x' },
				{ label: 'B', value: 'b' }
			]
		});
		expect(tabbable()).toEqual([screen.getByRole('button', { name: 'A' })]);
	});

	it('moves the tab stop with focus and skips disabled items', async () => {
		render(ToggleGroupHarness, { items: threeItems(true), defaultValue: ['center'] });
		const center = screen.getByRole('button', { name: 'Center' });
		const right = screen.getByRole('button', { name: 'Right' });

		center.focus();
		await fireEvent.keyDown(center, { key: 'ArrowRight' });
		expect(right).toHaveFocus();
		expect(tabbable()).toEqual([right]);

		// Looping skips the disabled first item.
		await fireEvent.keyDown(right, { key: 'ArrowRight' });
		expect(center).toHaveFocus();
		expect(tabbable()).toEqual([center]);
	});

	it('leaves a standalone toggle in the normal tab order', () => {
		render(Toggle, { children: label('Bold'), 'aria-label': 'Bold' });

		expect(screen.getByRole('button', { name: 'Bold' })).not.toHaveAttribute('tabindex');
	});
});

// Base UI merges consumer handlers with its own: the consumer runs first, then
// the internal logic unless the consumer opted out (preventBaseUIHandler; the
// DOM stand-in here is event.preventDefault()).
describe('consumer event handlers', () => {
	it('keeps toggling when the consumer passes onclick to a Toggle', async () => {
		const onclick = vi.fn();
		const onPressedChange = vi.fn();
		render(Toggle, { children: label('Bold'), 'aria-label': 'Bold', onclick, onPressedChange });

		const button = screen.getByRole('button', { name: 'Bold' });
		await fireEvent.click(button);
		expect(onclick).toHaveBeenCalledTimes(1);
		expect(onPressedChange).toHaveBeenCalledWith(true, expect.anything());
		expect(button).toHaveAttribute('aria-pressed', 'true');
	});

	it('skips the toggle when the consumer onclick prevents default', async () => {
		const onPressedChange = vi.fn();
		render(Toggle, {
			children: label('Bold'),
			'aria-label': 'Bold',
			onclick: (event: MouseEvent) => event.preventDefault(),
			onPressedChange
		});

		await fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
		expect(onPressedChange).not.toHaveBeenCalled();
	});

	it('keeps selecting when the consumer passes onclick to a ToggleGroupItem', async () => {
		const itemOnclick = vi.fn();
		const onValueChange = vi.fn();
		render(ToggleGroupHarness, { itemOnclick, onValueChange });

		const bold = screen.getByRole('button', { name: 'Bold' });
		await fireEvent.click(bold);
		expect(itemOnclick).toHaveBeenCalledTimes(1);
		expect(onValueChange).toHaveBeenCalledWith(['bold'], expect.anything());
		expect(bold).toHaveAttribute('aria-pressed', 'true');
	});

	it('keeps arrow-key navigation when the consumer passes onkeydown to a ToggleGroup', async () => {
		const onkeydown = vi.fn();
		render(ToggleGroupHarness, { onkeydown });
		const bold = screen.getByRole('button', { name: 'Bold' });
		const italic = screen.getByRole('button', { name: 'Italic' });

		bold.focus();
		await fireEvent.keyDown(bold, { key: 'ArrowRight' });
		expect(onkeydown).toHaveBeenCalledTimes(1);
		expect(italic).toHaveFocus();
		await fireEvent.keyDown(italic, { key: 'Home' });
		expect(bold).toHaveFocus();
	});

	it('skips navigation when the consumer onkeydown prevents default', async () => {
		render(ToggleGroupHarness, { onkeydown: (event: KeyboardEvent) => event.preventDefault() });
		const bold = screen.getByRole('button', { name: 'Bold' });

		bold.focus();
		await fireEvent.keyDown(bold, { key: 'ArrowRight' });
		expect(bold).toHaveFocus();
	});
});

// Base UI 1.4.1 calls onPressedChange(pressed, eventDetails) for every toggle,
// grouped or not. A standalone toggle skips its state change on cancel(); in a
// group the group commits first (its onValueChange can cancel), then the item's
// onPressedChange runs with the same details and cannot block the group.
describe('change event details', () => {
	it('passes Base UI-style event details to onPressedChange', async () => {
		const onPressedChange = vi.fn();
		render(Toggle, { children: label('Bold'), 'aria-label': 'Bold', onPressedChange });
		const button = screen.getByRole('button', { name: 'Bold' });

		await fireEvent.click(button);
		const [pressed, details] = onPressedChange.mock.calls[0]!;
		expect(pressed).toBe(true);
		expect(details.reason).toBe('none');
		expect(details.event).toBeInstanceOf(MouseEvent);
		expect(details.trigger).toBe(button);
		expect(details.isCanceled).toBe(false);
	});

	it('keeps the pressed state when onPressedChange cancels', async () => {
		render(Toggle, {
			children: label('Bold'),
			'aria-label': 'Bold',
			onPressedChange: (_pressed: boolean, details: { cancel: () => void }) => details.cancel()
		});
		const button = screen.getByRole('button', { name: 'Bold' });

		await fireEvent.click(button);
		expect(button).toHaveAttribute('aria-pressed', 'false');
	});

	it('calls onPressedChange on a ToggleGroupItem, like Base UI', async () => {
		const itemOnPressedChange = vi.fn();
		const onValueChange = vi.fn();
		render(ToggleGroupHarness, { itemOnPressedChange, onValueChange });
		const bold = screen.getByRole('button', { name: 'Bold' });

		await fireEvent.click(bold);
		expect(itemOnPressedChange).toHaveBeenCalledWith(true, expect.objectContaining({ reason: 'none' }));
		expect(onValueChange).toHaveBeenCalledWith(['bold'], expect.objectContaining({ reason: 'none' }));

		await fireEvent.click(bold);
		expect(itemOnPressedChange).toHaveBeenLastCalledWith(false, expect.anything());
	});

	it('commits the group before the item onPressedChange, which cannot block it', async () => {
		const calls: string[] = [];
		render(ToggleGroupHarness, {
			itemOnPressedChange: (_pressed: boolean, details: { cancel: () => void }) => {
				calls.push('item');
				details.cancel();
			},
			onValueChange: (value: string[]) => calls.push(`group:${value.join(',')}`)
		});
		const bold = screen.getByRole('button', { name: 'Bold' });

		await fireEvent.click(bold);
		expect(calls).toEqual(['group:bold', 'item']);
		expect(bold).toHaveAttribute('aria-pressed', 'true');
	});

	it('keeps the group selection when onValueChange cancels and tells the item', async () => {
		// Record isCanceled at call time; the details object is shared and mutable.
		const seen: boolean[] = [];
		render(ToggleGroupHarness, {
			itemOnPressedChange: (_pressed: boolean, details: { isCanceled: boolean }) =>
				seen.push(details.isCanceled),
			onValueChange: (_value: string[], details: { cancel: () => void }) => details.cancel()
		});
		const bold = screen.getByRole('button', { name: 'Bold' });

		await fireEvent.click(bold);
		expect(bold).toHaveAttribute('aria-pressed', 'false');
		expect(seen).toEqual([true]);
	});
});

describe('ToggleGroupItem value', () => {
	it('is optional and falls back to a generated id, like Base UI', async () => {
		const onValueChange = vi.fn();
		render(ToggleGroupHarness, {
			items: [{ label: 'Auto' }, { value: 'bold', label: 'Bold' }],
			onValueChange
		});
		const auto = screen.getByRole('button', { name: 'Auto' });
		const bold = screen.getByRole('button', { name: 'Bold' });

		await fireEvent.click(auto);
		const [value] = onValueChange.mock.calls[0]!;
		expect(value).toHaveLength(1);
		expect(value[0]).toEqual(expect.any(String));
		expect(value[0]).not.toBe('');
		expect(auto).toHaveAttribute('aria-pressed', 'true');

		await fireEvent.click(bold);
		expect(auto).toHaveAttribute('aria-pressed', 'false');
		expect(bold).toHaveAttribute('aria-pressed', 'true');
	});
});

// Base UI 1.4.1's composite root ignores arrow, Home, and End keys while Shift,
// Control, Alt, or Meta is held, and only when it moves focus does it call
// preventDefault() and stopPropagation().
describe('ToggleGroup keyboard modifiers and propagation', () => {
	function trackDocumentKeys() {
		const seen: string[] = [];
		const listener = (event: KeyboardEvent) => seen.push(event.key);
		document.addEventListener('keydown', listener);
		return { seen, stop: () => document.removeEventListener('keydown', listener) };
	}

	for (const modifier of ['altKey', 'metaKey', 'ctrlKey', 'shiftKey'] as const) {
		it(`leaves arrows and Home/End alone while ${modifier} is held`, async () => {
			render(ToggleGroupHarness);
			const bold = screen.getByRole('button', { name: 'Bold' });
			const italic = screen.getByRole('button', { name: 'Italic' });
			const keys = trackDocumentKeys();

			bold.focus();
			expect(await fireEvent.keyDown(bold, { key: 'ArrowRight', [modifier]: true })).toBe(true);
			expect(bold).toHaveFocus();
			italic.focus();
			expect(await fireEvent.keyDown(italic, { key: 'Home', [modifier]: true })).toBe(true);
			expect(italic).toHaveFocus();
			expect(keys.seen).toEqual(['ArrowRight', 'Home']);
			keys.stop();
		});
	}

	it('stops propagation and prevents default only when focus moves', async () => {
		render(ToggleGroupHarness, { loopFocus: false });
		const bold = screen.getByRole('button', { name: 'Bold' });
		const italic = screen.getByRole('button', { name: 'Italic' });
		const keys = trackDocumentKeys();

		bold.focus();
		expect(await fireEvent.keyDown(bold, { key: 'ArrowRight' })).toBe(false);
		expect(italic).toHaveFocus();
		// At the end without loopFocus nothing moves, so the key passes through.
		expect(await fireEvent.keyDown(italic, { key: 'ArrowRight' })).toBe(true);
		expect(italic).toHaveFocus();
		expect(keys.seen).toEqual(['ArrowRight']);
		keys.stop();
	});
});

// Base UI 1.4.1 maps true state to empty data attributes: Toggle state is
// { pressed, disabled }; ToggleGroup state is { disabled, multiple, orientation },
// its composite root also adds aria-orientation, which the port leaves out:
// ARIA does not allow it on role="group" (data-orientation carries it).
describe('Base UI state attributes', () => {
	it('renders data-pressed and data-disabled on a Toggle like Base UI', async () => {
		const view = render(Toggle, { children: label('Bold'), 'aria-label': 'Bold', defaultPressed: true });
		const button = screen.getByRole('button', { name: 'Bold' });
		expect(button).toHaveAttribute('data-pressed', '');
		expect(button).not.toHaveAttribute('data-disabled');

		await view.rerender({ children: label('Bold'), 'aria-label': 'Bold', disabled: true });
		expect(button).toHaveAttribute('data-disabled', '');
	});

	it('renders data-multiple, data-disabled and data-orientation (not aria-orientation) on a ToggleGroup', () => {
		const single = render(ToggleGroupHarness);
		const group = screen.getByRole('group');
		expect(group).toHaveAttribute('data-orientation', 'horizontal');
		expect(group).not.toHaveAttribute('aria-orientation');
		expect(group).not.toHaveAttribute('data-multiple');
		expect(group).not.toHaveAttribute('data-disabled');
		single.unmount();

		render(ToggleGroupHarness, { multiple: true, disabled: true, orientation: 'vertical' });
		const other = screen.getByRole('group');
		expect(other).toHaveAttribute('data-multiple', '');
		expect(other).toHaveAttribute('data-disabled', '');
		expect(other).toHaveAttribute('data-orientation', 'vertical');
		expect(other).not.toHaveAttribute('aria-orientation');
		expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('data-disabled', '');
	});
});

// Class lists copied verbatim from upstream apps/v4/components/ui/toggle.tsx
// (extend-hq/ui@54adccfb). cva joins base, size, then variant.
const UPSTREAM_TOGGLE_BASE =
	"relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border text-base font-medium whitespace-nowrap text-foreground transition-shadow outline-none select-none before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 data-pressed:bg-input/64 data-pressed:text-accent-foreground sm:text-sm pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 [&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:shrink-0 [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4";
const UPSTREAM_TOGGLE_SIZES = {
	default: 'h-9 min-w-9 px-[calc(--spacing(2)-1px)] sm:h-8 sm:min-w-8',
	lg: 'h-10 min-w-10 px-[calc(--spacing(2.5)-1px)] sm:h-9 sm:min-w-9',
	sm: 'h-8 min-w-8 px-[calc(--spacing(1.5)-1px)] sm:h-7 sm:min-w-7'
} as const;
const UPSTREAM_TOGGLE_VARIANTS = {
	default: 'border-transparent',
	outline:
		'border-input bg-background shadow-xs/5 not-dark:bg-clip-padding not-disabled:not-active:not-data-pressed:before:shadow-[0_1px_--theme(--color-black/4%)] dark:bg-input/32 dark:not-disabled:before:shadow-[0_-1px_--theme(--color-white/2%)] dark:not-disabled:not-active:not-data-pressed:before:shadow-[0_-1px_--theme(--color-white/6%)] dark:hover:bg-input/64 dark:data-pressed:bg-input [:disabled,:active,[data-pressed]]:shadow-none'
} as const;

describe('upstream class contract', () => {
	it('toggleVariants emits upstream base, size and variant classes verbatim', () => {
		for (const size of ['default', 'lg', 'sm'] as const) {
			for (const variant of ['default', 'outline'] as const) {
				expect(toggleVariants({ size, variant })).toBe(
					`${UPSTREAM_TOGGLE_BASE} ${UPSTREAM_TOGGLE_SIZES[size]} ${UPSTREAM_TOGGLE_VARIANTS[variant]}`
				);
			}
		}
		expect(toggleVariants()).toBe(
			`${UPSTREAM_TOGGLE_BASE} ${UPSTREAM_TOGGLE_SIZES.default} ${UPSTREAM_TOGGLE_VARIANTS.default}`
		);
	});

	it('Toggle and ToggleGroupItem roots carry the before-pseudo, touch target and icon classes', () => {
		render(Toggle, { children: label('Bold'), 'aria-label': 'Bold', variant: 'outline', size: 'lg' });
		const toggle = screen.getByRole('button', { name: 'Bold' });
		const expected = `${UPSTREAM_TOGGLE_BASE} ${UPSTREAM_TOGGLE_SIZES.lg} ${UPSTREAM_TOGGLE_VARIANTS.outline}`;
		for (const token of expected.split(' ')) expect(toggle.classList.contains(token), token).toBe(true);

		render(ToggleGroupItem, { value: 'italic', 'aria-label': 'Italic', size: 'sm' });
		const item = screen.getByRole('button', { name: 'Italic' });
		expect(item).toHaveAttribute('data-slot', 'toggle-group-item');
		for (const token of `${UPSTREAM_TOGGLE_BASE} ${UPSTREAM_TOGGLE_SIZES.sm}`.split(' ')) {
			expect(item.classList.contains(token), token).toBe(true);
		}
	});

	it('ToggleGroupItem takes className, variant and size like upstream', () => {
		render(ToggleGroupItem, {
			value: 'under',
			'aria-label': 'Underline',
			className: 'item-extra',
			variant: 'outline',
			size: 'lg'
		});
		const item = screen.getByRole('button', { name: 'Underline' });
		const expected = `${UPSTREAM_TOGGLE_SIZES.lg} ${UPSTREAM_TOGGLE_VARIANTS.outline} item-extra`;
		for (const token of expected.split(' ')) expect(item.classList.contains(token), token).toBe(true);
	});

	it('toggleGroupVariants matches upstream and spacing="none" joins items like a Group', () => {
		expect(toggleGroupVariants()).toBe('inline-flex w-fit flex-row gap-1');
		expect(toggleGroupVariants({ orientation: 'vertical', spacing: 'none' })).toBe(
			'inline-flex w-fit flex-col'
		);
		render(ToggleGroupHarness, { 'aria-label': 'Joined', spacing: 'none' });
		const group = screen.getByRole('group', { name: 'Joined' });
		for (const token of ['*:data-slot:has-[~[data-slot]]:rounded-e-none', '*:pointer-coarse:after:min-w-auto']) {
			expect(group.classList.contains(token), token).toBe(true);
		}
		expect(group).toHaveAttribute('data-spacing', 'none');
	});
});

// Base UI 1.4.1's Toggle destructures and drops `type` and `form`: a toggle is
// always type="button" and never joins a form.
describe('Toggle type and form', () => {
	it('stays type="button" and drops form, so it never submits, like Base UI', async () => {
		const onsubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
		const form = document.createElement('form');
		form.id = 'f1';
		form.addEventListener('submit', onsubmit);
		document.body.append(form);
		render(Toggle, {
			target: form,
			props: { children: label('Bold'), 'aria-label': 'Bold', type: 'submit', form: 'f1' }
		});
		const button = screen.getByRole('button', { name: 'Bold' });

		expect(button).toHaveAttribute('type', 'button');
		expect(button).not.toHaveAttribute('form');
		await fireEvent.click(button);
		expect(onsubmit).not.toHaveBeenCalled();
		expect(button).toHaveAttribute('aria-pressed', 'true');
		form.remove();
	});

	it('drops type and form on a ToggleGroupItem too', () => {
		render(ToggleGroupItem, { value: 'bold', type: 'submit', form: 'f1', 'aria-label': 'Bold' });
		const button = screen.getByRole('button', { name: 'Bold' });
		expect(button).toHaveAttribute('type', 'button');
		expect(button).not.toHaveAttribute('form');
	});
});
