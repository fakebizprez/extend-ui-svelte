<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/ui/group.tsx (GroupText).
	Deliberate API changes vs React:
	- `class` and `className` are both accepted and merged onto the root; `children` is a Svelte snippet.
	- No `render` prop polymorphism (Base UI `useRender` has no Svelte
	  equivalent); always renders a `div`.
	- Accepts the shared dark-mode contract; the parent owns the theme.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { DarkModeProps } from '../../dark-mode.js';
	import { cn } from '../../utils.js';

	export interface GroupTextProps extends DarkModeProps {
		class?: string;
		/** Alias of `class`, matching the upstream React prop name. Both are merged. */
		className?: string;
		children: Snippet;
		[key: string]: unknown;
	}

	let {
		class: className = '',
		className: classNameAlias = '',
		children,
		isDark = false,
		// Shared-contract parity; intentionally unused, the parent owns the theme.
		onIsDarkChange: _onIsDarkChange,
		...rest
	}: GroupTextProps = $props();
</script>

<div
	class={cn(
		// Upstream's class list, verbatim.
		"relative inline-flex items-center gap-2 rounded-lg border border-input bg-muted px-[calc(--spacing(3)-1px)] text-base whitespace-nowrap text-muted-foreground shadow-xs/5 transition-shadow outline-none not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/6%)] sm:text-sm dark:bg-input/64 dark:before:shadow-[0_-1px_--theme(--color-white/6%)] [&_svg]:-mx-0.5 [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4",
		className,
		classNameAlias,
		isDark && 'dark'
	)}
	data-slot="group-text"
	{...rest}
>
	{@render children()}
</div>
