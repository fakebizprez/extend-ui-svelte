// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, tick } from 'svelte';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import ColorPicker from './ColorPicker.svelte';
import { ColorPickerPanel } from './index.js';

// jsdom has no canvas: keep color parsing and the picker plane on their guarded paths.
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null as never);

function iconSnippet() {
	return createRawSnippet(() => ({ render: () => '<span data-testid="icon">icon</span>' }));
}

describe('ColorPicker', () => {
	it('renders the input variant by default with the formatted value', () => {
		render(ColorPicker, { value: '#FF0000' });

		expect(screen.getByRole('button', { name: 'Choose color' })).toBeInTheDocument();
		expect(screen.getByLabelText('Choose color value')).toHaveValue('FF0000');
	});

	it('falls back to the upstream default color when uncontrolled', () => {
		render(ColorPicker);

		expect(screen.getByLabelText('Choose color value')).toHaveValue('111827');
	});

	it('honors a custom label and default format', () => {
		render(ColorPicker, { value: '#111827', label: 'Accent', defaultFormat: 'rgb' });

		expect(screen.getByRole('button', { name: 'Accent' })).toBeInTheDocument();
		expect(screen.getByLabelText('Accent value')).toHaveValue('17 24 39');
	});

	it('uses the swatch variant when the color prop is set', () => {
		render(ColorPicker, { color: '#FF0000' });

		expect(screen.getByRole('button', { name: 'Choose color' })).toBeInTheDocument();
		expect(screen.queryByLabelText('Choose color value')).not.toBeInTheDocument();
	});

	it('opens and closes the panel from the trigger', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'swatch' });
		const trigger = screen.getByRole('button', { name: 'Choose color' });

		expect(screen.queryByLabelText('Color value')).not.toBeInTheDocument();
		await fireEvent.click(trigger);
		expect(screen.getByLabelText('Color value')).toBeInTheDocument();
		await fireEvent.click(trigger);
		expect(screen.queryByLabelText('Color value')).not.toBeInTheDocument();
	});

	it('closes the panel on Escape', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'swatch' });

		await fireEvent.click(screen.getByRole('button', { name: 'Choose color' }));
		expect(screen.getByLabelText('Color value')).toBeInTheDocument();
		await fireEvent.keyDown(screen.getByLabelText('Color value'), { key: 'Escape' });
		expect(screen.queryByLabelText('Color value')).not.toBeInTheDocument();
	});

	it('behaves like the upstream Popover: expanded state, focus in, Escape, focus back', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'swatch' });
		const trigger = screen.getByRole('button', { name: 'Choose color' });
		expect(trigger).toHaveAttribute('aria-expanded', 'false');
		expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
		expect(trigger).not.toHaveAttribute('aria-controls');

		trigger.focus();
		await fireEvent.click(trigger);
		await tick();
		const dialog = screen.getByRole('dialog', { name: 'Choose color panel' });
		expect(trigger).toHaveAttribute('aria-expanded', 'true');
		expect(trigger).toHaveAttribute('aria-controls', dialog.id);
		// Focus moves to the first tabbable element in the panel.
		expect(screen.getByRole('button', { name: 'Chroma and lightness' })).toHaveFocus();

		await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(trigger).toHaveAttribute('aria-expanded', 'false');
		expect(trigger).toHaveFocus();
	});

	it('closes on Escape even while focus is on the trigger', async () => {
		render(ColorPicker, { value: '#FF0000' });
		const trigger = screen.getByRole('button', { name: 'Choose color' });

		await fireEvent.click(trigger);
		await tick();
		trigger.focus();
		await fireEvent.keyDown(trigger, { key: 'Escape' });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('closes on an outside press, stays open for presses inside, and returns focus', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'swatch' });
		const trigger = screen.getByRole('button', { name: 'Choose color' });

		await fireEvent.click(trigger);
		await tick();
		await fireEvent.pointerDown(screen.getByLabelText('Color format'));
		expect(screen.getByRole('dialog')).toBeInTheDocument();

		await fireEvent.pointerDown(document.body);
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		await new Promise((resolve) => setTimeout(resolve));
		expect(trigger).toHaveFocus();
	});

	it('leaves focus on the element an outside press focused', async () => {
		const outside = document.createElement('button');
		document.body.append(outside);
		render(ColorPicker, { value: '#FF0000', variant: 'swatch' });

		await fireEvent.click(screen.getByRole('button', { name: 'Choose color' }));
		await tick();
		await fireEvent.pointerDown(outside);
		outside.focus();
		await new Promise((resolve) => setTimeout(resolve));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(outside).toHaveFocus();
		outside.remove();
	});

	it('closes when focus tabs out of the panel, like a non-modal Popover', async () => {
		const outside = document.createElement('button');
		document.body.append(outside);
		render(ColorPicker, { value: '#FF0000', variant: 'swatch' });

		await fireEvent.click(screen.getByRole('button', { name: 'Choose color' }));
		await tick();
		const plane = screen.getByRole('button', { name: 'Chroma and lightness' });
		await fireEvent.focusOut(plane, { relatedTarget: screen.getByLabelText('Color format') });
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		await fireEvent.focusOut(plane, { relatedTarget: outside });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		outside.remove();
	});

	it('commits typed colors as uppercase hex through onChange', async () => {
		const onChange = vi.fn();
		render(ColorPicker, { value: '#FF0000', onChange });

		const field = screen.getByLabelText('Choose color value');
		await fireEvent.input(field, { target: { value: '#00ff00' } });
		await fireEvent.blur(field);
		expect(onChange).toHaveBeenCalledWith('#00FF00');
	});

	it('ignores invalid typed colors', async () => {
		const onChange = vi.fn();
		render(ColorPicker, { value: '#FF0000', onChange });

		const field = screen.getByLabelText('Choose color value');
		await fireEvent.input(field, { target: { value: 'zzz' } });
		await fireEvent.blur(field);
		expect(onChange).not.toHaveBeenCalled();
		expect(field).toHaveValue('FF0000');
	});

	it('follows the controlled value when the parent updates it', async () => {
		const view = render(ColorPicker, { value: '#FF0000' });
		expect(screen.getByLabelText('Choose color value')).toHaveValue('FF0000');

		await view.rerender({ value: '#00FF00' });
		expect(screen.getByLabelText('Choose color value')).toHaveValue('00FF00');
	});

	it('switches the displayed format from the panel select', async () => {
		render(ColorPicker, { value: '#111827', variant: 'panel' });

		await fireEvent.change(screen.getByLabelText('Color format'), { target: { value: 'rgb' } });
		expect(screen.getByLabelText('Color value')).toHaveValue('17 24 39');

		await fireEvent.change(screen.getByLabelText('Color format'), { target: { value: 'hex' } });
		expect(screen.getByLabelText('Color value')).toHaveValue('111827');
	});

	it('commits channel edits per color model', async () => {
		const onChange = vi.fn();
		render(ColorPicker, { value: '#000000', variant: 'panel', onChange });

		const red = screen.getByLabelText('Red');
		expect(red).toHaveValue('0');
		await fireEvent.input(red, { target: { value: '255' } });
		await fireEvent.blur(red);
		expect(onChange).toHaveBeenCalledWith('#FF0000');

		expect(screen.getByLabelText('HSL hue')).toBeInTheDocument();
		expect(screen.getByLabelText('OKLCH lightness')).toBeInTheDocument();
	});

	it('keeps the HSL hue when the color passes through gray, like upstream', async () => {
		const onChange = vi.fn();
		render(ColorPicker, { value: '#FF0000', variant: 'panel', onChange });

		const saturation = screen.getByLabelText('HSL saturation');
		await fireEvent.input(saturation, { target: { value: '0' } });
		await fireEvent.blur(saturation);
		expect(onChange).toHaveBeenLastCalledWith('#808080');
		expect(screen.getByLabelText('HSL hue')).toHaveValue('0.0');

		await fireEvent.input(saturation, { target: { value: '100' } });
		await fireEvent.blur(saturation);
		expect(onChange).toHaveBeenLastCalledWith('#FF0000');
	});

	it('steps channel values with the arrow keys', async () => {
		const onChange = vi.fn();
		render(ColorPicker, { value: '#000000', variant: 'panel', onChange });

		await fireEvent.keyDown(screen.getByLabelText('Green'), { key: 'ArrowUp' });
		expect(onChange).toHaveBeenCalledWith('#000100');
	});

	it('adjusts hue and opacity from the panel sliders', async () => {
		const onChange = vi.fn();
		render(ColorPicker, { value: '#FF0000', variant: 'panel', showAlpha: true, onChange });

		const hue = screen.getByRole('slider', { name: 'Hue' });
		expect(hue).toHaveAttribute('aria-valuemax', '360');
		await fireEvent.keyDown(hue, { key: 'ArrowDown' });
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange.mock.calls[0]![0]).toMatch(/^#[0-9A-F]{6}$/);

		const opacity = screen.getByRole('slider', { name: 'Opacity' });
		await fireEvent.keyDown(opacity, { key: 'ArrowDown' });
		expect(onChange).toHaveBeenCalledTimes(2);
		expect(onChange.mock.calls[1]![0]).toMatch(/^#[0-9A-F]{8}$/);
	});

	it('renders the panel variant inline without a trigger', () => {
		const { container } = render(ColorPicker, { value: '#FF0000', variant: 'panel' });

		expect(screen.getByLabelText('Color value')).toBeInTheDocument();
		expect(container.querySelector('[data-color-picker-trigger]')).toBeNull();
	});

	it('disables the trigger and fields when disabled', async () => {
		const onChange = vi.fn();
		render(ColorPicker, { value: '#FF0000', variant: 'swatch', disabled: true, onChange });

		const trigger = screen.getByRole('button', { name: 'Choose color' });
		expect(trigger).toBeDisabled();
		await fireEvent.click(trigger);
		expect(screen.queryByLabelText('Color value')).not.toBeInTheDocument();
		expect(onChange).not.toHaveBeenCalled();
	});

	it('disables only the channel and opacity fields in a disabled panel, like upstream', () => {
		render(ColorPicker, { value: '#FF0000', variant: 'panel', disabled: true, showAlpha: true });

		for (const name of ['Red', 'HSL hue', 'OKLCH lightness']) {
			expect(screen.getByLabelText(name)).toBeDisabled();
		}
		expect(screen.getByLabelText('Opacity', { selector: 'input' })).toBeDisabled();

		// Upstream passes `disabled` only to the channel groups and the opacity field.
		expect(screen.getByRole('button', { name: 'Chroma and lightness' })).toBeEnabled();
		expect(screen.getByRole('slider', { name: 'Hue' })).toBeEnabled();
		expect(screen.getByRole('slider', { name: 'Opacity' })).toBeEnabled();
		expect(screen.getByLabelText('Color value')).toBeEnabled();
		expect(screen.getByLabelText('Color format')).toBeEnabled();
		for (const copy of screen.getAllByRole('button', { name: 'Copy color' })) {
			expect(copy).toBeEnabled();
		}
	});

	it('labels the panel opacity field "Opacity", like upstream', () => {
		render(ColorPicker, { value: '#FF000080', variant: 'panel', showAlpha: true });

		expect(screen.getByLabelText('Opacity', { selector: 'input' })).toHaveValue('50');
		expect(screen.queryByLabelText('Panel opacity')).not.toBeInTheDocument();
	});

	it('renders the rainbow trigger and custom icons', () => {
		const rainbow = render(ColorPicker, { value: '#FF0000', variant: 'swatch', rainbowTrigger: true });
		expect(rainbow.container.querySelector('span[style*="conic-gradient"]')).not.toBeNull();
		rainbow.unmount();

		render(ColorPicker, {
			value: '#FF0000',
			variant: 'swatch',
			icon: iconSnippet() as never
		});
		expect(screen.getByTestId('icon')).toBeInTheDocument();
	});

	it('forwards trigger mouse and pointer down handlers', async () => {
		const onTriggerMouseDown = vi.fn();
		const onTriggerPointerDown = vi.fn();
		render(ColorPicker, {
			value: '#FF0000',
			variant: 'swatch',
			onTriggerMouseDown,
			onTriggerPointerDown
		});

		const trigger = screen.getByRole('button', { name: 'Choose color' });
		await fireEvent.mouseDown(trigger);
		await fireEvent.pointerDown(trigger);
		expect(onTriggerMouseDown).toHaveBeenCalledTimes(1);
		expect(onTriggerPointerDown).toHaveBeenCalledTimes(1);
	});

	it('reflects the parent dark-mode flag and never fires onIsDarkChange itself', async () => {
		const onIsDarkChange = vi.fn();
		const { container, rerender } = render(ColorPicker, { value: '#FF0000', isDark: false });

		expect(container.firstElementChild).not.toHaveClass('dark');
		await rerender({ value: '#FF0000', isDark: true, onIsDarkChange });
		expect(container.firstElementChild).toHaveClass('dark');

		await fireEvent.click(screen.getByRole('button', { name: 'Choose color' }));
		expect(onIsDarkChange).not.toHaveBeenCalled();
	});
});

