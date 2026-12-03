<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/ui/color-picker.tsx (ColorPicker).
	Deliberate API changes vs React:
	- `class` and `className` are both accepted and merged onto the root.
	- `icon` is a Svelte snippet instead of a React component type.
	- The format picker is a native `select` (no Select primitive ported yet).
	- The popover is a dependency-free stand-in for Base UI's Popover: portaled
	  to document.body, anchored like upstream (side bottom, sideOffset 8, align
	  end on the swatch, align start on the whole input field), flipping and
	  shifting to stay in the viewport (floating.ts). Focus moves in on open;
	  Escape, an outside press, or focus leaving closes it and focus returns to
	  the trigger. Tab order follows Base UI (trigger, then panel, then the
	  control after the trigger) through key handling instead of focus guards.
	  No open/close animation.
	- Copy buttons and the eyedropper carry Base UI-style tooltips
	  (tooltip-button.svelte), grouped per picker like a Tooltip.Provider;
	  "Copied" is also announced in a live region.
	- Like upstream, `disabled` reaches only the channel and opacity fields
	  inside the panel; the plane, sliders, eyedropper, copy buttons, value
	  field, and format select stay interactive.
	- The panel wraps its fields column under the plane when its container is
	  narrower than the panel (upstream keeps one row and overflows).
	- No Tailwind preflight on the docs site: `text-inherit`, `p-0`, `border-0`,
	  and `bg-transparent` on fields and buttons stand in for its reset.
	- Accepts the shared dark-mode contract (`isDark`, `onIsDarkChange`); the
	  parent controls the theme, so `onIsDarkChange` is never invoked here.
-->
<script lang="ts" module>
	import { cuspColorForHue, rgbaToHex } from './color-utils.js';

	export type ColorPickerVariant = 'input' | 'swatch' | 'panel';
	export type { ColorFormat } from './color-utils.js';

	// Upstream class lists from color-picker.tsx, verbatim. `input-focus` is not
	// a theme color upstream either, so those focus classes are no-ops there too.
	const COSS_INPUT_KEYBOARD_FOCUS_RING =
		'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';
	const COSS_INPUT_WRAPPER_FOCUS_RING =
		'focus-within:border-input-focus focus-within:ring-1 focus-within:ring-input-focus/24 focus-within:ring-offset-0 dark:focus-within:border-input-focus dark:focus-within:ring-input-focus/24';
	const COSS_OUTLINE_EDGE =
		'before:pointer-events-none before:absolute before:inset-0 before:rounded-[inherit]';
	const COSS_OUTLINE_EDGE_HIGHLIGHT =
		'before:shadow-[0_1px_--theme(--color-black/4%)] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]';
	const TRIGGER_GROUP_CLASS =
		'relative flex h-10 w-full min-w-0 items-center rounded-md border border-input bg-popover not-dark:bg-clip-padding text-base text-foreground shadow-xs/5 ring-input-focus/32 transition-shadow before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-md)-1px)] not-has-disabled:not-has-focus-visible:before:shadow-[0_1px_--theme(--color-black/4%)] has-focus-visible:border-input-focus has-focus-visible:ring-[3px] has-disabled:opacity-64 has-[:disabled,:focus-visible]:shadow-none dark:bg-input/32 dark:ring-input-focus/32 dark:has-focus-visible:border-input-focus dark:not-has-focus-visible:border-white/[0.08] dark:not-has-disabled:before:shadow-[0_-1px_--theme(--color-white/2%)] dark:not-has-disabled:not-has-focus-visible:before:shadow-[0_-1px_--theme(--color-white/6%)]';
	const FIELD_SURFACE_CLASS = [
		'relative rounded-md border border-input bg-popover text-foreground shadow-xs/5 transition-shadow not-dark:bg-clip-padding dark:border-white/[0.08] dark:bg-input/32',
		COSS_OUTLINE_EDGE,
		COSS_OUTLINE_EDGE_HIGHLIGHT,
		COSS_INPUT_WRAPPER_FOCUS_RING
	].join(' ');
	const CHANNEL_INPUT_CLASS =
		'h-full w-full min-w-0 border-0 bg-transparent px-1 py-0 text-center text-sm leading-none tabular-nums text-foreground outline-none [transition:background-color_5000000s_ease-in-out_0s] placeholder:text-muted-foreground/72 focus:border-0 focus:outline-none focus:ring-0';
	// Upstream PopoverPopup classes plus the color picker's `w-auto p-0`, and the
	// `border-border` of upstream's base layer (the docs site has no preflight).
	const POPOVER_POPUP_CLASS =
		'relative flex h-(--popup-height,auto) w-(--popup-width,auto) origin-(--transform-origin) rounded-lg border border-border bg-popover text-popover-foreground shadow-lg/5 transition-[width,height,scale,opacity] outline-none not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] data-starting-style:scale-98 data-starting-style:opacity-0 dark:before:shadow-[0_-1px_--theme(--color-white/6%)] w-auto p-0';

	const OK_HUE_TRACK = `linear-gradient(to bottom, ${Array.from(
		{ length: 25 },
		(_, i) => rgbaToHex(cuspColorForHue(i * 15))
	).join(', ')})`;
