// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import type { SchemaBuilderProperty } from './SchemaBuilder.svelte';
import {
	ROOT_SCHEMA_CONTAINER_ID,
	canDropProperty,
	describePropertyDropTarget,
	findPropertyLocation,
	getArrayObjectContainerId,
	getContainerProperties,
	getObjectContainerId,
	isNoopPropertyDrop,
	isPropertyContainerId,
	listPropertyDropTargets,
	moveProperty,
	movePropertyToTarget,
	propertyOwnsContainer,
	resolvePointerDropTarget,
	type DropGeometry,
	type Rect
} from './schema-tree.js';

const field = (id: string, extra: Partial<SchemaBuilderProperty> = {}): SchemaBuilderProperty => ({
	id,
	key: id,
	type: 'string',
	description: '',
	...extra
});

// root: a, obj { o1, inner { i1 } }, arr [ { r1, r2 } ], b
function tree(): SchemaBuilderProperty[] {
	return [
		field('a'),
		field('obj', {
			type: 'object',
			properties: [field('o1'), field('inner', { type: 'object', properties: [field('i1')] })]
		}),
		field('arr', { type: 'array', items: { type: 'object', properties: [field('r1'), field('r2')] } }),
		field('b')
	];
}

const keys = (properties: SchemaBuilderProperty[] | null) => (properties ?? []).map((p) => p.id);

describe('schema tree: containers', () => {
	it('names containers like upstream', () => {
		expect(ROOT_SCHEMA_CONTAINER_ID).toBe('schema-root');
		expect(getObjectContainerId('obj')).toBe('object:obj');
		expect(getArrayObjectContainerId('arr')).toBe('array-object:arr');
		expect(isPropertyContainerId('object:obj')).toBe(true);
		expect(isPropertyContainerId('array-object:arr')).toBe(true);
		expect(isPropertyContainerId('schema-root')).toBe(true);
		expect(isPropertyContainerId('obj')).toBe(false);
	});

	it('finds a property at any depth with its container and index', () => {
		const properties = tree();
		expect(findPropertyLocation(properties, 'b')).toMatchObject({
			containerId: 'schema-root',
			index: 3
		});
		expect(findPropertyLocation(properties, 'i1')).toMatchObject({
			containerId: 'object:inner',
			index: 0
		});
		expect(findPropertyLocation(properties, 'r2')).toMatchObject({
			containerId: 'array-object:arr',
			index: 1
		});
		expect(findPropertyLocation(properties, 'missing')).toBeNull();
	});

	it('reads container children and knows which containers a property owns', () => {
		const properties = tree();
		expect(keys(getContainerProperties(properties, 'object:inner'))).toEqual(['i1']);
		expect(keys(getContainerProperties(properties, 'array-object:arr'))).toEqual(['r1', 'r2']);
		expect(getContainerProperties(properties, 'object:nope')).toBeNull();
		const obj = findPropertyLocation(properties, 'obj')!.property;
		expect(propertyOwnsContainer(obj, 'object:obj')).toBe(true);
		expect(propertyOwnsContainer(obj, 'object:inner')).toBe(true);
		expect(propertyOwnsContainer(obj, 'array-object:arr')).toBe(false);
	});
});

describe('schema tree: moveProperty (upstream semantics)', () => {
	it('reorders within a container like arrayMove', () => {
		expect(keys(moveProperty(tree(), 'a', 'b'))).toEqual(['obj', 'arr', 'b', 'a']);
		expect(keys(moveProperty(tree(), 'b', 'a'))).toEqual(['b', 'a', 'obj', 'arr']);
	});

	it('moves a nested field out to the root before the property it is over', () => {
		const next = moveProperty(tree(), 'i1', 'b');
		expect(keys(next)).toEqual(['a', 'obj', 'arr', 'i1', 'b']);
		expect(keys(getContainerProperties(next, 'object:inner'))).toEqual([]);
	});

	it('drops onto a container id to append there', () => {
		const next = moveProperty(tree(), 'a', 'array-object:arr');
		expect(keys(getContainerProperties(next, 'array-object:arr'))).toEqual(['r1', 'r2', 'a']);
		expect(keys(next)).toEqual(['obj', 'arr', 'b']);
	});

	it('refuses to move a property into its own descendants', () => {
		const properties = tree();
		expect(moveProperty(properties, 'obj', 'object:inner')).toBe(properties);
		expect(moveProperty(properties, 'obj', 'i1')).toBe(properties);
	});
});