describe('ColorPickerPanel', () => {
	it('renders an inline panel bound to color and onChange', async () => {
		const onChange = vi.fn();
		const { container } = render(ColorPickerPanel, {
			color: '#00FF00',
			label: 'Fill',
			onChange
		});

		expect(screen.getByLabelText('Color value')).toHaveValue('00FF00');
		expect(container.querySelector('[data-color-picker-trigger]')).toBeNull();

		const blue = screen.getByLabelText('Blue');
		await fireEvent.input(blue, { target: { value: '255' } });
		await fireEvent.blur(blue);
		expect(onChange).toHaveBeenCalledWith('#00FFFF');
	});
});

describe('ColorPicker className alias', () => {
	it('merges className and class onto the input-variant root', () => {
		render(ColorPicker, { value: '#FF0000', class: 'a', className: 'b' });
		const root = screen.getByLabelText('Choose color value').closest('[data-slot="color-picker"]');
		expect(root).toHaveClass('a');
		expect(root).toHaveClass('b');
	});

	it('merges className onto the swatch trigger and the panel root', () => {
		const swatch = render(ColorPicker, { color: '#FF0000', className: 'swatch-alias' });
		expect(screen.getByRole('button', { name: 'Choose color' })).toHaveClass('swatch-alias');
		swatch.unmount();

		const { container } = render(ColorPickerPanel, {
			color: '#FF0000',
			label: 'Fill',
			onChange: () => {},
			className: 'panel-alias'
		});
		expect(container.firstElementChild).toHaveClass('panel-alias');
	});
});