</script>

<script lang="ts">
	import { type Snippet, untrack } from 'svelte';
	import {
		clamp,
		formatColorValue,
		formatCssColor,
		getOklchPlanePixels,
		hslToRgb,
		hsvToHsl,
		normalizeHue,
		oklchPlaneToRgb,
		oklchToRgb,
		parseColorInput,
		rgbToHsv,
		rgbToOklch,
		rgbToOklchPlane,
		type ColorFormat,
		type ColorParts,
		type HslColor,
		type HsvColor,
		type OklchColor,
		type RgbColor
	} from './color-utils.js';
	import type { DarkModeProps } from '../../dark-mode.js';
	import { cn } from '../../utils.js';
	import { BUTTON_BASE, BUTTON_GHOST, BUTTON_OUTLINE, BUTTON_SIZE_ICON_SM } from './button-variants.js';
	import CopyColorButton from './copy-color-button.svelte';
	import DraftInput from './draft-input.svelte';
	import { autoUpdate, portal, positionFloating } from './floating.js';
	import TooltipButton, { setTooltipGroup } from './tooltip-button.svelte';
	import VerticalSlider from './vertical-slider.svelte';

	export interface ColorPickerProps extends DarkModeProps {
		value?: string;
		color?: string;
		onChange?: (value: string) => void;
		label?: string;
		disabled?: boolean;
		showAlpha?: boolean;
		defaultFormat?: ColorFormat;
		variant?: ColorPickerVariant;
		class?: string;
		/** Alias of `class`, matching the upstream React prop name. Both are merged. */
		className?: string;
		icon?: Snippet;
		rainbowTrigger?: boolean;
		onTriggerMouseDown?: (event: MouseEvent) => void;
		onTriggerPointerDown?: (event: PointerEvent) => void;
		[key: string]: unknown;
	}

	interface HsvaColor {
		h: number;
		s: number;
		v: number;
		a: number;
	}

	interface PickerState {
		plane: HsvColor;
		rgb: RgbColor;
		a: number;
	}

	interface ChannelSpec {
		key: string;
		label: string;
		ariaLabel: string;
		value: string;
		numericValue: number;
		step: number;
		bigStep: number;
		commit: (next: number) => void;
	}

	let {
		value: valueProp,
		color,
		onChange,
		label = 'Choose color',
		disabled = false,
		showAlpha = false,
		defaultFormat = 'hex',
		variant,
		class: className = '',
		className: classNameAlias = '',
		icon,
		rainbowTrigger = false,
		onTriggerMouseDown,
		onTriggerPointerDown,
		isDark = false,
		// Shared-contract parity; intentionally unused, the parent owns the theme.
		onIsDarkChange: _onIsDarkChange,
		...rest
	}: ColorPickerProps = $props();

	setTooltipGroup();

	const COLOR_FORMAT_OPTIONS: Array<{ value: ColorFormat; label: string }> = [
		{ value: 'oklch', label: 'OKLCH' },
		{ value: 'hsl', label: 'HSL' },
		{ value: 'rgb', label: 'RGB' },
		{ value: 'hex', label: 'Hex' }
	];

	const externalValue = $derived(valueProp ?? color ?? '#111827');
	const resolvedVariant = $derived(variant ?? (color !== undefined ? 'swatch' : 'input'));

	let open = $state(false);
	// Initial capture is intended: the format default applies at mount.
	// svelte-ignore state_referenced_locally
	let format = $state<ColorFormat>(defaultFormat);

	function parseInitialPicker(): PickerState {
		// Initial capture is intended: uncontrolled state starts from the mount value.
		const parsed = parseColorInput(externalValue, 'hex');
		if (!parsed)
			return { plane: { h: 0, s: 0, v: 0 }, rgb: { r: 0, g: 0, b: 0 }, a: 1 };
		return {
			plane: rgbToOklchPlane(parsed.rgb),
			rgb: parsed.rgb,
			a: showAlpha ? (parsed.alpha ?? 1) : 1
		};
	}

	let picker = $state<PickerState>(parseInitialPicker());
	let pending = $state<string[]>([]);
	// Initial capture is intended: the sync effect below compares against it.
	// svelte-ignore state_referenced_locally
	let prevExternal = $state({ value: externalValue, showAlpha });

	// Ignore hue noise from RGB round trips.
	function withHueContinuity<T extends { h: number }>(
		next: T,
		previousHue: number,
		chromaFraction: number
	): T {
		const delta = Math.abs(next.h - previousHue) % 360;
		const angular = Math.min(delta, 360 - delta);
		const tolerance = Math.min(10, 1.5 / Math.max(chromaFraction, 0.15));
		return angular < tolerance ? { ...next, h: previousHue } : next;
	}

	// Sync controlled updates from the parent, ignoring echoes of our own commits.
	$effect(() => {
		const nextValue = externalValue;
		const nextShowAlpha = showAlpha;
		const prev = prevExternal;
		if (nextValue === prev.value && nextShowAlpha === prev.showAlpha) return;
		prevExternal = { value: nextValue, showAlpha: nextShowAlpha };
		const parsed = nextValue ? parseColorInput(nextValue, 'hex') : null;
		const alpha = nextShowAlpha ? (parsed?.alpha ?? picker.a) : 1;
		const incoming = parsed ? rgbaToHex(parsed.rgb, alpha) : null;
		const echoIndex = incoming === null ? -1 : pending.lastIndexOf(incoming);
		const wasLast = echoIndex === pending.length - 1;
		pending = echoIndex < 0 ? [] : pending.slice(echoIndex + 1);
		if (parsed && (echoIndex < 0 || wasLast || prev.showAlpha !== nextShowAlpha)) {
			if (rgbaToHex(picker.rgb, picker.a) !== incoming) {
				const derivedPlane = rgbToOklchPlane(parsed.rgb, picker.plane.h);
				picker = {
					plane: withHueContinuity(derivedPlane, picker.plane.h, derivedPlane.s / 100),
					rgb: parsed.rgb,
					a: alpha
				};
			}
		}
	});

	function applyState(next: PickerState) {
		picker = next;
		const hex = rgbaToHex(next.rgb, next.a);
		if ((valueProp !== undefined || color !== undefined) && onChange) {
			pending = [...pending, hex];
		}
		onChange?.(hex);
	}

	function commitHsva(next: HsvaColor) {
		const plane: HsvColor = {
			h: clamp(next.h, 0, 360),
			s: clamp(next.s, 0, 100),
			v: clamp(next.v, 0, 100)
		};
		applyState({
			plane,
			rgb: oklchPlaneToRgb(plane),
			a: showAlpha ? clamp(next.a, 0, 1) : 1
		});
	}

	function commitRgb(nextRgb: RgbColor, alpha?: number | null, intendedHue?: number) {
		const exact: RgbColor = {
			r: clamp(nextRgb.r, 0, 255),
			g: clamp(nextRgb.g, 0, 255),
			b: clamp(nextRgb.b, 0, 255)
		};
		const targetHue = intendedHue ?? picker.plane.h;
		const derivedPlane = rgbToOklchPlane(exact, targetHue);
		applyState({
			plane: withHueContinuity(derivedPlane, targetHue, derivedPlane.s / 100),
			rgb: exact,
			a: showAlpha ? clamp(alpha ?? picker.a, 0, 1) : 1
		});
	}

	function commitHsl(nextHsl: HslColor) {
		commitRgb(hslToRgb(nextHsl));
	}

	function commitOklch(nextOklch: OklchColor) {
		commitRgb(oklchToRgb(nextOklch), undefined, normalizeHue(nextOklch.h));
	}

	function commitText(text: string) {
		const parsed = parseColorInput(text, format);
		if (!parsed) return;
		if (parsed.format && parsed.format !== format) format = parsed.format;
		commitRgb(parsed.rgb, parsed.alpha);
	}

	function parseChannelText(text: string): number | null {
		const numeric = Number.parseFloat(text.replace(/[%°]/g, '').trim());
		return Number.isFinite(numeric) ? numeric : null;
	}

	function commitAlphaPercent(percent: number) {
		commitHsva({ ...hsva, a: clamp(percent, 0, 100) / 100 });
	}

	// Upstream AlphaScrubField: drag sideways on the opacity value to change it
	// (half a percent per pixel after 3px); a press without a drag focuses it.
	let scrub: { startX: number; startPercent: number; scrubbed: boolean } | null = null;

	function scrubInput(event: PointerEvent) {
		return (event.currentTarget as HTMLElement).querySelector('input');
	}

	function handleScrubDown(event: PointerEvent) {
		if (disabled || document.activeElement === scrubInput(event)) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		scrub = { startX: event.clientX, startPercent: hsva.a * 100, scrubbed: false };
	}

	function handleScrubMove(event: PointerEvent) {
		if (!scrub || (event.buttons & 1) === 0) return;
		const dx = event.clientX - scrub.startX;
		if (!scrub.scrubbed && Math.abs(dx) < 3) return;
		scrub.scrubbed = true;
		commitAlphaPercent(scrub.startPercent + dx / 2);
	}

	function handleScrubUp(event: PointerEvent) {
		const pressed = scrub;
		scrub = null;
		if (pressed && !pressed.scrubbed) scrubInput(event)?.focus();
	}

	const hsva = $derived({ ...picker.plane, a: picker.a });
	// Preserve the sRGB hue for achromatic colors, like upstream's `srgbHue`.
	let srgbHue = $state(0);
	const displayHsv = $derived(rgbToHsv(picker.rgb, srgbHue));
	$effect.pre(() => {
		srgbHue = displayHsv.h;
	});
	const hsl = $derived(hsvToHsl(displayHsv));
	const rawOklch = $derived(rgbToOklch(picker.rgb, hsva.h));
	const oklch = $derived(withHueContinuity(rawOklch, hsva.h, rawOklch.c / 0.33));
	const parts = $derived<ColorParts>({ rgb: picker.rgb, hsl, oklch, alpha: hsva.a });
	// Copied from a fully selected value field, like upstream's `cssColor`.
	const cssColor = $derived(formatCssColor(format, parts, { includeAlpha: showAlpha }));
	const opaqueColor = $derived(
		`rgb(${Math.round(picker.rgb.r)} ${Math.round(picker.rgb.g)} ${Math.round(picker.rgb.b)})`
	);
	const currentColor = $derived(
		`rgb(${Math.round(picker.rgb.r)} ${Math.round(picker.rgb.g)} ${Math.round(picker.rgb.b)} / ${hsva.a})`
	);

	const oklchChannels = $derived<ChannelSpec[]>([
		{
			key: 'l',
			label: 'L',
			ariaLabel: 'OKLCH lightness',
			value: (oklch.l * 100).toFixed(1),
			numericValue: oklch.l * 100,
			step: 1,
			bigStep: 10,
			commit: (next) => commitOklch({ ...oklch, l: clamp(next, 0, 100) / 100 })
		},
		{
			key: 'c',
			label: 'C',
			ariaLabel: 'OKLCH chroma',
			value: oklch.c.toFixed(3),
			numericValue: oklch.c,
			step: 0.01,
			bigStep: 0.05,
			commit: (next) => commitOklch({ ...oklch, c: Math.max(0, next) })
		},
		{
			key: 'h',
			label: 'H',
			ariaLabel: 'OKLCH hue',
			value: oklch.h.toFixed(1),
			numericValue: oklch.h,
			step: 1,
			bigStep: 10,
			commit: (next) => commitOklch({ ...oklch, h: normalizeHue(next) })
		}
	]);

	const hslChannels = $derived<ChannelSpec[]>([
		{
			key: 'h',
			label: 'H',
			ariaLabel: 'HSL hue',
			value: hsl.h.toFixed(1),
			numericValue: hsl.h,
			step: 1,
			bigStep: 10,
			commit: (next) => commitHsl({ ...hsl, h: normalizeHue(next) })
		},
		{
			key: 's',
			label: 'S',
			ariaLabel: 'HSL saturation',
			value: hsl.s.toFixed(1),
			numericValue: hsl.s,
			step: 1,
			bigStep: 10,
			commit: (next) => commitHsl({ ...hsl, s: clamp(next, 0, 100) })
		},
		{
			key: 'l',
			label: 'L',
			ariaLabel: 'HSL lightness',
			value: hsl.l.toFixed(1),
			numericValue: hsl.l,
			step: 1,
			bigStep: 10,
			commit: (next) => commitHsl({ ...hsl, l: clamp(next, 0, 100) })
		}
	]);

	const rgbChannels = $derived<ChannelSpec[]>(
		(['r', 'g', 'b'] as const).map((channel) => ({
			key: channel,
			label: channel.toUpperCase(),
			ariaLabel: { r: 'Red', g: 'Green', b: 'Blue' }[channel],
			value: String(Math.round(picker.rgb[channel])),
			numericValue: picker.rgb[channel],
			step: 1,
			bigStep: 10,
			commit: (next) => commitRgb({ ...picker.rgb, [channel]: clamp(next, 0, 255) })
		}))
	);

	// Each row's copy button copies the color in that row's format, like upstream.
	const channelGroups = $derived<Array<{ format: ColorFormat; channels: ChannelSpec[] }>>([
		{ format: 'oklch', channels: oklchChannels },
		{ format: 'hsl', channels: hslChannels },
		{ format: 'rgb', channels: rgbChannels }
	]);

	const supportsEyeDropper =
		typeof window !== 'undefined' &&
		(window as unknown as { EyeDropper?: unknown }).EyeDropper !== undefined;

	function handleEyeDropper() {
		const ctor = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } })
			.EyeDropper;
		if (!ctor) return;
		new ctor()
			.open()
			.then((result) => {
				const parsed = parseColorInput(result.sRGBHex, 'hex');
				if (parsed) commitRgb(parsed.rgb);
			})
			.catch(() => {});
	}

	function toggleOpen() {
		if (!disabled) open = !open;
	}

	// Popover behavior, like upstream's Base UI Popover: focus moves to the first
	// tabbable element on open; Escape, an outside press, or focus leaving
	// closes it; focus returns to the trigger unless it already moved elsewhere.
	const panelId = $props.id();
	let triggerEl = $state<HTMLButtonElement | undefined>(undefined);
	let triggerGroupEl = $state<HTMLDivElement | undefined>(undefined);
	let popupEl = $state<HTMLDivElement | undefined>(undefined);
	const TABBABLE =
		'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

	function tabbables(root: ParentNode): HTMLElement[] {
		return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
			(element) => element.tabIndex >= 0 && !element.closest('[inert]')
		);
	}

	// Upstream's PopoverContent: portaled to document.body, below the anchor,
	// 8px away, aligned to the swatch's end or the whole input field's start.
	function popover(node: HTMLDivElement) {
		return untrack(() => {
			portal(node);
			const swatch = resolvedVariant === 'swatch';
			const anchor = (swatch ? triggerEl : triggerGroupEl) ?? triggerEl;
			const stop = anchor
				? autoUpdate(anchor, node, () =>
						positionFloating(anchor, node, {
							side: 'bottom',
							align: swatch ? 'end' : 'start',
							sideOffset: 8
						})
					)
				: undefined;
			// Placed before it takes focus, so focusing never scrolls the page.
			tabbables(node)[0]?.focus();
			return () => {
				stop?.();
				node.remove();
			};
		});
	}

	// Base UI keeps a portaled popup next to its trigger in the Tab order (with
	// focus guards); key handling gives the same order: trigger, panel, then
	// whatever follows the trigger on the page.
	function focusAfterTrigger() {
		const trigger = triggerEl;
		if (!trigger) return;
		const popup = popupEl;
		const page = tabbables(document).filter((element) => !popup?.contains(element));
		for (const candidate of page.slice(page.indexOf(trigger) + 1)) {
			candidate.focus();
			if (document.activeElement === candidate) return;
		}
		trigger.focus();
	}

	function handlePopupTab(event: KeyboardEvent) {
		if (event.key !== 'Tab' || !popupEl) return;
		const inside = tabbables(popupEl);
		if (event.shiftKey && event.target === inside[0]) {
			event.preventDefault();
			triggerEl?.focus();
		} else if (!event.shiftKey && event.target === inside.at(-1)) {
			event.preventDefault();
			focusAfterTrigger();
			open = false;
		}
	}

	function handleTriggerKeyDown(event: KeyboardEvent) {
		if (event.key !== 'Tab' || event.shiftKey || !open || !popupEl) return;
		const first = tabbables(popupEl)[0];
		if (!first) return;
		event.preventDefault();
		first.focus();
	}

	$effect(() => {
		const popup = popupEl;
		if (!open || !popup) return;
		// Bubble phase, so a text field's Escape (which only reverts its draft) stops here.
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			open = false;
			triggerEl?.focus();
		};
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target as Node;
			if (popup.contains(target) || triggerEl?.contains(target)) return;
			open = false;
			// After the press settles: return focus only if nothing else took it.
			setTimeout(() => {
				if (!document.activeElement || document.activeElement === document.body) triggerEl?.focus();
			});
		};
		document.addEventListener('keydown', onKeyDown);
		document.addEventListener('pointerdown', onPointerDown, true);
		return () => {
			document.removeEventListener('keydown', onKeyDown);
			document.removeEventListener('pointerdown', onPointerDown, true);
		};
	});

	// Non-modal, like Base UI: focus leaving both the trigger and the panel closes it.
	function closeOnFocusOut(event: FocusEvent) {
		const next = event.relatedTarget as Node | null;
		if (!open || !next || popupEl?.contains(next) || next === triggerEl) return;
		open = false;
	}

	function handleFormatChange(event: Event) {
		const next = (event.currentTarget as HTMLSelectElement).value;
		if (COLOR_FORMAT_OPTIONS.some((option) => option.value === next)) {
			format = next as ColorFormat;
		}
	}

	// Picker-plane canvas: drawn on the client, guarded for SSR and canvas-less jsdom.
	let planeCanvas = $state<HTMLCanvasElement | undefined>(undefined);
	const quantizedHue = $derived(Math.round(normalizeHue(hsva.h) * 2) / 2);
	$effect(() => {
		const canvas = planeCanvas;
		if (!canvas) return;
		const context = canvas.getContext('2d');
		if (!context) return;
		const image = context.createImageData(canvas.width, canvas.height);
		image.data.set(getOklchPlanePixels(canvas.width, canvas.height, quantizedHue));
		context.putImageData(image, 0, 0);
	});

	function movePlane(s: number, v: number) {
		commitHsva({ ...hsva, s, v });
	}

	function updatePlaneFromPointer(event: PointerEvent) {
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const inset = 7;
		movePlane(
			clamp(((event.clientX - rect.left - inset) / (rect.width - inset * 2)) * 100, 0, 100),
			clamp(100 - ((event.clientY - rect.top - inset) / (rect.height - inset * 2)) * 100, 0, 100)
		);
	}
