<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/ui/group.tsx (GroupSeparator) and the
	new-york-v4 separator it wraps.
	Deliberate API changes vs React:
	- `class` and `className` are both accepted and merged onto the root.
	- Accepts the shared dark-mode contract; the parent owns the theme.
-->
<script lang="ts">
	import type { DarkModeProps } from '../../dark-mode.js';
	import { cn } from '../../utils.js';

	export type GroupSeparatorOrientation = 'horizontal' | 'vertical';

	export interface GroupSeparatorProps extends DarkModeProps {
		orientation?: GroupSeparatorOrientation;
		class?: string;
		/** Alias of `class`, matching the upstream React prop name. Both are merged. */
		className?: string;
		[key: string]: unknown;
	}

	let {
		orientation = 'vertical',
		class: className = '',
		className: classNameAlias = '',
		isDark = false,
		// Shared-contract parity; intentionally unused, the parent owns the theme.
		onIsDarkChange: _onIsDarkChange,
		...rest
	}: GroupSeparatorProps = $props();
</script>

<div
	class={cn(
		// Separator base; upstream's tailwind-merge drops its `bg-border` for `bg-input`.
		"shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:not-[[class^='h-']]:not-[[class*='_h-']]:self-stretch",
		// GroupSeparator's class list, verbatim: dark tint layer and focus-ring shifts.
		'pointer-events-none relative z-2 bg-input before:absolute before:inset-0 has-[+[data-slot=input-control]:focus-within,+[data-slot=input-group]:focus-within,+[data-slot=select-trigger]:focus-visible+*,+[data-slot=number-field]:focus-within]:translate-x-px has-[+[data-slot=input-control]:focus-within,+[data-slot=input-group]:focus-within,+[data-slot=select-trigger]:focus-visible+*,+[data-slot=number-field]:focus-within]:bg-ring dark:before:bg-input/32 [[data-slot=input-control]:focus-within+&,[data-slot=input-group]:focus-within+&,[data-slot=select-trigger]:focus-visible+*+&,[data-slot=number-field]:focus-within+&,[data-slot=number-field]:focus-within+input+&]:bg-ring [[data-slot=input-control]:focus-within+&,[data-slot=input-group]:focus-within+&,[data-slot=select-trigger]:focus-visible+*+&,[data-slot=number-field]:focus-within+input+&]:-translate-x-px',
		className,
		classNameAlias,
		isDark && 'dark'
	)}
	data-orientation={orientation}
	data-slot="separator"
	aria-orientation={orientation}
	role="separator"
	{...rest}
></div>