// Upstream's DraftInput copies the CSS color (formatCssColor) when the whole
// value field is selected; a partial selection copies the selected text natively.
describe('ColorPicker copy', () => {
	async function copyFrom(field: HTMLInputElement, start = 0, end = field.value.length) {
		field.focus();
		field.setSelectionRange(start, end);
		const setData = vi.fn();
		const notPrevented = await fireEvent.copy(field, { clipboardData: { setData } });
		return { setData, notPrevented };
	}

	it('copies the full CSS color from a fully selected panel value field', async () => {
		render(ColorPicker, { value: '#FF7FFF', variant: 'panel', defaultFormat: 'rgb' });

		const { setData, notPrevented } = await copyFrom(screen.getByLabelText('Color value') as HTMLInputElement);
		expect(notPrevented).toBe(false);
		expect(setData).toHaveBeenCalledWith('text/plain', 'rgb(255, 127, 255)');
	});

	it('keeps the # and alpha when copying hex from the input variant', async () => {
		render(ColorPicker, { value: '#FF7FFF80', showAlpha: true });

		const { setData } = await copyFrom(screen.getByLabelText('Choose color value') as HTMLInputElement);
		expect(setData).toHaveBeenCalledWith('text/plain', '#FF7FFF80');
	});

	it('leaves a partial selection to the browser', async () => {
		render(ColorPicker, { value: '#FF7FFF', variant: 'panel' });

		const { setData, notPrevented } = await copyFrom(
			screen.getByLabelText('Color value') as HTMLInputElement,
			0,
			2
		);
		expect(notPrevented).toBe(true);
		expect(setData).not.toHaveBeenCalled();
	});

	it('copies channel fields as plain text, like upstream', async () => {
		render(ColorPicker, { value: '#FF7FFF', variant: 'panel' });

		const { setData, notPrevented } = await copyFrom(screen.getByLabelText('Red') as HTMLInputElement);
		expect(notPrevented).toBe(true);
		expect(setData).not.toHaveBeenCalled();
	});
});

