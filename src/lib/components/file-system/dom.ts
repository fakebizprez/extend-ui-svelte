// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Small DOM attachments shared by the file-system views. Every one degrades
// gracefully where layout APIs are missing (SSR, jsdom).

import type { Attachment } from 'svelte/attachments';

export type ElementSize = { width: number; height: number };

/**
 * Reports the element's client size now and on every resize. Without
 * ResizeObserver only the initial measure is reported.
 */
export function observeSize(onSize: (size: ElementSize) => void): Attachment<HTMLElement> {
	return (node) => {
		const measure = () => onSize({ width: node.clientWidth, height: node.clientHeight });
		measure();
		if (typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(measure);
		observer.observe(node);
		return () => observer.disconnect();
	};
}

/** Reports the element's scroll offsets now and on every scroll. */
export function observeScroll(
	onScroll: (offset: { top: number; left: number }) => void
): Attachment<HTMLElement> {
	return (node) => {
		const update = () => onScroll({ top: node.scrollTop, left: node.scrollLeft });
		update();
		node.addEventListener('scroll', update, { passive: true });
		return () => node.removeEventListener('scroll', update);
	};
}

/**
 * Calls `onDismiss` for a pointer press outside `node` (and outside any
 * element in `ignore`, e.g. the trigger that toggles it).
 */
export function dismissOnOutsidePress(
	onDismiss: () => void,
	ignore: () => (Element | null | undefined)[] = () => []
): Attachment<HTMLElement> {
	return (node) => {
		const onPointerDown = (event: PointerEvent | MouseEvent) => {
			const target = event.target as Node | null;
			if (!target || node.contains(target)) return;
			if (ignore().some((element) => element?.contains(target))) return;
			onDismiss();
		};
		document.addEventListener('mousedown', onPointerDown, true);
		return () => document.removeEventListener('mousedown', onPointerDown, true);
	};
}

const FOCUSABLE =
	'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusableWithin(root: HTMLElement): HTMLElement[] {
	return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
		(element) => !element.closest('[inert]') && !element.hasAttribute('inert')
	);
}

/**
 * Moves focus among `selector` items inside `container` for ArrowUp,
 * ArrowDown, Home, and End (menus and listbox popups). Returns whether the
 * key was handled.
 */
export function moveFocusAmong(container: HTMLElement, selector: string, key: string): boolean {
	const items = Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
		(element) =>
			!element.hasAttribute('disabled') && element.getAttribute('aria-disabled') !== 'true'
	);
	if (items.length === 0) return false;
	const current = items.indexOf(document.activeElement as HTMLElement);
	let next: number;
	if (key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
	else if (key === 'ArrowUp') {
		next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
	} else if (key === 'Home') next = 0;
	else if (key === 'End') next = items.length - 1;
	else return false;
	items[next].focus();
	return true;
}

/** The element in `root` carrying `data-path` equal to `path`. */
export function elementForPath(root: ParentNode | null | undefined, path: string): HTMLElement | null {
	if (!root) return null;
	for (const element of root.querySelectorAll<HTMLElement>('[data-path]')) {
		if (element.dataset.path === path) return element;
	}
	return null;
}
