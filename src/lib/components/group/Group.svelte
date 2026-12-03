<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/ui/group.tsx (Group).
	Deliberate API changes vs React:
	- `class` and `className` are both accepted and merged onto the root.
	- `children` is a Svelte snippet instead of ReactNode.
	- Accepts the shared dark-mode contract (`isDark`, `onIsDarkChange`); the
	  parent controls the theme, so `onIsDarkChange` is never invoked here.
	The class list is upstream's verbatim: joined edges and before-pseudo
	highlights, touch targets, focus z-index, and dark separator tints.
-->
<script lang="ts" module>
	export type GroupOrientation = 'horizontal' | 'vertical';

	// Copied verbatim from upstream `groupVariants` (class-variance-authority).
	const GROUP_BASE =
		'flex w-fit *:focus-visible:z-1 *:has-focus-visible:z-1 has-[>[data-slot=group]]:gap-2 dark:*:[[data-slot=separator]:has(~button:hover):not(:has(~[data-slot=separator]~[data-slot]:hover)),[data-slot=separator]:has(~[data-slot][data-pressed]):not(:has(~[data-slot=separator]~[data-slot][data-pressed]))]:before:bg-input/64 dark:*:[button:hover~[data-slot=separator]:not([data-slot]:hover~[data-slot=separator]~[data-slot=separator]),[data-slot][data-pressed]~[data-slot=separator]:not([data-slot][data-pressed]~[data-slot=separator]~[data-slot=separator])]:before:bg-input/64';

	const GROUP_ORIENTATIONS: Record<GroupOrientation, string> = {
		horizontal:
			'*:data-slot:has-[~[data-slot]]:rounded-e-none *:data-slot:has-[~[data-slot]]:border-e-0 *:data-slot:has-[~[data-slot]]:before:rounded-e-none *:data-slot:not-data-[slot=separator]:has-[~[data-slot]]:before:-end-[0.5px] *:pointer-coarse:after:min-w-auto *:[[data-slot]~[data-slot]]:rounded-s-none *:[[data-slot]~[data-slot]]:border-s-0 *:[[data-slot]~[data-slot]]:before:rounded-s-none *:[[data-slot]~[data-slot]:not([data-slot=separator])]:before:-start-[0.5px]',
		vertical:
			'flex-col *:data-slot:has-[~[data-slot]]:rounded-b-none *:data-slot:has-[~[data-slot]]:border-b-0 *:data-slot:has-[~[data-slot]]:before:rounded-b-none *:data-slot:not-data-[slot=separator]:has-[~[data-slot]]:before:-bottom-[0.5px] *:data-slot:not-data-[slot=separator]:has-[~[data-slot]]:before:hidden dark:*:first:before:block dark:*:last:before:hidden *:pointer-coarse:after:min-h-auto *:[[data-slot]~[data-slot]]:rounded-t-none *:[[data-slot]~[data-slot]]:border-t-0 *:[[data-slot]~[data-slot]]:before:rounded-t-none *:[[data-slot]~[data-slot]:not([data-slot=separator])]:before:-top-[0.5px]'
	};

	/** Port of upstream `groupVariants` (class-variance-authority). Defaults to horizontal. */
	export function groupVariants(options?: {
		orientation?: GroupOrientation;
		class?: string;
	}): string {
		const orientation = options?.orientation ?? 'horizontal';
		return [GROUP_BASE, GROUP_ORIENTATIONS[orientation], options?.class]
			.filter(Boolean)
			.join(' ');
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { DarkModeProps } from '../../dark-mode.js';
	import { cn } from '../../utils.js';

	export interface GroupProps extends DarkModeProps {
		orientation?: GroupOrientation;
		class?: string;
		/** Alias of `class`, matching the upstream React prop name. Both are merged. */
		className?: string;
		children: Snippet;
		[key: string]: unknown;
	}

	let {
		orientation,
		class: className = '',
		className: classNameAlias = '',
		children,
		isDark = false,
		// Accepted for shared-contract parity but intentionally unused: the
		// parent owns the theme, so this primitive never invokes the callback.
		onIsDarkChange: _onIsDarkChange,
		...rest
	}: GroupProps = $props();
</script>

<div
	class={cn(groupVariants({ orientation }), className, classNameAlias, isDark && 'dark')}
	data-orientation={orientation}
	data-slot="group"
	role="group"
	{...rest}
>
	{@render children()}
</div>
