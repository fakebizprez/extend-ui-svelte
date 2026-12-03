// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { fireEvent, render, screen } from '@testing-library/svelte';
import Group from './Group.svelte';
import GroupSeparator from './GroupSeparator.svelte';
import GroupText from './GroupText.svelte';
import { ButtonGroup, ButtonGroupSeparator, ButtonGroupText, groupVariants } from './index.js';

function textChildren(html: string) {
	return createRawSnippet(() => ({ render: () => html }));
}

describe('Group', () => {
	it('renders children inside a group with the group data slot', () => {
		const children = textChildren('<button type="button">One</button>');
		render(Group, { children });

		const group = screen.getByRole('group');
		expect(group).toHaveAttribute('data-slot', 'group');
		expect(screen.getByRole('button', { name: 'One' })).toBeInTheDocument();
	});

	it('lays out horizontally by default and vertically on request', () => {
		const children = textChildren('<span>x</span>');
		const first = render(Group, { children });
		expect(first.container.firstElementChild?.className).toContain('flex');
		expect(first.container.firstElementChild).not.toHaveClass('flex-col');
		first.unmount();

		render(Group, { children, orientation: 'vertical' });
		const group = screen.getByRole('group');
		expect(group).toHaveAttribute('data-orientation', 'vertical');
		expect(group.className).toContain('flex-col');
	});

	it('merges a consumer class onto the root', () => {
		render(Group, { children: textChildren('<span>x</span>'), class: 'extra-class' });

		expect(screen.getByRole('group')).toHaveClass('extra-class');
	});

	it('spreads extra props onto the root element', () => {
		render(Group, { children: textChildren('<span>x</span>'), 'aria-label': 'actions', id: 'g1' });

		const group = screen.getByRole('group', { name: 'actions' });
		expect(group).toHaveAttribute('id', 'g1');
	});

	it('reflects the parent dark-mode flag with a dark class', async () => {
		const children = textChildren('<span>x</span>');
		const { container, rerender } = render(Group, { children, isDark: false });
		const root = () => container.firstElementChild as HTMLElement;

		expect(root()).not.toHaveClass('dark');

		await rerender({ children, isDark: true });
		expect(root()).toHaveClass('dark');

		await rerender({ children, isDark: false });
		expect(root()).not.toHaveClass('dark');
	});

	it('never fires onIsDarkChange itself: the parent owns the theme', async () => {
		const onIsDarkChange = vi.fn();
		render(Group, { children: textChildren('<span>x</span>'), isDark: true, onIsDarkChange });

		await fireEvent.click(screen.getByRole('group'));
		expect(onIsDarkChange).not.toHaveBeenCalled();
	});

	it('exposes the ButtonGroup alias and the variants helper', () => {
		expect(ButtonGroup).toBe(Group);
		expect(groupVariants()).toContain('flex');
		expect(groupVariants({ orientation: 'vertical' })).toContain('flex-col');
		expect(groupVariants({ class: 'merged' })).toContain('merged');
	});
});

describe('GroupText', () => {
	it('renders static text content with the group-text slot', () => {
		render(GroupText, { children: textChildren('<span>Filter</span>') });

		const text = screen.getByText('Filter');
		expect(text.parentElement).toHaveAttribute('data-slot', 'group-text');
	});

	it('merges class and dark mode onto the root', () => {
		const { container } = render(GroupText, {
			children: textChildren('<span>Filter</span>'),
			class: 'extra',
			isDark: true
		});

		expect(container.firstElementChild).toHaveClass('extra');
		expect(container.firstElementChild).toHaveClass('dark');
		expect(ButtonGroupText).toBe(GroupText);
	});
});

describe('GroupSeparator', () => {
	it('renders a vertical separator by default', () => {
		render(GroupSeparator);

		const separator = screen.getByRole('separator');
		expect(separator).toHaveAttribute('data-slot', 'separator');
		expect(separator).toHaveAttribute('data-orientation', 'vertical');
		expect(separator).toHaveAttribute('aria-orientation', 'vertical');
	});

	it('renders horizontally on request and merges class and dark mode', () => {
		render(GroupSeparator, { orientation: 'horizontal', class: 'extra', isDark: true });

		const separator = screen.getByRole('separator');
		expect(separator).toHaveAttribute('data-orientation', 'horizontal');
		expect(separator).toHaveClass('extra');
		expect(separator).toHaveClass('dark');
		expect(ButtonGroupSeparator).toBe(GroupSeparator);
	});
});

// Class lists copied verbatim from upstream apps/v4/components/ui/group.tsx and
// registry/new-york-v4/ui/separator.tsx (extend-hq/ui@54adccfb). The port must
// emit exactly these utilities so the computed styles match.
const UPSTREAM_GROUP_BASE =
	'flex w-fit *:focus-visible:z-1 *:has-focus-visible:z-1 has-[>[data-slot=group]]:gap-2 dark:*:[[data-slot=separator]:has(~button:hover):not(:has(~[data-slot=separator]~[data-slot]:hover)),[data-slot=separator]:has(~[data-slot][data-pressed]):not(:has(~[data-slot=separator]~[data-slot][data-pressed]))]:before:bg-input/64 dark:*:[button:hover~[data-slot=separator]:not([data-slot]:hover~[data-slot=separator]~[data-slot=separator]),[data-slot][data-pressed]~[data-slot=separator]:not([data-slot][data-pressed]~[data-slot=separator]~[data-slot=separator])]:before:bg-input/64';