function rect(x: number, y: number, width: number, height: number): DOMRect {
	return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) };
}

// Upstream renders the panel in a Base UI Popover portaled to document.body,
// anchored with side "bottom", sideOffset 8, and align "end" (swatch) or
// "start" (the whole input field). jsdom has no layout, so anchors get a
// stubbed rect, the popup measures 0×0, and the viewport is 1024×768.
describe('ColorPicker floating popover', () => {
	it('portals the panel to the body and anchors it under the swatch, aligned to its end', async () => {
		const { container } = render(ColorPicker, { value: '#FF0000', variant: 'swatch' });
		const trigger = screen.getByRole('button', { name: 'Choose color' });
		vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(100, 50, 32, 32));

		await fireEvent.click(trigger);
		await tick();
		const dialog = screen.getByRole('dialog', { name: 'Choose color panel' });
		expect(container.contains(dialog)).toBe(false);
		expect(dialog).toHaveAttribute('data-slot', 'popover-popup');
		expect(dialog.querySelector('[data-slot="popover-viewport"]')).not.toBeNull();

		const positioner = dialog.parentElement!;
		expect(positioner).toHaveAttribute('data-slot', 'popover-positioner');
		expect(positioner.parentElement).toBe(document.body);
		expect(positioner).toHaveAttribute('data-side', 'bottom');
		expect(positioner).toHaveAttribute('data-align', 'end');
		// The popup's end edge meets the trigger's, 8px below it.
		expect(positioner.style.transform).toBe('translate(132px, 90px)');

		await fireEvent.click(trigger);
		expect(positioner.isConnected).toBe(false);
	});

	it('anchors the input variant panel to the whole field, aligned to its start', async () => {
		render(ColorPicker, { value: '#FF0000' });
		const field = screen.getByLabelText('Choose color value').closest('[data-slot="color-picker"]')!;
		vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(rect(40, 200, 300, 40));

		await fireEvent.click(screen.getByRole('button', { name: 'Choose color' }));
		await tick();
		const positioner = screen.getByRole('dialog').parentElement!;
		expect(positioner).toHaveAttribute('data-align', 'start');
		expect(positioner.style.transform).toBe('translate(40px, 248px)');
	});

	it('flips above the trigger when there is no room below', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'swatch' });
		const trigger = screen.getByRole('button', { name: 'Choose color' });
		vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(100, 740, 32, 32));

		await fireEvent.click(trigger);
		await tick();
		const positioner = screen.getByRole('dialog').parentElement!;
		expect(positioner).toHaveAttribute('data-side', 'top');
		expect(positioner.style.transform).toBe('translate(132px, 732px)');
	});

	it('carries the parent dark mode into the portaled panel', async () => {
		render(ColorPicker, { value: '#FF0000', isDark: true });

		await fireEvent.click(screen.getByRole('button', { name: 'Choose color' }));
		await tick();
		expect(screen.getByRole('dialog').parentElement).toHaveClass('dark');
	});

	it('keeps the panel next to its trigger in the Tab order, like Base UI', async () => {
		render(ColorPicker, { value: '#FF0000' });
		const trigger = screen.getByRole('button', { name: 'Choose color' });
		trigger.focus();
		await fireEvent.click(trigger);
		await tick();
		const plane = screen.getByRole('button', { name: 'Chroma and lightness' });
		expect(plane).toHaveFocus();

		// Shift+Tab from the first control returns to the trigger; the panel stays open.
		expect(await fireEvent.keyDown(plane, { key: 'Tab', shiftKey: true })).toBe(false);
		expect(trigger).toHaveFocus();
		expect(screen.getByRole('dialog')).toBeInTheDocument();

		// Tab from the trigger enters the panel again.
		expect(await fireEvent.keyDown(trigger, { key: 'Tab' })).toBe(false);
		expect(plane).toHaveFocus();

		// Tab from the last control leaves for the control after the trigger and closes.
		const format = screen.getByLabelText('Color format');
		format.focus();
		await fireEvent.keyDown(format, { key: 'Tab' });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(screen.getByLabelText('Choose color value')).toHaveFocus();
	});

	it('leaves Tab alone inside the panel and on a closed trigger', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'swatch' });
		const trigger = screen.getByRole('button', { name: 'Choose color' });
		expect(await fireEvent.keyDown(trigger, { key: 'Tab' })).toBe(true);

		await fireEvent.click(trigger);
		await tick();
		const red = screen.getByLabelText('Red');
		expect(await fireEvent.keyDown(red, { key: 'Tab' })).toBe(true);
		expect(await fireEvent.keyDown(red, { key: 'Tab', shiftKey: true })).toBe(true);
	});

	it('closes when focus moves from the trigger to the rest of the page', async () => {
		const outside = document.createElement('button');
		document.body.append(outside);
		render(ColorPicker, { value: '#FF0000', variant: 'swatch' });
		const trigger = screen.getByRole('button', { name: 'Choose color' });

		await fireEvent.click(trigger);
		await tick();
		const plane = screen.getByRole('button', { name: 'Chroma and lightness' });
		await fireEvent.focusOut(trigger, { relatedTarget: plane });
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		await fireEvent.focusOut(trigger, { relatedTarget: outside });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		outside.remove();
	});
});

