<!-- MIT License — Svelte 5 port of Extend UI group. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import { onMount } from 'svelte';
	import { Group, GroupSeparator, GroupText } from '#lib/components/group/index.js';

	let isDark = $derived(docsTheme.isDark);
	// Set once hydrated so tests know the controls are live.
	let ready = $state(false);
	onMount(() => (ready = true));
	let lastAction = $state('none');

	// Demo buttons use upstream Button's outline variant at the default size
	// (base, size, and variant classes), so the group's joining is visible:
	// square inner corners, shared edges, clipped before-pseudo highlights.
	const buttonClass =
		"relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border text-base font-medium whitespace-nowrap transition-shadow outline-none before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 sm:text-sm pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 [&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:shrink-0 h-9 px-[calc(--spacing(3)-1px)] sm:h-8 border-input bg-popover text-foreground shadow-xs/5 not-dark:bg-clip-padding not-disabled:not-active:not-data-pressed:before:shadow-[0_1px_--theme(--color-black/4%)] hover:bg-accent/50 data-pressed:bg-accent/50 dark:bg-input/32 dark:not-disabled:before:shadow-[0_-1px_--theme(--color-white/2%)] dark:not-disabled:not-active:not-data-pressed:before:shadow-[0_-1px_--theme(--color-white/6%)] dark:hover:bg-input/64 dark:data-pressed:bg-input/64 [:disabled,:active,[data-pressed]]:shadow-none";

	// Upstream Input's control wrapper (`data-slot="input-control"`) and field
	// classes. `w-full` is left out: upstream's tailwind-merge drops it for the
	// width each demo field sets.
	const inputControlClass =
		'relative inline-flex rounded-lg border border-input bg-popover text-base text-foreground shadow-xs/5 ring-ring/24 transition-shadow not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] not-has-disabled:not-has-focus-visible:before:shadow-[0_1px_--theme(--color-black/4%)] has-focus-visible:border-ring has-focus-visible:ring-[3px] has-[:disabled,:focus-visible]:shadow-none sm:text-sm dark:bg-input/32 dark:not-has-disabled:not-has-focus-visible:before:shadow-[0_-1px_--theme(--color-white/6%)]';
	const inputClass =
		'h-8.5 w-full min-w-0 rounded-[inherit] border-0 bg-transparent px-[calc(--spacing(3)-1px)] leading-8.5 text-inherit outline-none placeholder:text-muted-foreground/72 sm:h-7.5 sm:leading-7.5';
</script>

<h1>Group</h1>
<p>
	Joins related controls into one unit: adjacent items share edges, and separators or static
	text can sit between them. Dark mode is controlled by the parent through <code>isDark</code>;
	the toggle below lives outside the component.
</p>
<p data-ready={ready || undefined}>
	<label>
		<input type="checkbox" bind:checked={isDark} />
		Dark mode
	</label>
</p>

<h2>Horizontal with separators</h2>
<Group aria-label="Clipboard actions" {isDark}>
	{#each ['Copy', 'Paste', 'Cut'] as action, index (action)}
		{#if index > 0}
			<GroupSeparator {isDark} />
		{/if}
		<button type="button" data-slot="button" class={buttonClass} onclick={() => (lastAction = action)}>
			{action}
		</button>
	{/each}
</Group>
<p data-testid="group-last-action">Last action: {lastAction}</p>

<h2>Vertical</h2>
<Group aria-label="Vertical actions" orientation="vertical" {isDark}>
	<button type="button" data-slot="button" class={buttonClass}>Move up</button>
	<GroupSeparator orientation="horizontal" {isDark} />
	<button type="button" data-slot="button" class={buttonClass}>Move down</button>
</Group>

<h2>With text</h2>
<Group aria-label="Amount" {isDark}>
	<GroupText {isDark}>$</GroupText>
	<input
		data-slot="input-control"
		aria-label="Amount value"
		value="250.00"
		class="h-9 w-32 min-w-0 border border-input bg-background px-[calc(--spacing(3)-1px)] text-base text-foreground outline-none sm:h-8 sm:text-sm dark:bg-input/32"
	/>
	<GroupText {isDark}>USD</GroupText>
</Group>

<h2>Formula bar</h2>
<p>
	Inputs, separators, and text in one group, like upstream's spreadsheet editor. A separator
	next to a focused input turns into the focus ring.
</p>
<Group aria-label="Formula bar" class="w-full max-w-md" {isDark}>
	<span data-slot="input-control" class="{inputControlClass} w-24 shrink-0">
		<input aria-label="Cell address" value="B2" readonly class="{inputClass} font-mono text-xs" />
	</span>
	<GroupSeparator {isDark} />
	<GroupText class="w-9 shrink-0 justify-center px-0 text-[11px] font-semibold italic" {isDark}>
		fx
	</GroupText>
	<GroupSeparator {isDark} />
	<span data-slot="input-control" class="{inputControlClass} min-w-0 flex-1">
		<input aria-label="Formula" value="=SUM(A1:A9)" class={inputClass} />
	</span>
</Group>

<h2>Nested groups</h2>
<Group aria-label="Toolbar" {isDark}>
	<Group aria-label="History" {isDark}>
		<button type="button" data-slot="button" class={buttonClass}>Undo</button>
		<button type="button" data-slot="button" class={buttonClass}>Redo</button>
	</Group>
	<Group aria-label="Zoom" {isDark}>
		<button type="button" data-slot="button" class={buttonClass}>Zoom out</button>
		<button type="button" data-slot="button" class={buttonClass}>Zoom in</button>
	</Group>
</Group>

<section aria-labelledby="differences-from-upstream">
	<h2 id="differences-from-upstream">Differences from upstream</h2>
	<ul>
		<li>
			Exported as <code>Group</code>, <code>GroupText</code>, <code>GroupSeparator</code> and the
			upstream aliases <code>ButtonGroup</code>, <code>ButtonGroupText</code>,
			<code>ButtonGroupSeparator</code>. <code>className</code> and <code>class</code> are both
			accepted.
		</li>
		<li><code>children</code> is a Svelte snippet instead of a React node.</li>
		<li>
			<code>GroupText</code> has no <code>render</code> prop (Base UI <code>useRender</code> is
			React-only); it always renders a <code>div</code>.
		</li>
		<li>
			<code>GroupSeparator</code> renders its own separator element instead of wrapping the
			shadcn <code>Separator</code>.
		</li>
		<li>
			Accepts <code>isDark</code> and <code>onIsDarkChange</code>; it reflects <code>isDark</code>
			and never calls <code>onIsDarkChange</code>.
		</li>
	</ul>
</section>

<p><a href="/">Back to overview</a></p>