const UPSTREAM_GROUP_HORIZONTAL =
	'*:data-slot:has-[~[data-slot]]:rounded-e-none *:data-slot:has-[~[data-slot]]:border-e-0 *:data-slot:has-[~[data-slot]]:before:rounded-e-none *:data-slot:not-data-[slot=separator]:has-[~[data-slot]]:before:-end-[0.5px] *:pointer-coarse:after:min-w-auto *:[[data-slot]~[data-slot]]:rounded-s-none *:[[data-slot]~[data-slot]]:border-s-0 *:[[data-slot]~[data-slot]]:before:rounded-s-none *:[[data-slot]~[data-slot]:not([data-slot=separator])]:before:-start-[0.5px]';
const UPSTREAM_GROUP_VERTICAL =
	'flex-col *:data-slot:has-[~[data-slot]]:rounded-b-none *:data-slot:has-[~[data-slot]]:border-b-0 *:data-slot:has-[~[data-slot]]:before:rounded-b-none *:data-slot:not-data-[slot=separator]:has-[~[data-slot]]:before:-bottom-[0.5px] *:data-slot:not-data-[slot=separator]:has-[~[data-slot]]:before:hidden dark:*:first:before:block dark:*:last:before:hidden *:pointer-coarse:after:min-h-auto *:[[data-slot]~[data-slot]]:rounded-t-none *:[[data-slot]~[data-slot]]:border-t-0 *:[[data-slot]~[data-slot]]:before:rounded-t-none *:[[data-slot]~[data-slot]:not([data-slot=separator])]:before:-top-[0.5px]';
const UPSTREAM_GROUP_TEXT =
	"relative inline-flex items-center gap-2 rounded-lg border border-input bg-muted px-[calc(--spacing(3)-1px)] text-base whitespace-nowrap text-muted-foreground shadow-xs/5 transition-shadow outline-none not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/6%)] sm:text-sm dark:bg-input/64 dark:before:shadow-[0_-1px_--theme(--color-white/6%)] [&_svg]:-mx-0.5 [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4";
// Separator base minus `bg-border`, which upstream's tailwind-merge drops in favor of `bg-input`.
const UPSTREAM_SEPARATOR =
	"shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:not-[[class^='h-']]:not-[[class*='_h-']]:self-stretch";
const UPSTREAM_GROUP_SEPARATOR =
	'pointer-events-none relative z-2 bg-input before:absolute before:inset-0 has-[+[data-slot=input-control]:focus-within,+[data-slot=input-group]:focus-within,+[data-slot=select-trigger]:focus-visible+*,+[data-slot=number-field]:focus-within]:translate-x-px has-[+[data-slot=input-control]:focus-within,+[data-slot=input-group]:focus-within,+[data-slot=select-trigger]:focus-visible+*,+[data-slot=number-field]:focus-within]:bg-ring dark:before:bg-input/32 [[data-slot=input-control]:focus-within+&,[data-slot=input-group]:focus-within+&,[data-slot=select-trigger]:focus-visible+*+&,[data-slot=number-field]:focus-within+&,[data-slot=number-field]:focus-within+input+&]:bg-ring [[data-slot=input-control]:focus-within+&,[data-slot=input-group]:focus-within+&,[data-slot=select-trigger]:focus-visible+*+&,[data-slot=number-field]:focus-within+input+&]:-translate-x-px';

describe('upstream class contract', () => {
	it('groupVariants emits upstream base and orientation classes verbatim', () => {
		expect(groupVariants()).toBe(`${UPSTREAM_GROUP_BASE} ${UPSTREAM_GROUP_HORIZONTAL}`);
		expect(groupVariants({ orientation: 'vertical' })).toBe(
			`${UPSTREAM_GROUP_BASE} ${UPSTREAM_GROUP_VERTICAL}`
		);
	});

	it('Group roots carry the before-pseudo joins, focus z-index and dark separator tints', () => {
		const children = textChildren('<span>x</span>');
		const horizontal = render(Group, { children });
		const root = horizontal.container.firstElementChild as HTMLElement;
		for (const token of `${UPSTREAM_GROUP_BASE} ${UPSTREAM_GROUP_HORIZONTAL}`.split(' ')) {
			expect(root.classList.contains(token), token).toBe(true);
		}
		horizontal.unmount();

		render(Group, { children, orientation: 'vertical' });
		const vertical = screen.getByRole('group');
		for (const token of UPSTREAM_GROUP_VERTICAL.split(' ')) {
			expect(vertical.classList.contains(token), token).toBe(true);
		}
	});

	it('GroupText carries the upstream surface, before-pseudo highlight and dark classes', () => {
		const { container } = render(GroupText, { children: textChildren('<span>$</span>') });
		const root = container.firstElementChild as HTMLElement;
		for (const token of UPSTREAM_GROUP_TEXT.split(' ')) {
			expect(root.classList.contains(token), token).toBe(true);
		}
	});

	it('GroupSeparator carries the separator base and the focus-ring shift classes', () => {
		render(GroupSeparator);
		const separator = screen.getByRole('separator');
		for (const token of `${UPSTREAM_SEPARATOR} ${UPSTREAM_GROUP_SEPARATOR}`.split(' ')) {
			expect(separator.classList.contains(token), token).toBe(true);
		}
		// tailwind-merge drops the separator's bg-border upstream; the port never emits it.
		expect(separator).not.toHaveClass('bg-border');
	});
});

describe('className alias', () => {
	it('merges className and class onto each root', () => {
		const children = textChildren('<span>x</span>');
		const group = render(Group, { children, class: 'from-class', className: 'from-classname' });
		const root = group.container.firstElementChild as HTMLElement;
		expect(root).toHaveClass('from-class');
		expect(root).toHaveClass('from-classname');
		group.unmount();

		const text = render(GroupText, { children, className: 'text-alias' });
		expect(text.container.firstElementChild).toHaveClass('text-alias');
		text.unmount();

		render(GroupSeparator, { className: 'sep-alias' });
		expect(screen.getByRole('separator')).toHaveClass('sep-alias');
	});
});