// Upstream's CopyColorButton: an outline icon-sm Button labelled "Copy color"
// beside each channel row. It writes formatCssColor(<row format>) to the
// clipboard and shows a check icon and a "Copied" tooltip for 1200ms.
describe('ColorPicker copy buttons', () => {
	let writeText: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
	});

	afterEach(() => {
		vi.useRealTimers();
		Reflect.deleteProperty(navigator, 'clipboard');
	});

	it('puts a "Copy color" button beside each channel row', () => {
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });

		const buttons = screen.getAllByRole('button', { name: 'Copy color' });
		expect(buttons).toHaveLength(3);
		['OKLCH lightness', 'HSL hue', 'Red'].forEach((channel, index) => {
			expect(buttons[index]!.parentElement).toContainElement(screen.getByLabelText(channel));
		});
		for (const button of buttons) {
			expect(button).toHaveAttribute('type', 'button');
			expect(button.querySelector('svg.lucide-copy')).not.toBeNull();
		}
	});

	it('copies each row in its own CSS format', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		const [oklch, hsl, rgb] = screen.getAllByRole('button', { name: 'Copy color' });

		await fireEvent.click(rgb!);
		expect(writeText).toHaveBeenLastCalledWith('rgb(255, 0, 0)');
		await fireEvent.click(hsl!);
		expect(writeText).toHaveBeenLastCalledWith('hsl(0, 100%, 50%)');
		await fireEvent.click(oklch!);
		expect(writeText.mock.lastCall?.[0]).toMatch(/^oklch\(62\.8\d*% 0\.25\d* 29\.2\d*\)$/);
	});

	it('includes the alpha channel when showAlpha is on', async () => {
		render(ColorPicker, { value: '#FF000080', variant: 'panel', showAlpha: true });
		const [, hsl, rgb] = screen.getAllByRole('button', { name: 'Copy color' });

		await fireEvent.click(rgb!);
		expect(writeText).toHaveBeenLastCalledWith('rgba(255, 0, 0, 0.502)');
		await fireEvent.click(hsl!);
		expect(writeText).toHaveBeenLastCalledWith('hsla(0, 100%, 50%, 0.502)');
	});

	it('shows a check icon and "Copied" for 1.2 seconds, then resets', async () => {
		vi.useFakeTimers();
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		const rgb = screen.getAllByRole('button', { name: 'Copy color' })[2]!;
		const status = within(rgb.parentElement!).getByRole('status');
		expect(status).toHaveTextContent('');

		await fireEvent.click(rgb);
		await vi.advanceTimersByTimeAsync(0);
		expect(rgb.querySelector('svg.lucide-check')).not.toBeNull();
		expect(status).toHaveTextContent('Copied');
		await fireEvent.pointerEnter(rgb);
		await vi.advanceTimersByTimeAsync(600);
		expect(screen.getByRole('tooltip')).toHaveTextContent('Copied');

		await vi.advanceTimersByTimeAsync(1200);
		expect(rgb.querySelector('svg.lucide-copy')).not.toBeNull();
		expect(status).toHaveTextContent('');
		expect(screen.getByRole('tooltip')).toHaveTextContent('Copy');
	});

	// Port deviation: upstream swallows the rejection, which looks like nothing happened.
	it('shows "Copy failed" instead of success when the clipboard refuses', async () => {
		vi.useFakeTimers();
		writeText.mockRejectedValue(new Error('denied'));
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		const rgb = screen.getAllByRole('button', { name: 'Copy color' })[2]!;
		const status = within(rgb.parentElement!).getByRole('status');

		await fireEvent.click(rgb);
		await vi.advanceTimersByTimeAsync(0);
		expect(status).toHaveTextContent('Copy failed');
		expect(rgb.querySelector('svg.lucide-check')).toBeNull();
		expect(rgb.querySelector('svg.lucide-x')).not.toBeNull();
		await fireEvent.pointerEnter(rgb);
		await vi.advanceTimersByTimeAsync(600);
		expect(screen.getByRole('tooltip')).toHaveTextContent('Copy failed');

		await vi.advanceTimersByTimeAsync(1200);
		expect(status).toHaveTextContent('');
		expect(rgb.querySelector('svg.lucide-copy')).not.toBeNull();
		expect(screen.getByRole('tooltip')).toHaveTextContent('Copy');
	});
});