describe('schema tree: movePropertyToTarget', () => {
	it('inserts into another container at the slot index', () => {
		const next = movePropertyToTarget(tree(), 'b', { containerId: 'object:obj', index: 1 });
		expect(keys(getContainerProperties(next, 'object:obj'))).toEqual(['o1', 'b', 'inner']);
		expect(keys(next)).toEqual(['a', 'obj', 'arr']);
	});

	it('accounts for the removed slot when moving down within a container', () => {
		const next = movePropertyToTarget(tree(), 'a', { containerId: ROOT_SCHEMA_CONTAINER_ID, index: 3 });
		expect(keys(next)).toEqual(['obj', 'arr', 'a', 'b']);
	});

	it('moves a whole object, with its children, into an array item', () => {
		const properties = tree();
		const withObjectInArray = movePropertyToTarget(properties, 'inner', {
			containerId: 'array-object:arr',
			index: 0
		});
		expect(keys(getContainerProperties(withObjectInArray, 'array-object:arr'))).toEqual([
			'inner',
			'r1',
			'r2'
		]);
		expect(keys(getContainerProperties(withObjectInArray, 'object:inner'))).toEqual(['i1']);
	});

	it('returns the same array for no-op and invalid drops', () => {
		const properties = tree();
		expect(movePropertyToTarget(properties, 'a', { containerId: 'schema-root', index: 0 })).toBe(
			properties
		);
		expect(movePropertyToTarget(properties, 'a', { containerId: 'schema-root', index: 1 })).toBe(
			properties
		);
		expect(movePropertyToTarget(properties, 'obj', { containerId: 'object:inner', index: 0 })).toBe(
			properties
		);
		expect(movePropertyToTarget(properties, 'a', { containerId: 'object:nope', index: 0 })).toBe(
			properties
		);
		expect(movePropertyToTarget(properties, 'a', { containerId: 'object:obj', index: 9 })).toBe(
			properties
		);
	});

	it('does not mutate the input tree', () => {
		const properties = tree();
		const before = JSON.stringify(properties);
		movePropertyToTarget(properties, 'i1', { containerId: 'schema-root', index: 0 });
		expect(JSON.stringify(properties)).toBe(before);
	});

	it('validates drops', () => {
		const properties = tree();
		expect(canDropProperty(properties, 'obj', { containerId: 'object:obj', index: 0 })).toBe(false);
		expect(canDropProperty(properties, 'obj', { containerId: 'object:inner', index: 0 })).toBe(false);
		expect(canDropProperty(properties, 'obj', { containerId: 'array-object:arr', index: 2 })).toBe(
			true
		);
		expect(isNoopPropertyDrop(properties, 'o1', { containerId: 'object:obj', index: 1 })).toBe(true);
		expect(isNoopPropertyDrop(properties, 'o1', { containerId: 'object:obj', index: 2 })).toBe(
			false
		);
	});
});

describe('schema tree: keyboard drop targets', () => {
	it('lists every slot in document order, skipping the dragged subtree and duplicate slots', () => {
		const targets = listPropertyDropTargets(tree(), 'inner').map(
			(target) => `${target.containerId}#${target.index}`
		);
		expect(targets).toEqual([
			'schema-root#0',
			'schema-root#1',
			'object:obj#0',
			'object:obj#1', // current position
			'schema-root#2',
			'array-object:arr#0',
			'array-object:arr#1',
			'array-object:arr#2',
			'schema-root#3',
			'schema-root#4'
		]);
	});

	it('describes a slot as its final position among siblings', () => {
		const properties = tree();
		expect(
			describePropertyDropTarget(properties, 'b', { containerId: 'object:obj', index: 2 })
		).toEqual({ position: 3, count: 3, parentKey: 'obj' });
		expect(
			describePropertyDropTarget(properties, 'a', { containerId: 'schema-root', index: 3 })
		).toEqual({ position: 3, count: 4, parentKey: null });
	});
});