</script>

{#snippet checkerboard(size: number)}
	<span
		aria-hidden="true"
		class="pointer-events-none absolute inset-0 bg-white [--checker:#00000024] dark:bg-neutral-700 dark:[--checker:#ffffff2e]"
		style="background-image: conic-gradient(var(--checker) 0 25%, transparent 0 50%, var(--checker) 0 75%, transparent 0); background-size: {size}px {size}px;"
	></span>
{/snippet}

{#snippet channelGroup(channels: ChannelSpec[], copyValue: string)}
	<div class="flex items-start gap-1.5">
		<div class="min-w-0 flex-1">
			<div class={cn(FIELD_SURFACE_CLASS, 'grid h-8 grid-cols-3')}>
				{#each channels as channel (channel.key)}
					<DraftInput
						aria-label={channel.ariaLabel}
						class={CHANNEL_INPUT_CLASS}
						{disabled}
						inputMode="decimal"
						value={channel.value}
						onCommitText={(text) => {
							const numeric = parseChannelText(text);
							if (numeric !== null) channel.commit(numeric);
						}}
						onStep={(direction, big) =>
							channel.commit(channel.numericValue + direction * (big ? channel.bigStep : channel.step))}
					/>
				{/each}
				<span
					aria-hidden="true"
					class="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-input dark:bg-white/[0.08]"
				></span>
				<span
					aria-hidden="true"
					class="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-input dark:bg-white/[0.08]"
				></span>
			</div>
			<div
				class="mt-1 grid h-4 grid-cols-3 items-center text-center text-xs font-medium text-muted-foreground"
			>
				{#each channels as channel (channel.key)}
					<span>{channel.label}</span>
				{/each}
			</div>
		</div>
		<CopyColorButton text={copyValue} {isDark} />
	</div>
{/snippet}

{#snippet panel()}
	<!-- flex-wrap: in containers narrower than the panel (phones) the fields
	     column drops under the plane instead of overflowing. Upstream never wraps. -->
	<div class="flex flex-wrap items-stretch gap-3">
		<button
			type="button"
			aria-label="Chroma and lightness"
			class="relative size-53 shrink-0 cursor-crosshair touch-none rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
			onpointerdown={(event) => {
				event.preventDefault();
				event.currentTarget.setPointerCapture?.(event.pointerId);
				event.currentTarget.focus();
				updatePlaneFromPointer(event);
			}}
			onpointermove={(event) => {
				if ((event.buttons & 1) === 0) return;
				updatePlaneFromPointer(event);
			}}
			onkeydown={(event) => {
				const delta = event.shiftKey ? 10 : 1;
				let next: [number, number] | null = null;
				if (event.key === 'ArrowLeft') next = [hsva.s - delta, hsva.v];
				if (event.key === 'ArrowRight') next = [hsva.s + delta, hsva.v];
				if (event.key === 'ArrowUp') next = [hsva.s, hsva.v + delta];
				if (event.key === 'ArrowDown') next = [hsva.s, hsva.v - delta];
				if (next) {
					event.preventDefault();
					movePlane(clamp(next[0], 0, 100), clamp(next[1], 0, 100));
				}
			}}
		>
			<canvas
				bind:this={planeCanvas}
				aria-hidden="true"
				width={168}
				height={168}
				class="pointer-events-none absolute inset-0 size-full rounded-[inherit]"
			></canvas>
			<span
				class="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-white"
				style="left: calc(7px + (100% - 14px) * {clamp(hsva.s, 0, 100) / 100}); top: calc(7px + (100% - 14px) * {clamp(100 - hsva.v, 0, 100) / 100}); background-color: {opaqueColor};"
			></span>
		</button>

		<div class="flex shrink-0 flex-col items-center gap-1.5 self-stretch">
			<div class="flex min-h-0 flex-1 items-stretch gap-2">
				{#if showAlpha}
					<VerticalSlider
						ariaLabel="Opacity"
						ariaValueMax={100}
						ariaValueNow={Math.round(hsva.a * 100)}
						ariaValueText="{Math.round(hsva.a * 100)}%"
						fraction={1 - hsva.a}
						onFraction={(fraction) => commitHsva({ ...hsva, a: 1 - fraction })}
						onStep={(direction, big) =>
							commitHsva({ ...hsva, a: clamp(hsva.a + direction * (big ? 0.1 : 0.01), 0, 1) })}
					>
						{#snippet track()}
							{@render checkerboard(6)}
							<span
								class="absolute inset-0"
								style="background: linear-gradient(to bottom, {opaqueColor}, transparent);"
							></span>
						{/snippet}
					</VerticalSlider>
				{/if}

				<VerticalSlider
					ariaLabel="Hue"
					ariaValueMax={360}
					ariaValueNow={Math.round(hsva.h)}
					fraction={clamp(hsva.h, 0, 360) / 360}
					onFraction={(fraction) => commitHsva({ ...hsva, h: fraction * 360 })}
					onStep={(direction, big) =>
						commitHsva({ ...hsva, h: clamp(hsva.h - direction * (big ? 10 : 1), 0, 360) })}
				>
					{#snippet track()}
						<span class="absolute inset-0" style="background: {OK_HUE_TRACK};"></span>
					{/snippet}
				</VerticalSlider>
			</div>
			{#if supportsEyeDropper}
				<TooltipButton
					label="Pick color from screen"
					tooltip="Pick color from screen"
					tooltipClass="whitespace-nowrap"
					{isDark}
					onclick={handleEyeDropper}
				>
					<!-- Lucide "pipette", the upstream IconPlaceholder default. -->
					<svg
						aria-hidden="true"
						class="size-4"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
					>
						<path d="m2 22 1-1h3l9-9" />
						<path d="M3 21v-3l9-9" />
						<path
							d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"
						/>
					</svg>
				</TooltipButton>
			{/if}
		</div>

		<div class="flex w-64 shrink-0 flex-col gap-2">
			{#each channelGroups as group (group.format)}
				{@render channelGroup(group.channels, formatCssColor(group.format, parts, { includeAlpha: showAlpha }))}
			{/each}

			<div class="flex items-center gap-1.5">
				<div class={cn(FIELD_SURFACE_CLASS, 'flex h-8 min-w-0 flex-1 items-center')}>
					<DraftInput
						aria-label="Color value"
						copyValue={() => cssColor}
						class="h-full min-w-0 flex-1 rounded-[inherit] border-0 bg-transparent px-2 py-0 text-center text-sm leading-none tabular-nums text-inherit outline-none focus:border-0 focus:ring-0"
						value={formatColorValue(format, parts)}
						onCommitText={commitText}
					/>
					{#if showAlpha}
						<div class="flex h-full shrink-0 items-center gap-0.5 pr-2 pl-0.5">
							<DraftInput
								aria-label="Opacity"
								class="w-8 border-0 bg-transparent p-0 text-right text-sm tabular-nums text-inherit outline-none"
								{disabled}
								inputMode="decimal"
								value={String(Math.round(hsva.a * 100))}
								onCommitText={(text) => {
									const numeric = parseChannelText(text);
									if (numeric !== null) commitAlphaPercent(clamp(numeric, 0, 100));
								}}
								onStep={(direction, big) =>
									commitAlphaPercent(clamp(hsva.a * 100 + direction * (big ? 10 : 1), 0, 100))}
							/>
							<span class="text-sm text-muted-foreground">%</span>
						</div>
					{/if}
				</div>
				<select
					aria-label="Color format"
					class="size-8 shrink-0"
					value={format}
					onchange={handleFormatChange}
				>
					{#each COLOR_FORMAT_OPTIONS as option (option.value)}
						<option value={option.value}>{option.label}</option>
					{/each}
				</select>
			</div>
		</div>
	</div>
{/snippet}

{#if resolvedVariant === 'panel'}
	<div class={cn('flex items-stretch gap-3', className, classNameAlias, isDark && 'dark')} {...rest}>
		{@render panel()}
	</div>
{:else}
	<div class={cn(isDark && 'dark')} {...rest}>
		{#if resolvedVariant === 'swatch'}
			<button
				type="button"
				aria-label={label}
				disabled={disabled}
				aria-expanded={open}
				aria-haspopup="dialog"
				aria-controls={open ? panelId : undefined}
				data-popup-open={open || undefined}
				bind:this={triggerEl}
				data-color-picker-trigger=""
				class={cn(
					BUTTON_BASE,
					BUTTON_SIZE_ICON_SM,
					icon || rainbowTrigger ? BUTTON_GHOST : BUTTON_OUTLINE,
					'relative shrink-0',
					className,
					classNameAlias
				)}
				onclick={toggleOpen}
				onkeydown={handleTriggerKeyDown}
				onfocusout={closeOnFocusOut}
				onmousedown={(event) => onTriggerMouseDown?.(event)}
				onpointerdown={(event) => onTriggerPointerDown?.(event)}
			>
				{#if rainbowTrigger}
					<span
						aria-hidden="true"
						class="size-5 shrink-0 rounded-full shadow-[0_0_0_1px_rgb(0_0_0/10%)]"
						style="background: conic-gradient(from 90deg,#ff3b30,#ffcc00,#34c759,#00c7be,#007aff,#af52de,#ff2d55,#ff3b30);"
					></span>
				{:else if icon}
					{@render icon()}
					<span
						aria-hidden="true"
						class="absolute right-1 bottom-1 h-1 w-4 rounded-full border border-background"
						style="background-color: {currentColor};"
					></span>
				{:else}
					<span
						data-slot="color-picker-swatch"
						class="relative size-4 shrink-0 overflow-hidden rounded-[4px]"
					>
						{@render checkerboard(4)}
						<span
							aria-hidden="true"
							data-slot="color-picker-swatch-fill"
							class="absolute inset-0"
							style="background-color: {currentColor};"
						></span>
						<span
							aria-hidden="true"
							class="absolute inset-0 rounded-[inherit] ring-1 ring-black/12 ring-inset dark:ring-white/16"
						></span>
					</span>
				{/if}
			</button>
		{:else}
			<div
				bind:this={triggerGroupEl}
				data-color-picker-trigger=""
				data-slot="color-picker"
				class={cn(TRIGGER_GROUP_CLASS, className, classNameAlias)}
			>
				<!-- `border-0 p-0` stand in for the preflight button reset. -->
				<button
					type="button"
					aria-label={label}
					disabled={disabled}
					aria-expanded={open}
					aria-haspopup="dialog"
					aria-controls={open ? panelId : undefined}
					data-popup-open={open || undefined}
					bind:this={triggerEl}
					class={cn(
						'relative ml-2 size-6 shrink-0 overflow-hidden rounded-[calc(var(--radius-md)-2px)] border-0 p-0',
						COSS_INPUT_KEYBOARD_FOCUS_RING
					)}
					onclick={toggleOpen}
					onkeydown={handleTriggerKeyDown}
					onfocusout={closeOnFocusOut}
				>
					{@render checkerboard(6)}
					<span aria-hidden="true" class="absolute inset-0" style="background-color: {currentColor};"></span>
					<span
						aria-hidden="true"
						class="absolute inset-0 rounded-[inherit] ring-1 ring-black/12 ring-inset dark:ring-white/16"
					></span>
				</button>
				<DraftInput
					aria-label="{label} value"
					copyValue={() => cssColor}
					class="h-full w-full min-w-0 grow border-0 bg-transparent px-[calc(--spacing(2.5)-1px)] text-base tabular-nums text-inherit outline-none [transition:background-color_5000000s_ease-in-out_0s] placeholder:text-muted-foreground/72 focus:border-0 focus:ring-0"
					{disabled}
					value={formatColorValue(format, parts)}
					onCommitText={commitText}
				/>
				{#if showAlpha}
					<!-- svelte-ignore a11y_no_static_element_interactions: scrubbing is a pointer shortcut; the Opacity field inside is the accessible control. -->
					<div
						class="flex h-full shrink-0 cursor-ew-resize touch-none items-center gap-0.5 pr-[calc(--spacing(3)-1px)] pl-1 select-none"
						onpointerdown={handleScrubDown}
						onpointermove={handleScrubMove}
						onpointerup={handleScrubUp}
						onpointercancel={() => (scrub = null)}
					>
						<DraftInput
							aria-label="Opacity"
							class="w-8 border-0 bg-transparent p-0 text-right text-base tabular-nums text-inherit outline-none"
							{disabled}
							inputMode="decimal"
							value={String(Math.round(hsva.a * 100))}
							onCommitText={(text) => {
								const numeric = parseChannelText(text);
								if (numeric !== null) commitAlphaPercent(clamp(numeric, 0, 100));
							}}
							onStep={(direction, big) =>
								commitAlphaPercent(clamp(hsva.a * 100 + direction * (big ? 10 : 1), 0, 100))}
						/>
						<span class="text-base text-muted-foreground">%</span>
					</div>
				{/if}
			</div>
		{/if}
		{#if open}
			<div
				{@attach popover}
				data-slot="popover-positioner"
				class={cn('fixed top-0 left-0 z-50 max-w-(--available-width)', isDark && 'dark')}
			>
				<div
					bind:this={popupEl}
					id={panelId}
					role="dialog"
					aria-label="{label} panel"
					tabindex={-1}
					data-slot="popover-popup"
					class={POPOVER_POPUP_CLASS}
					onfocusout={closeOnFocusOut}
					onkeydown={handlePopupTab}
				>
					<div
						data-slot="popover-viewport"
						class="relative size-full max-h-(--available-height) overflow-y-auto p-3.5"
					>
						{@render panel()}
					</div>
				</div>
			</div>
		{/if}
	</div>
{/if}