// Upstream wraps the copy and eyedropper buttons in Base UI Tooltips: side
// "top", sideOffset 4, opening on hover after 600ms or at once on keyboard
// focus, and closing on leave, blur, click, or Escape.
describe('ColorPicker tooltips', () => {
	// jsdom tracks input modality for :focus-visible, like browsers: a key press
	// makes the next focus a keyboard focus.
	async function keyboardFocus(element: HTMLElement) {
		await fireEvent.keyDown(document.body, { key: 'Tab' });
		element.focus();
		await tick();
	}

	afterEach(() => {
		vi.useRealTimers();
		Reflect.deleteProperty(window, 'EyeDropper');
	});

	it('opens after the Base UI hover delay above the button and closes on leave and click', async () => {
		vi.useFakeTimers();
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		const copy = screen.getAllByRole('button', { name: 'Copy color' })[0]!;
		vi.spyOn(copy, 'getBoundingClientRect').mockReturnValue(rect(500, 300, 32, 32));

		await fireEvent.pointerEnter(copy, { pointerType: 'mouse' });
		await vi.advanceTimersByTimeAsync(599);
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
		await vi.advanceTimersByTimeAsync(1);
		const tooltip = screen.getByRole('tooltip');
		expect(tooltip).toHaveTextContent('Copy');
		expect(tooltip).toHaveAttribute('data-slot', 'tooltip-popup');
		const positioner = tooltip.parentElement!;
		expect(positioner.parentElement).toBe(document.body);
		expect(positioner).toHaveAttribute('data-side', 'top');

		await fireEvent.pointerLeave(copy, { pointerType: 'mouse' });
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

		await fireEvent.pointerEnter(copy, { pointerType: 'mouse' });
		await vi.advanceTimersByTimeAsync(600);
		await fireEvent.click(copy);
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
	});

	it('ignores touch hovers and cancels a pending open on leave', async () => {
		vi.useFakeTimers();
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		const copy = screen.getAllByRole('button', { name: 'Copy color' })[0]!;

		await fireEvent.pointerEnter(copy, { pointerType: 'touch' });
		await vi.advanceTimersByTimeAsync(600);
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

		await fireEvent.pointerEnter(copy, { pointerType: 'mouse' });
		await vi.advanceTimersByTimeAsync(300);
		await fireEvent.pointerLeave(copy, { pointerType: 'mouse' });
		await vi.advanceTimersByTimeAsync(600);
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
	});

	it('opens at once on keyboard focus and closes on Escape and blur', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		const copy = screen.getAllByRole('button', { name: 'Copy color' })[1]!;

		await keyboardFocus(copy);
		expect(screen.getByRole('tooltip')).toHaveTextContent('Copy');
		await fireEvent.keyDown(copy, { key: 'Escape' });
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

		copy.blur();
		await keyboardFocus(copy);
		expect(screen.getByRole('tooltip')).toBeInTheDocument();
		copy.blur();
		await tick();
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
	});

	it('stays closed when focus follows a pointer press', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		const copy = screen.getAllByRole('button', { name: 'Copy color' })[1]!;

		await fireEvent.pointerDown(copy);
		await fireEvent.mouseDown(copy);
		copy.focus();
		await tick();
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
	});

	it('labels the eyedropper with a tooltip instead of a title attribute', async () => {
		Object.defineProperty(window, 'EyeDropper', { configurable: true, value: class {} });
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		const eyedropper = screen.getByRole('button', { name: 'Pick color from screen' });
		expect(eyedropper).not.toHaveAttribute('title');

		await keyboardFocus(eyedropper);
		const tooltip = screen.getByRole('tooltip');
		expect(tooltip).toHaveTextContent('Pick color from screen');
		expect(tooltip).toHaveClass('whitespace-nowrap');
	});

	it('carries the parent dark mode into the portaled tooltip', async () => {
		render(ColorPicker, { value: '#FF0000', variant: 'panel', isDark: true });

		await keyboardFocus(screen.getAllByRole('button', { name: 'Copy color' })[0]!);
		expect(screen.getByRole('tooltip').parentElement).toHaveClass('dark');
	});
});

