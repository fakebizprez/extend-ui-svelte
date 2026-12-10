// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// The color picker renders its swatch trigger, eyedropper, and copy buttons as
// upstream's <Button size="icon-sm"> (apps/v4/registry/new-york-v4/ui/button.tsx).
// These are that Button's base, size, and variant classes, verbatim. The docs
// site has no Tailwind preflight, so `p-0` and the ghost `bg-transparent`
// stand in for its button reset.

export const BUTTON_BASE =
	"relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border p-0 text-base font-medium whitespace-nowrap transition-shadow outline-none before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 data-loading:text-transparent data-loading:select-none sm:text-sm pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 [&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:shrink-0 [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4";

export const BUTTON_SIZE_ICON_SM = 'size-8 sm:size-7';

export const BUTTON_OUTLINE =
	'border-input bg-popover text-foreground shadow-xs/5 not-dark:bg-clip-padding not-disabled:not-active:not-data-pressed:before:shadow-[0_1px_--theme(--color-black/4%)] hover:bg-accent/50 data-pressed:bg-accent/50 *:data-[slot=button-loading-indicator]:text-foreground dark:bg-input/32 dark:not-disabled:before:shadow-[0_-1px_--theme(--color-white/2%)] dark:not-disabled:not-active:not-data-pressed:before:shadow-[0_-1px_--theme(--color-white/6%)] dark:hover:bg-input/64 dark:data-pressed:bg-input/64 [:disabled,:active,[data-pressed]]:shadow-none';

export const BUTTON_GHOST =
	'border-transparent bg-transparent text-foreground hover:bg-accent data-pressed:bg-accent *:data-[slot=button-loading-indicator]:text-foreground';