function rect(left: number, top: number, width: number, height: number): Rect {
	return { left, top, width, height, right: left + width, bottom: top + height };
}

// Layout, 400px wide. Header rows are 20px tall.
//   root  container  0..400 x 0..300
//   a     block/row  y 0..20
//   obj   block      y 30..150, row y 30..50, container object:obj y 60..150 (x 20..400)
//     o1    row      y 60..80
//     inner block    y 90..140, row y 90..110, container object:inner y 115..140 (x 40..400)
//       i1  row      y 115..135
//   arr   block      y 160..230, row y 160..180, container array-object:arr y 185..230 (x 20..400)
//     r1 row y 185..205, r2 row y 207..227
//   b     row        y 240..260
function geometry(x: number, y: number): DropGeometry {
	return {
		pointer: { x, y },
		blocks: new Map([
			['a', rect(0, 0, 400, 20)],
			['obj', rect(0, 30, 400, 120)],
			['o1', rect(20, 60, 380, 20)],
			['inner', rect(20, 90, 380, 50)],
			['i1', rect(40, 115, 360, 20)],
			['arr', rect(0, 160, 400, 70)],
			['r1', rect(20, 185, 380, 20)],
			['r2', rect(20, 207, 380, 20)],
			['b', rect(0, 240, 400, 20)]
		]),
		rows: new Map([
			['a', rect(0, 0, 400, 20)],
			['obj', rect(0, 30, 400, 20)],
			['o1', rect(20, 60, 380, 20)],
			['inner', rect(20, 90, 380, 20)],
			['i1', rect(40, 115, 360, 20)],
			['arr', rect(0, 160, 400, 20)],
			['r1', rect(20, 185, 380, 20)],
			['r2', rect(20, 207, 380, 20)],
			['b', rect(0, 240, 400, 20)]
		]),
		containers: new Map([
			['schema-root', rect(0, 0, 400, 300)],
			['object:obj', rect(20, 60, 380, 90)],
			['object:inner', rect(40, 115, 360, 25)],
			['array-object:arr', rect(20, 185, 380, 45)]
		])
	};
}

describe('schema tree: pointer drop target', () => {
	it('drops into the deepest container under the pointer, by row midpoints', () => {
		// Lower half of r1: after r1 in the array item object.
		expect(resolvePointerDropTarget(tree(), 'b', geometry(300, 200))).toEqual({
			containerId: 'array-object:arr',
			index: 1
		});
		// Upper half of i1: before it.
		expect(resolvePointerDropTarget(tree(), 'a', geometry(300, 118))).toEqual({
			containerId: 'object:inner',
			index: 0
		});
	});

	it('drags a nested field out to the root level', () => {
		// Below the last root row: end of the root list.
		expect(resolvePointerDropTarget(tree(), 'i1', geometry(200, 280))).toEqual({
			containerId: 'schema-root',
			index: 4
		});
		// Upper half of b: before b.
		expect(resolvePointerDropTarget(tree(), 'r1', geometry(200, 242))).toEqual({
			containerId: 'schema-root',
			index: 3
		});
	});

	it('projects into an object when the pointer is right of 18% of its header row', () => {
		expect(resolvePointerDropTarget(tree(), 'b', geometry(200, 45))).toEqual({
			containerId: 'object:obj',
			index: 0
		});
		// Left 18%: a sibling slot in the parent container instead.
		expect(resolvePointerDropTarget(tree(), 'b', geometry(40, 45))).toEqual({
			containerId: 'schema-root',
			index: 2
		});
	});

	it('returns null over the dragged field itself, its descendants, or a no-op slot', () => {
		// Over obj's own nested list while dragging obj.
		expect(resolvePointerDropTarget(tree(), 'obj', geometry(300, 120))).toBeNull();
		// Upper half of obj's row while dragging a: the slot right after a, a no-op.
		expect(resolvePointerDropTarget(tree(), 'a', geometry(30, 32))).toBeNull();
		// Outside every container.
		expect(resolvePointerDropTarget(tree(), 'a', geometry(200, 400))).toBeNull();
	});
});