// Upstream's DraftInput keeps the whole value selected: the mouseup after a
// focus click doesn't clear the selection, and Enter or an arrow step reselects.
describe('ColorPicker focus-reselect', () => {
	const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

	it('keeps the focus selection through the mouseup that follows', async () => {
		render(ColorPicker, { value: '#FF0000' });
		const input = screen.getByLabelText('Choose color value') as HTMLInputElement;

		await fireEvent.focus(input);
		expect(await fireEvent.mouseUp(input)).toBe(false);
		expect(await fireEvent.mouseUp(input)).toBe(true);
	});

	it('reselects the value after Enter and after an arrow step', async () => {
		render(ColorPicker, { value: '#FF000080', showAlpha: true });
		const value = screen.getByLabelText('Choose color value') as HTMLInputElement;
		value.focus();
		await fireEvent.input(value, { target: { value: '#00FF00' } });
		value.setSelectionRange(2, 2);
		await fireEvent.keyDown(value, { key: 'Enter' });
		await nextFrame();
		expect([value.selectionStart, value.selectionEnd]).toEqual([0, value.value.length]);

		const opacity = screen.getByLabelText('Opacity', { selector: 'input' }) as HTMLInputElement;
		opacity.focus();
		opacity.setSelectionRange(1, 1);
		await fireEvent.keyDown(opacity, { key: 'ArrowUp' });
		await nextFrame();
		expect([opacity.selectionStart, opacity.selectionEnd]).toEqual([0, opacity.value.length]);
	});
});

