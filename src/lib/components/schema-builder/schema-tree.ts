// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Schema-builder tree moves, ported from the dnd-kit helpers in
// apps/v4/components/extend/schema-builder.tsx (findPropertyLocation,
// propertyOwnsContainer, get/setContainerProperties, moveProperty and the
// pointer collision rules). Framework-free so the drop math is unit-testable:
// the component feeds it DOM rects, the tests feed it plain numbers.
import type { SchemaBuilderProperty } from './SchemaBuilder.svelte';

export const ROOT_SCHEMA_CONTAINER_ID = 'schema-root';

/** Share of a header row, from its left edge, that still means "next to" rather than "into" (upstream: 0.18). */
export const PROPERTY_NEST_PROJECTION_RATIO = 0.18;

export function getObjectContainerId(propertyId: string): string {
	return `object:${propertyId}`;
}

export function getArrayObjectContainerId(propertyId: string): string {
	return `array-object:${propertyId}`;
}

export function isPropertyContainerId(id: string): boolean {
	return id === ROOT_SCHEMA_CONTAINER_ID || id.startsWith('object:') || id.startsWith('array-object:');
}

/** The container that holds a property's children, or null for leaves. */
export function getPropertyChildContainerId(property: SchemaBuilderProperty): string | null {
	if (property.type === 'object') return getObjectContainerId(property.id);
	if (property.type === 'array' && property.items?.type === 'object') {
		return getArrayObjectContainerId(property.id);
	}
	return null;
}

function childProperties(property: SchemaBuilderProperty): SchemaBuilderProperty[] {
	if (property.type === 'object') return property.properties ?? [];
	if (property.type === 'array' && property.items?.type === 'object') {
		return property.items.properties ?? [];
	}
	return [];
}

export interface PropertyLocation {
	containerId: string;
	index: number;
	property: SchemaBuilderProperty;
}

export function findPropertyLocation(
	properties: SchemaBuilderProperty[],
	propertyId: string,
	containerId = ROOT_SCHEMA_CONTAINER_ID
): PropertyLocation | null {
	for (let index = 0; index < properties.length; index += 1) {
		const property = properties[index];
		if (property.id === propertyId) return { containerId, index, property };
		const childContainerId = getPropertyChildContainerId(property);
		if (childContainerId) {
			const nested = findPropertyLocation(childProperties(property), propertyId, childContainerId);
			if (nested) return nested;
		}
	}
	return null;
}

/** True when containerId is the property's own child container or lies anywhere below it. */
export function propertyOwnsContainer(property: SchemaBuilderProperty, containerId: string): boolean {
	const own = getPropertyChildContainerId(property);
	if (!own) return false;
	if (own === containerId) return true;
	return childProperties(property).some((child) => propertyOwnsContainer(child, containerId));
}

/** Children of a container, or null when no such container exists. */
export function getContainerProperties(
	properties: SchemaBuilderProperty[],
	containerId: string
): SchemaBuilderProperty[] | null {
	if (containerId === ROOT_SCHEMA_CONTAINER_ID) return properties;
	for (const property of properties) {
		const own = getPropertyChildContainerId(property);
		if (!own) continue;
		if (own === containerId) return childProperties(property);
		const nested = getContainerProperties(childProperties(property), containerId);
		if (nested) return nested;
	}
	return null;
}

function withChildren(
	property: SchemaBuilderProperty,
	children: SchemaBuilderProperty[]
): SchemaBuilderProperty {
	if (property.type === 'object') return { ...property, properties: children };
	return { ...property, items: { ...property.items!, type: 'object', properties: children } };
}

