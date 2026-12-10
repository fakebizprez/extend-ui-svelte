<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/ui/toggle.tsx (Toggle), which wraps the
	Base UI Toggle primitive. Props mirror Base UI: `pressed`,
	`defaultPressed`, `onPressedChange`, `disabled`, plus `variant`/`size`.
	Deliberate API changes vs React:
	- `class` and `className` are both accepted and merged onto the root.
	- `children` is a Svelte snippet instead of ReactNode.
	- Accepts the shared dark-mode contract (`isDark`, `onIsDarkChange`); the
	  parent controls the theme, so `onIsDarkChange` is never invoked here.
	- No `TogglePrimitive` re-export (Base UI is React-only).
	- Like Base UI, `type` and `form` are ignored: always type="button".
	- A consumer `onclick` runs before the built-in toggle, like Base UI;
	  `event.preventDefault()` stands in for `preventBaseUIHandler()`.
	The class list is upstream's verbatim: variants, sizes, pressed, disabled,
	focus ring, before-pseudo highlight, touch target, and icon sizing.
-->
<script lang="ts" module>
	export type ToggleVariant = 'default' | 'outline';
	export type ToggleSize = 'default' | 'lg' | 'sm';

	// Copied verbatim from upstream `toggleVariants` (class-variance-authority).
	const TOGGLE_BASE =
		"relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border text-base font-medium whitespace-nowrap text-foreground transition-shadow outline-none select-none before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 data-pressed:bg-input/64 data-pressed:text-accent-foreground sm:text-sm pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 [&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:shrink-0 [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4";

	const TOGGLE_SIZES: Record<ToggleSize, string> = {
		default: 'h-9 min-w-9 px-[calc(--spacing(2)-1px)] sm:h-8 sm:min-w-8',
		lg: 'h-10 min-w-10 px-[calc(--spacing(2.5)-1px)] sm:h-9 sm:min-w-9',
		sm: 'h-8 min-w-8 px-[calc(--spacing(1.5)-1px)] sm:h-7 sm:min-w-7'
	};

	const TOGGLE_VARIANTS: Record<ToggleVariant, string> = {
		default: 'border-transparent',
		outline:
			'border-input bg-background shadow-xs/5 not-dark:bg-clip-padding not-disabled:not-active:not-data-pressed:before:shadow-[0_1px_--theme(--color-black/4%)] dark:bg-input/32 dark:not-disabled:before:shadow-[0_-1px_--theme(--color-white/2%)] dark:not-disabled:not-active:not-data-pressed:before:shadow-[0_-1px_--theme(--color-white/6%)] dark:hover:bg-input/64 dark:data-pressed:bg-input [:disabled,:active,[data-pressed]]:shadow-none'
	};

	/** Port of upstream `toggleVariants` (class-variance-authority). */
	export function toggleVariants(options?: {
		variant?: ToggleVariant;
		size?: ToggleSize;
		class?: string;
	}): string {
		const variant = options?.variant ?? 'default';
		const size = options?.size ?? 'default';
		return [TOGGLE_BASE, TOGGLE_SIZES[size], TOGGLE_VARIANTS[variant], options?.class]
			.filter(Boolean)
			.join(' ');
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { DarkModeProps } from '../../dark-mode.js';
	import { cn } from '../../utils.js';
	import { onDestroy } from 'svelte';
	import {
		createChangeEventDetails,
		getToggleGroupContext,
		type ToggleChangeEventDetails
	} from './toggle-context.js';

	export interface ToggleProps extends DarkModeProps {
		/** Controlled pressed state. Omit for uncontrolled mode. */
		pressed?: boolean;
		/** Initial pressed state for uncontrolled mode. Defaults to `false`. */
		defaultPressed?: boolean;
		/** Fires for standalone and grouped toggles; `details.cancel()` skips the change. */
		onPressedChange?: (pressed: boolean, details: ToggleChangeEventDetails) => void;
		disabled?: boolean;
		variant?: ToggleVariant;
		size?: ToggleSize;
		/** Item value when used inside a ToggleGroup. */
		value?: string;
		class?: string;
		/** Alias of `class`, matching the upstream React prop name. Both are merged. */
		className?: string;
		children?: Snippet;
		[key: string]: unknown;
	}

	let {
		pressed: pressedProp,
		defaultPressed = false,
		onPressedChange,
		disabled = false,
		variant = 'default',
		size = 'default',
		value,
		onclick,
		onfocus,
		class: className = '',
		className: classNameAlias = '',
		children,
		isDark = false,
		// Shared-contract parity; intentionally unused, the parent owns the theme.
		onIsDarkChange: _onIsDarkChange,
		// Dropped like Base UI's Toggle: always type="button", never part of a form.
		type: _type,
		form: _form,
		...rest
	}: ToggleProps = $props();

	const group = getToggleGroupContext();
	// Like Base UI's useBaseUiId(value || undefined): a missing or empty value
	// gets a generated id, so every grouped item has one.
	const generatedId = $props.id();
	const itemValue = $derived(value || generatedId);
	let buttonEl = $state<HTMLButtonElement | undefined>(undefined);

	// Initial capture is intended: uncontrolled state starts from the default.
	// svelte-ignore state_referenced_locally
	let internalPressed = $state(defaultPressed);
	const pressed = $derived(group ? group.isSelected(itemValue) : (pressedProp ?? internalPressed));
	const isDisabled = $derived(disabled || (group?.isDisabled() ?? false));

	// Register at init (not in an effect) so server-rendered HTML already has
	// the right tab stop. The value is read on demand, so later changes count.
	if (group) onDestroy(group.register(() => itemValue, () => disabled, () => buttonEl));
	const tabindex = $derived(group ? (group.isTabStop(itemValue) ? 0 : -1) : undefined);

	function handleFocus(event: FocusEvent) {
		if (group) group.setFocused(itemValue);
		(onfocus as ((event: FocusEvent) => void) | undefined)?.(event);
	}

	// Like Base UI's mergeProps: the consumer handler runs first, and
	// preventDefault() stands in for preventBaseUIHandler() to skip ours.
	function handleClick(event: MouseEvent) {
		(onclick as ((event: MouseEvent) => void) | undefined)?.(event);
		if (event.defaultPrevented) return;
		if (isDisabled) {
			event.preventDefault();
			return;
		}
		// Like Base UI 1.4.1: a grouped toggle commits to the group first (its
		// onValueChange may cancel), then reports with the same details, so the
		// item's cancel() cannot block the group. A standalone toggle reports
		// first and skips its own update when canceled.
		const next = !pressed;
		const details = createChangeEventDetails(event);
		if (group) group.toggleValue(itemValue, details);
		onPressedChange?.(next, details);
		if (group || details.isCanceled) return;
		if (pressedProp === undefined) internalPressed = next;
	}
</script>

<button
	type="button"
	class={cn(toggleVariants({ variant, size }), className, classNameAlias, isDark && 'dark')}
	data-slot="toggle"
	aria-pressed={pressed}
	data-pressed={pressed ? '' : undefined}
	data-disabled={isDisabled ? '' : undefined}
	disabled={isDisabled}
	{tabindex}
	bind:this={buttonEl}
	onclick={handleClick}
	onfocus={handleFocus}
	{...rest}
>
	{@render children?.()}
</button>