// Upstream's AlphaScrubField: dragging sideways on the opacity value changes
// it by half a percent per pixel once the pointer moves 3px; a press without a
// drag focuses the field. The panel's opacity field is not scrubbable.
describe('ColorPicker opacity scrubbing', () => {
	it('scrubs the opacity by dragging on the value', async () => {
		const onChange = vi.fn();
		render(ColorPicker, { value: '#FF000080', showAlpha: true, onChange });
		const opacity = screen.getByLabelText('Opacity', { selector: 'input' });
		const field = opacity.parentElement!;
		expect(field).toHaveClass('cursor-ew-resize');

		await fireEvent.pointerDown(field, { clientX: 100, pointerId: 1, buttons: 1 });
		await fireEvent.pointerMove(field, { clientX: 102, pointerId: 1, buttons: 1 });
		expect(onChange).not.toHaveBeenCalled();
		await fireEvent.pointerMove(field, { clientX: 120, pointerId: 1, buttons: 1 });
		expect(onChange).toHaveBeenLastCalledWith('#FF00009A');
		await fireEvent.pointerMove(field, { clientX: 0, pointerId: 1, buttons: 1 });
		expect(onChange).toHaveBeenLastCalledWith('#FF000000');
		await fireEvent.pointerUp(field, { clientX: 0, pointerId: 1 });
		expect(opacity).not.toHaveFocus();

		onChange.mockClear();
		await fireEvent.pointerMove(field, { clientX: 300, pointerId: 1, buttons: 1 });
		expect(onChange).not.toHaveBeenCalled();
	});

	it('focuses the field on a press without a drag, and ignores presses while editing or disabled', async () => {
		const onChange = vi.fn();
		const { rerender } = render(ColorPicker, { value: '#FF000080', showAlpha: true, onChange });
		const opacity = screen.getByLabelText('Opacity', { selector: 'input' });
		const field = opacity.parentElement!;

		await fireEvent.pointerDown(field, { clientX: 100, pointerId: 1, buttons: 1 });
		await fireEvent.pointerUp(field, { clientX: 100, pointerId: 1 });
		expect(opacity).toHaveFocus();

		await fireEvent.pointerDown(field, { clientX: 100, pointerId: 1, buttons: 1 });
		await fireEvent.pointerMove(field, { clientX: 140, pointerId: 1, buttons: 1 });
		expect(onChange).not.toHaveBeenCalled();

		opacity.blur();
		await rerender({ value: '#FF000080', showAlpha: true, onChange, disabled: true });
		await fireEvent.pointerDown(field, { clientX: 100, pointerId: 1, buttons: 1 });
		await fireEvent.pointerMove(field, { clientX: 140, pointerId: 1, buttons: 1 });
		expect(onChange).not.toHaveBeenCalled();
	});

	it('leaves the panel opacity field unscrubbable, like upstream', () => {
		render(ColorPicker, { value: '#FF000080', variant: 'panel', showAlpha: true });
		expect(screen.getByLabelText('Opacity', { selector: 'input' }).parentElement).not.toHaveClass(
			'cursor-ew-resize'
		);
	});
});

// Base UI's Tooltip.Provider groups tooltips: once one has opened, a neighbor
// hovered within 400ms of it closing opens at once instead of after the delay.
describe('ColorPicker tooltip grouping', () => {
	afterEach(() => vi.useRealTimers());

	it('opens a neighbor at once after one tooltip closes, until the group timeout passes', async () => {
		vi.useFakeTimers();
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		const [first, second, third] = screen.getAllByRole('button', { name: 'Copy color' });

		await fireEvent.pointerEnter(first!, { pointerType: 'mouse' });
		await vi.advanceTimersByTimeAsync(600);
		expect(screen.getByRole('tooltip')).toBeInTheDocument();
		await fireEvent.pointerLeave(first!, { pointerType: 'mouse' });
		await vi.advanceTimersByTimeAsync(100);

		await fireEvent.pointerEnter(second!, { pointerType: 'mouse' });
		expect(screen.getByRole('tooltip')).toBeInTheDocument();
		await fireEvent.pointerLeave(second!, { pointerType: 'mouse' });
		await vi.advanceTimersByTimeAsync(400);

		await fireEvent.pointerEnter(third!, { pointerType: 'mouse' });
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
		await vi.advanceTimersByTimeAsync(600);
		expect(screen.getByRole('tooltip')).toBeInTheDocument();
	});

	it('does not group tooltips across separate pickers', async () => {
		vi.useFakeTimers();
		render(ColorPicker, { value: '#FF0000', variant: 'panel' });
		render(ColorPicker, { value: '#00FF00', variant: 'panel' });
		const buttons = screen.getAllByRole('button', { name: 'Copy color' });
		const first = buttons[0]!;
		const other = buttons[buttons.length - 1]!;

		await fireEvent.pointerEnter(first, { pointerType: 'mouse' });
		await vi.advanceTimersByTimeAsync(600);
		await fireEvent.pointerLeave(first, { pointerType: 'mouse' });
		await fireEvent.pointerEnter(other, { pointerType: 'mouse' });
		expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
	});
});