/** Returns a copy of the tree with one container's children replaced. */
export function setContainerProperties(
	properties: SchemaBuilderProperty[],
	containerId: string,
	next: SchemaBuilderProperty[]
): SchemaBuilderProperty[] {
	if (containerId === ROOT_SCHEMA_CONTAINER_ID) return next;
	let changed = false;
	const result = properties.map((property) => {
		const own = getPropertyChildContainerId(property);
		if (!own) return property;
		if (own === containerId) {
			changed = true;
			return withChildren(property, next);
		}
		const children = childProperties(property);
		const nested = setContainerProperties(children, containerId, next);
		if (nested === children) return property;
		changed = true;
		return withChildren(property, nested);
	});
	return changed ? result : properties;
}

/** A drop slot: insert before `index` in the container's current list (index === length appends). */
export interface PropertyDropTarget {
	containerId: string;
	index: number;
}

export function canDropProperty(
	properties: SchemaBuilderProperty[],
	activeId: string,
	target: PropertyDropTarget
): boolean {
	const active = findPropertyLocation(properties, activeId);
	if (!active) return false;
	const container = getContainerProperties(properties, target.containerId);
	if (!container) return false;
	if (propertyOwnsContainer(active.property, target.containerId)) return false;
	return Number.isInteger(target.index) && target.index >= 0 && target.index <= container.length;
}

/** True when dropping at the slot leaves the field where it is. */
export function isNoopPropertyDrop(
	properties: SchemaBuilderProperty[],
	activeId: string,
	target: PropertyDropTarget
): boolean {
	const active = findPropertyLocation(properties, activeId);
	if (!active || active.containerId !== target.containerId) return false;
	return target.index === active.index || target.index === active.index + 1;
}

/** Moves a field to a slot. Returns the same array when the drop is invalid or changes nothing. */
export function movePropertyToTarget(
	properties: SchemaBuilderProperty[],
	activeId: string,
	target: PropertyDropTarget
): SchemaBuilderProperty[] {
	if (!canDropProperty(properties, activeId, target)) return properties;
	if (isNoopPropertyDrop(properties, activeId, target)) return properties;
	const active = findPropertyLocation(properties, activeId)!;

	const source = getContainerProperties(properties, active.containerId)!;
	let next = setContainerProperties(
		properties,
		active.containerId,
		source.filter((property) => property.id !== activeId)
	);
	let index = target.index;
	if (active.containerId === target.containerId && active.index < index) index -= 1;
	const destination = (getContainerProperties(next, target.containerId) ?? []).slice();
	destination.splice(index, 0, active.property);
	next = setContainerProperties(next, target.containerId, destination);
	return next;
}

/**
 * Upstream's moveProperty(properties, activeId, overId): overId is a property
 * (same container: arrayMove onto its index; other container: insert before it)
 * or a container id (append).
 */
export function moveProperty(
	properties: SchemaBuilderProperty[],
	activeId: string,
	overId: string
): SchemaBuilderProperty[] {
	const active = findPropertyLocation(properties, activeId);
	if (!active) return properties;
	const over = findPropertyLocation(properties, overId);
	const containerId = over?.containerId ?? overId;
	if (!isPropertyContainerId(containerId)) return properties;
	if (over && active.containerId === containerId) {
		// arrayMove(from, to): moving down lands after the over item.
		const index = active.index < over.index ? over.index + 1 : over.index;
		return movePropertyToTarget(properties, activeId, { containerId, index });
	}
	const container = getContainerProperties(properties, containerId);
	if (!container) return properties;
	return movePropertyToTarget(properties, activeId, {
		containerId,
		index: over ? over.index : container.length
	});
}

/**
 * Every slot a field can move to, in document order, for the keyboard path.
 * The dragged field's own subtree is skipped, and its current position appears once.
 */
export function listPropertyDropTargets(
	properties: SchemaBuilderProperty[],
	activeId: string
): PropertyDropTarget[] {
	const active = findPropertyLocation(properties, activeId);
	if (!active) return [];
	const targets: PropertyDropTarget[] = [];
	const walk = (containerId: string, list: SchemaBuilderProperty[]) => {
		for (let index = 0; index <= list.length; index += 1) {
			const duplicate = containerId === active.containerId && index === active.index + 1;
			if (!duplicate) targets.push({ containerId, index });
			const child = list[index];
			if (!child || child.id === activeId) continue;
			const childContainerId = getPropertyChildContainerId(child);
			if (childContainerId) walk(childContainerId, childProperties(child));
		}
	};
	walk(ROOT_SCHEMA_CONTAINER_ID, properties);
	return targets;
}

/** Where a field would end up: 1-based position, sibling count, and the parent field's key (null at the root). */
export function describePropertyDropTarget(
	properties: SchemaBuilderProperty[],
	activeId: string,
	target: PropertyDropTarget
): { position: number; count: number; parentKey: string | null } {
	const active = findPropertyLocation(properties, activeId);
	const container = getContainerProperties(properties, target.containerId) ?? [];
	const same = active?.containerId === target.containerId;
	const index = same && active && active.index < target.index ? target.index - 1 : target.index;
	let parentKey: string | null = null;
	if (target.containerId !== ROOT_SCHEMA_CONTAINER_ID) {
		const parentId = target.containerId.replace(/^(object|array-object):/, '');
		const parent = findPropertyLocation(properties, parentId)?.property;
		parentKey = parent?.key || 'property';
	}
	return {
		position: index + 1,
		count: same ? container.length : container.length + 1,
		parentKey
	};
}

export interface Rect {
	left: number;
	top: number;
	right: number;
	bottom: number;
	width: number;
	height: number;
}

/** Measured layout for one pointer position: whole field blocks, their header rows, and child lists. */
export interface DropGeometry {
	pointer: { x: number; y: number };
	blocks: Map<string, Rect>;
	rows: Map<string, Rect>;
	containers: Map<string, Rect>;
}

function contains(rect: Rect, x: number, y: number): boolean {
	return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

/**
 * Pointer drop rules, after upstream's schemaCollisionDetection:
 * - over the dragged field (or anything inside it): no target;
 * - the deepest container under the pointer wins;
 * - over a child's header row right of 18% of its width, an object (or array
 *   of objects) takes the field as its first child;
 * - otherwise the slot is set by the header-row midpoints of the container's children.
 * Returns null for no-op slots too, so no drop indicator shows.
 */
export function resolvePointerDropTarget(
	properties: SchemaBuilderProperty[],
	activeId: string,
	geometry: DropGeometry
): PropertyDropTarget | null {
	const active = findPropertyLocation(properties, activeId);
	if (!active) return null;
	const { x, y } = geometry.pointer;
	const activeBlock = geometry.blocks.get(activeId);
	if (activeBlock && contains(activeBlock, x, y)) return null;

	let containerId: string | null = null;
	let smallest = Number.POSITIVE_INFINITY;
	for (const [id, rect] of geometry.containers) {
		if (!contains(rect, x, y)) continue;
		if (propertyOwnsContainer(active.property, id)) continue;
		if (!getContainerProperties(properties, id)) continue;
		const area = rect.width * rect.height;
		if (area < smallest) {
			smallest = area;
			containerId = id;
		}
	}
	if (!containerId) return null;
	const list = getContainerProperties(properties, containerId)!;

	let target: PropertyDropTarget | null = null;
	for (const child of list) {
		if (child.id === activeId) continue;
		const row = geometry.rows.get(child.id);
		if (!row || !contains(row, x, y)) continue;
		const childContainerId = getPropertyChildContainerId(child);
		if (childContainerId && x > row.left + row.width * PROPERTY_NEST_PROJECTION_RATIO) {
			target = { containerId: childContainerId, index: 0 };
		}
		break;
	}

	if (!target) {
		let index = list.length;
		for (let i = 0; i < list.length; i += 1) {
			const row = geometry.rows.get(list[i].id);
			if (row && y < row.top + row.height / 2) {
				index = i;
				break;
			}
		}
		target = { containerId, index };
	}

	if (!canDropProperty(properties, activeId, target)) return null;
	if (isNoopPropertyDrop(properties, activeId, target)) return null;
	return target;
}
