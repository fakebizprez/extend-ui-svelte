<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	SchemaBuilder: visual JSON-schema field builder (rewrite of the React version,
	apps/v4/components/extend/schema-builder.tsx, SchemaBuilderPanel).

	Deliberate changes vs the React version:
	- Also exported as the upstream name SchemaBuilderPanel; `className` is an
	  alias of `class`. defaultSchema defaults to SAMPLE_SCHEMA like upstream.
	- Dark mode is parent-controlled (isDark); the upstream `theme` prop is
	  accepted and wins when given. No app-theme lookup, and no theme switch,
	  so onIsDarkChange is never called.
	- Form and serialized JSON render side by side instead of in tabs.
	- Drag-and-drop uses pointer events instead of dnd-kit, with the same rules
	  (schema-tree.ts): a 6px activation distance, fields move between any
	  nesting levels, a field never drops into its own descendants, and hovering
	  right of 18% of an object's header row drops into it. A drop line marks
	  every target, including same-level reorders (upstream slides the rows), and
	  the floating preview shows the key and type only. Keyboard path as dnd-kit's
	  KeyboardSensor: Space/Enter picks up, ArrowUp/ArrowDown step through every
	  slot in document order, Space/Enter drops, Escape cancels; announcements
	  follow dnd-kit's default wording with field keys and positions instead of
	  ids. No auto-scroll while dragging. Enum values reorder the same way within
	  their list (pointer or keyboard, closest row center), with a drop line
	  instead of sliding rows. Nested editors collapse behind a "Configure
	  schema / enums for <key>" toggle, open by default like upstream.
	- "Add field" / "Add nested field" buttons instead of upstream's "Add property".
	- The JSON pane is SchemaJsonView (also exported, like upstream), which
	  renders plain preformatted JSON instead of a highlighted code file.
	- Port additions: per-field `required` (serialized as `required` on its parent
	  object at every level), onSerializedSchemaChange, and the "Remove field" /
	  "Remove enum value" buttons (upstream cannot remove fields or enum values).
-->
<script module lang="ts">
	export type SchemaBuilderScalarType = 'string' | 'number' | 'integer' | 'boolean' | 'null';
	export type SchemaBuilderFieldType = SchemaBuilderScalarType | 'object' | 'array' | 'enum';
	export type SchemaBuilderArrayScalarType = Exclude<SchemaBuilderScalarType, 'null'>;
	export type SchemaBuilderArrayItemType = SchemaBuilderArrayScalarType | 'object' | 'enum';

	export interface SchemaBuilderEnumValue {
		id: string;
		value: string;
		description: string;
	}

	export interface SchemaBuilderProperty {
		id: string;
		key: string;
		type: SchemaBuilderFieldType;
		description: string;
		required?: boolean;
		enumValues?: SchemaBuilderEnumValue[];
		properties?: SchemaBuilderProperty[];
		items?: {
			type: SchemaBuilderArrayItemType;
			properties?: SchemaBuilderProperty[];
			enumValues?: SchemaBuilderEnumValue[];
		};
	}

	export interface SchemaBuilderSchema {
		properties: SchemaBuilderProperty[];
	}

	/** Upstream theme prop values. */
	export type SchemaBuilderTheme = 'light' | 'dark';

	export interface SerializedSchemaProperty {
		type: string;
		description?: string;
		enum?: string[];
		enumDescriptions?: Record<string, string>;
		properties?: Record<string, SerializedSchemaProperty>;
		required?: string[];
		items?: SerializedSchemaProperty;
	}

	export interface SerializedSchema {
		type: 'object';
		properties: Record<string, SerializedSchemaProperty>;
		required?: string[];
	}

	export const SCHEMA_BUILDER_FIELD_TYPES: SchemaBuilderFieldType[] = [
		'string',
		'number',
		'integer',
		'boolean',
		'null',
		'object',
		'array',
		'enum'
	];

	export const SCHEMA_BUILDER_ARRAY_ITEM_TYPES: SchemaBuilderArrayItemType[] = [
		'string',
		'number',
		'integer',
		'boolean',
		'object',
		'enum'
	];

	/** Upstream's sample bank-statement schema; the default for defaultSchema. */
	export const SAMPLE_SCHEMA: SchemaBuilderSchema = {
		properties: [
			{
				id: 'statement-period',
				key: 'statement_period',
				type: 'string',
				description: 'Date range covered by the bank statement.'
			},
			{
				id: 'account-type',
				key: 'account_type',
				type: 'enum',
				description: 'Account product shown on the statement.',
				enumValues: [
					{
						id: 'account-type-checking',
						value: 'checking',
						description: 'Standard checking account.'
					},
					{
						id: 'account-type-savings',
						value: 'savings',
						description: 'Savings or money market account.'
					}
				]
			},
			{
				id: 'account-holder',
				key: 'account_holder',
				type: 'object',
				description: 'Person or business that owns the account.',
				properties: [
					{
						id: 'holder-name',
						key: 'name',
						type: 'string',
						description: 'Full account holder name.'
					},
					{
						id: 'holder-address',
						key: 'address',
						type: 'object',
						description: 'Mailing address for the account holder.',
						properties: [
							{
								id: 'holder-address-line-1',
								key: 'line_1',
								type: 'string',
								description: 'Street address line.'
							},
							{
								id: 'holder-address-city',
								key: 'city',
								type: 'string',
								description: 'City from the mailing address.'
							}
						]
					}
				]
			},
			{
				id: 'transactions',
				key: 'transactions',
				type: 'array',
				description: 'Posted account activity during the statement period.',
				items: {
					type: 'object',
					properties: [
						{
							id: 'transaction-date',
							key: 'date',
							type: 'string',
							description: 'Posting date for the transaction.'
						},
						{
							id: 'transaction-description',
							key: 'description',
							type: 'string',
							description: 'Statement transaction description.'
						},
						{
							id: 'transaction-amount',
							key: 'amount',
							type: 'number',
							description: 'Signed transaction amount.'
						}
					]
				}
			}
		]
	};

	let nextId = 0;

	export function createSchemaBuilderId(prefix = 'field'): string {
		nextId += 1;
		if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
			return `${prefix}-${crypto.randomUUID()}`;
		}
		return `${prefix}-${Date.now().toString(36)}-${nextId}`;
	}

	export function createSchemaBuilderProperty(
		type: SchemaBuilderFieldType = 'string'
	): SchemaBuilderProperty {
		const base: SchemaBuilderProperty = {
			id: createSchemaBuilderId(),
			key: '',
			type,
			description: ''
		};
		return normalizePropertyForType(base, type);
	}

	export function createSchemaBuilderEnumValue(): SchemaBuilderEnumValue {
		return { id: createSchemaBuilderId('enum'), value: '', description: '' };
	}

	export function normalizePropertyForType(
		property: SchemaBuilderProperty,
		type: SchemaBuilderFieldType
	): SchemaBuilderProperty {
		const base = { ...property, type };
		if (type === 'enum') {
			return {
				...base,
				enumValues: base.enumValues?.length ? base.enumValues : [createSchemaBuilderEnumValue()],
				properties: undefined,
				items: undefined
			};
		}
		if (type === 'object') {
			return {
				...base,
				enumValues: undefined,
				properties: base.properties?.length
					? base.properties
					: [{ ...createSchemaBuilderProperty('string'), key: '' }],
				items: undefined
			};
		}
		if (type === 'array') {
			return {
				...base,
				enumValues: undefined,
				properties: undefined,
				// Like upstream: new arrays hold objects with one blank field.
				items: base.items ?? { type: 'object', properties: [createSchemaBuilderProperty('string')] }
			};
		}
		return { ...base, enumValues: undefined, properties: undefined, items: undefined };
	}

	function serializeProperty(property: SchemaBuilderProperty): SerializedSchemaProperty {
		const description = property.description.trim();
		const base = description ? { description } : {};

		if (property.type === 'enum') {
			const enumValues = property.enumValues ?? [];
			return {
				type: 'string',
				...base,
				enum: enumValues.map((option) => option.value),
				enumDescriptions: Object.fromEntries(
					enumValues
						.filter((option) => option.description.trim())
						.map((option) => [option.value, option.description])
				)
			};
		}

		if (property.type === 'object') {
			return { type: 'object', ...base, ...serializeObject(property.properties ?? []) };
		}

		if (property.type === 'array') {
			const items = property.items ?? { type: 'string' as const };
			if (items.type === 'object') {
				return {
					type: 'array',
					...base,
					items: { type: 'object', ...serializeObject(items.properties ?? []) }
				};
			}
			if (items.type === 'enum') {
				const enumValues = items.enumValues ?? [];
				return {
					type: 'array',
					...base,
					items: {
						type: 'string',
						enum: enumValues.map((option) => option.value),
						enumDescriptions: Object.fromEntries(
							enumValues
								.filter((option) => option.description.trim())
								.map((option) => [option.value, option.description])
						)
					}
				};
			}
			return { type: 'array', ...base, items: { type: items.type } };
		}

		return { type: property.type, ...base };
	}

	function serializeProperties(
		properties: SchemaBuilderProperty[]
	): Record<string, SerializedSchemaProperty> {
		return Object.fromEntries(
			properties
				.filter((property) => property.key.trim())
				.map((property) => [property.key.trim(), serializeProperty(property)])
		);
	}

	// Port addition: per-field required flags serialize at every object level.
	function serializeObject(properties: SchemaBuilderProperty[]): {
		properties: Record<string, SerializedSchemaProperty>;
		required?: string[];
	} {
		const required = properties
			.filter((property) => property.required && property.key.trim())
			.map((property) => property.key.trim());
		return {
			properties: serializeProperties(properties),
			...(required.length > 0 ? { required } : {})
		};
	}

	export function serializeSchema(schema: SchemaBuilderSchema): SerializedSchema {
		return { type: 'object', ...serializeObject(schema.properties) };
	}
</script>

<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import SchemaJsonView from './SchemaJsonView.svelte';
	import {
		ROOT_SCHEMA_CONTAINER_ID,
		describePropertyDropTarget,
		findPropertyLocation,
		getArrayObjectContainerId,
		getObjectContainerId,
		isNoopPropertyDrop,
		listPropertyDropTargets,
		movePropertyToTarget,
		resolvePointerDropTarget,
		type DropGeometry,
		type Rect,
		type PropertyDropTarget
	} from './schema-tree.js';

	interface Props {
		/** Uncontrolled starting schema. Defaults to SAMPLE_SCHEMA, like upstream. */
		defaultSchema?: SchemaBuilderSchema;
		/** Controlled schema: the builder renders only this; edits go to onSchemaChange. */
		schema?: SchemaBuilderSchema;
		onSchemaChange?: (schema: SchemaBuilderSchema) => void;
		/** Port addition: called with the serialized JSON schema on every change. */
		onSerializedSchemaChange?: (schema: SerializedSchema) => void;
		/** Parent-controlled dark mode flag. */
		isDark?: boolean;
		/** Accepted for contract parity; the builder renders no theme switch, so it is never called. */
		onIsDarkChange?: (isDark: boolean) => void;
		/** Upstream theme prop; when given it wins over isDark. */
		theme?: SchemaBuilderTheme;
		class?: string;
		/** Alias of `class`, matching the upstream React prop. */
		className?: string;
	}

	let {
		defaultSchema = SAMPLE_SCHEMA,
		schema,
		onSchemaChange,
		onSerializedSchemaChange,
		isDark = false,
		theme,
		class: classProp = '',
		className = ''
	}: Props = $props();

	const dark = $derived(theme ? theme === 'dark' : isDark);

	// Raw: edits replace the schema immutably, so it never holds $state proxies.
	let uncontrolled = $state.raw<SchemaBuilderSchema>(untrack(() => defaultSchema));
	const current = $derived<SchemaBuilderSchema>(schema ?? uncontrolled);

	let lastSerializedSource: SchemaBuilderSchema | undefined = undefined;
	$effect(() => {
		const source = current;
		if (source !== lastSerializedSource) {
			lastSerializedSource = source;
			onSerializedSchemaChange?.(serializeSchema(source));
		}
	});

	// Like a React controlled input: after an edit in controlled mode, each field
	// shows what the schema says, so an edit the parent rejected does not linger.
	const controlledFields = new Map<HTMLInputElement | HTMLSelectElement, () => string | boolean>();
	function syncField(read: () => string | boolean) {
		return (node: HTMLInputElement | HTMLSelectElement) => {
			controlledFields.set(node, read);
			return () => controlledFields.delete(node);
		};
	}

	function resyncFields(): void {
		for (const [node, read] of controlledFields) {
			const value = read();
			if (typeof value === 'boolean') {
				if (node instanceof HTMLInputElement && node.checked !== value) node.checked = value;
			} else if (node.value !== value) {
				node.value = value;
			}
		}
	}

	// Like upstream: controlled mode only reports the edit; the parent decides.
	function commit(next: SchemaBuilderSchema): void {
		const plain = $state.snapshot(next) as SchemaBuilderSchema;
		if (schema === undefined) uncontrolled = plain;
		onSchemaChange?.(plain);
		// Runs after the parent's update (if any) has rendered.
		if (schema !== undefined) void tick().then(resyncFields);
	}

	function updateProperties(
		updater: (properties: SchemaBuilderProperty[]) => SchemaBuilderProperty[]
	): void {
		commit({ properties: updater(current.properties) });
	}

	function updatePropertyById(
		properties: SchemaBuilderProperty[],
		id: string,
		update: (property: SchemaBuilderProperty) => SchemaBuilderProperty
	): SchemaBuilderProperty[] {
		return properties.map((property) => {
			if (property.id === id) return update(property);
			let next = property;
			if (property.properties) {
				const nested = updatePropertyById(property.properties, id, update);
				if (nested !== property.properties) next = { ...next, properties: nested };
			}
			if (property.items?.properties) {
				const nested = updatePropertyById(property.items.properties, id, update);
				if (nested !== property.items.properties) {
					next = { ...next, items: { ...property.items, properties: nested } };
				}
			}
			return next === property
				? property
				: { ...next, properties: next.properties, items: next.items };
		});
	}

	function patchProperty(id: string, patch: Partial<SchemaBuilderProperty>): void {
		updateProperties((properties) =>
			updatePropertyById(properties, id, (property) => ({ ...property, ...patch }))
		);
	}

	function setPropertyType(id: string, type: SchemaBuilderFieldType): void {
		updateProperties((properties) =>
			updatePropertyById(properties, id, (property) => normalizePropertyForType(property, type))
		);
	}

	function addField(): void {
		updateProperties((properties) => [...properties, createSchemaBuilderProperty('string')]);
	}

	function addNestedField(parentId: string): void {
		updateProperties((properties) =>
			updatePropertyById(properties, parentId, (property) => ({
				...property,
				properties: [...(property.properties ?? []), createSchemaBuilderProperty('string')]
			}))
		);
	}

	function addArrayItemField(arrayId: string): void {
		updateProperties((properties) =>
			updatePropertyById(properties, arrayId, (property) => ({
				...property,
				items: {
					type: 'object',
					...property.items,
					properties: [...(property.items?.properties ?? []), createSchemaBuilderProperty('string')]
				}
			}))
		);
	}

	function removeProperty(id: string): void {
		const removeFrom = (properties: SchemaBuilderProperty[]): SchemaBuilderProperty[] =>
			properties
				.filter((property) => property.id !== id)
				.map((property) => ({
					...property,
					properties: property.properties ? removeFrom(property.properties) : property.properties,
					items:
						property.items?.properties !== undefined && property.items
							? { ...property.items, properties: removeFrom(property.items.properties) }
							: property.items
				}));
		updateProperties(removeFrom);
	}

	// ---- Drag and drop: pointer (6px activation, like upstream's PointerSensor)
	// and keyboard (Space/Enter, arrows, Space/Enter, Escape, like its KeyboardSensor).
	// The tree math lives in schema-tree.ts.
	const DRAG_ACTIVATION_DISTANCE = 6;
	const instructionsId = `schema-builder-dnd-${createSchemaBuilderId('instructions')}`;

	interface DragState {
		activeId: string;
		mode: 'pointer' | 'keyboard';
		target: PropertyDropTarget | null;
		x: number;
		y: number;
		/** Keyboard only: every slot in document order and the current one. */
		targets: PropertyDropTarget[];
		cursor: number;
	}

	let rootElement = $state<HTMLElement>();
	let drag = $state<DragState | null>(null);
	let announcement = $state('');
	let pendingPointer: { id: string; pointerId: number; x: number; y: number } | null = null;
	let stopWindowListeners: (() => void) | null = null;

	const dragProperty = $derived(
		drag ? (findPropertyLocation(current.properties, drag.activeId)?.property ?? null) : null
	);

	$effect(() => () => stopWindowListeners?.());

	function fieldLabel(id: string): string {
		return findPropertyLocation(current.properties, id)?.property.key || 'property';
	}

	function describeTarget(activeId: string, target: PropertyDropTarget): string {
		const { position, count, parentKey } = describePropertyDropTarget(
			current.properties,
			activeId,
			target
		);
		return `position ${position} of ${count} ${parentKey ? `in ${parentKey}` : 'at the top level'}`;
	}

	function sameTarget(a: PropertyDropTarget | null, b: PropertyDropTarget | null): boolean {
		return a?.containerId === b?.containerId && a?.index === b?.index;
	}

	function isDropTarget(containerId: string, index: number): boolean {
		return drag?.target?.containerId === containerId && drag.target.index === index;
	}

	function announceOver(activeId: string, target: PropertyDropTarget | null): void {
		const label = fieldLabel(activeId);
		announcement = target
			? `Draggable item ${label} was moved over droppable area ${describeTarget(activeId, target)}.`
			: `Draggable item ${label} is no longer over a droppable area.`;
	}

	function startDrag(
		activeId: string,
		mode: DragState['mode'],
		x = 0,
		y = 0
	): void {
		const targets = mode === 'keyboard' ? listPropertyDropTargets(current.properties, activeId) : [];
		const location = findPropertyLocation(current.properties, activeId);
		const cursor = targets.findIndex(
			(target) => target.containerId === location?.containerId && target.index === location?.index
		);
		drag = { activeId, mode, target: null, x, y, targets, cursor };
		announcement = `Picked up draggable item ${fieldLabel(activeId)}.`;
	}

	function endDrag(drop: boolean): void {
		if (!drag) return;
		const { activeId, target, mode } = drag;
		const label = fieldLabel(activeId);
		drag = null;
		pendingPointer = null;
		stopWindowListeners?.();
		stopWindowListeners = null;
		if (!drop) {
			announcement = `Dragging was cancelled. Draggable item ${label} was dropped.`;
			return;
		}
		if (target) {
			announcement = `Draggable item ${label} was dropped over droppable area ${describeTarget(activeId, target)}.`;
			const next = movePropertyToTarget(current.properties, activeId, target);
			if (next !== current.properties) commit({ properties: next });
		} else {
			announcement = `Draggable item ${label} was dropped.`;
		}
		// A field moved to another list gets a new handle element: keep focus on it.
		if (mode === 'keyboard') {
			void tick().then(() =>
				rootElement
					?.querySelector<HTMLElement>(`[data-schema-builder-drag-handle="${CSS.escape(activeId)}"]`)
					?.focus()
			);
		}
	}

	function measure(x: number, y: number): DropGeometry {
		const geometry: DropGeometry = {
			pointer: { x, y },
			blocks: new Map(),
			rows: new Map(),
			containers: new Map()
		};
		if (!rootElement) return geometry;
		const collect = (attribute: string, into: Map<string, Rect>) => {
			for (const element of rootElement!.querySelectorAll<HTMLElement>(`[${attribute}]`)) {
				into.set(element.getAttribute(attribute)!, element.getBoundingClientRect());
			}
		};
		collect('data-schema-builder-property-id', geometry.blocks);
		collect('data-schema-builder-property-row-id', geometry.rows);
		collect('data-schema-builder-container-id', geometry.containers);
		return geometry;
	}

	function listenToWindow(): void {
		stopWindowListeners?.();
		const controller = new AbortController();
		const options = { signal: controller.signal };
		window.addEventListener('pointermove', handleWindowPointerMove, options);
		window.addEventListener('pointerup', handleWindowPointerUp, options);
		window.addEventListener('pointercancel', () => endDrag(false), options);
		window.addEventListener('keydown', handleWindowKeyDown, options);
		stopWindowListeners = () => controller.abort();
	}

	function handleHandlePointerDown(event: PointerEvent, id: string): void {
		if (event.button !== 0 || drag) return;
		pendingPointer = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
		listenToWindow();
	}

	function handleWindowPointerMove(event: PointerEvent): void {
		if (pendingPointer && !drag) {
			if (event.pointerId !== pendingPointer.pointerId) return;
			const distance = Math.hypot(event.clientX - pendingPointer.x, event.clientY - pendingPointer.y);
			if (distance < DRAG_ACTIVATION_DISTANCE) return;
			startDrag(pendingPointer.id, 'pointer', event.clientX, event.clientY);
		}
		if (!drag || drag.mode !== 'pointer') return;
		event.preventDefault();
		const target = resolvePointerDropTarget(
			current.properties,
			drag.activeId,
			measure(event.clientX, event.clientY)
		);
		if (!sameTarget(target, drag.target)) announceOver(drag.activeId, target);
		drag = { ...drag, target, x: event.clientX, y: event.clientY };
	}

	function handleWindowPointerUp(event: PointerEvent): void {
		if (pendingPointer && event.pointerId !== pendingPointer.pointerId) return;
		if (drag?.mode === 'pointer') {
			endDrag(true);
			return;
		}
		pendingPointer = null;
		stopWindowListeners?.();
		stopWindowListeners = null;
	}

	function handleWindowKeyDown(event: KeyboardEvent): void {
		if (event.key === 'Escape' && drag?.mode === 'pointer') {
			event.preventDefault();
			endDrag(false);
		}
	}

	function handleHandleKeyDown(event: KeyboardEvent, id: string): void {
		if (drag?.mode === 'pointer') return;
		const { key } = event;
		if (!drag) {
			if (key === ' ' || key === 'Enter') {
				event.preventDefault();
				startDrag(id, 'keyboard');
			}
			return;
		}
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			event.preventDefault();
			const step = key === 'ArrowDown' ? 1 : -1;
			const cursor = Math.min(Math.max(drag.cursor + step, 0), drag.targets.length - 1);
			const slot = drag.targets[cursor];
			if (!slot) return;
			const noop = isNoopPropertyDrop(current.properties, drag.activeId, slot);
			drag = { ...drag, cursor, target: noop ? null : slot };
			announcement = `Draggable item ${fieldLabel(drag.activeId)} was moved over droppable area ${describeTarget(drag.activeId, slot)}.`;
			void tick().then(() => {
				const indicator = rootElement?.querySelector<HTMLElement>('.schema-builder-drop-indicator');
				if (typeof indicator?.scrollIntoView === 'function') {
					indicator.scrollIntoView({ block: 'nearest' });
				}
			});
		} else if (key === ' ' || key === 'Enter') {
			event.preventDefault();
			endDrag(true);
		} else if (key === 'Escape') {
			event.preventDefault();
			endDrag(false);
		}
	}

	function handleHandleBlur(): void {
		if (drag?.mode === 'keyboard') endDrag(false);
	}

	// ---- Enum value reordering, like upstream's EnumEditor sortable: the same
	// sensors (6px pointer activation, keyboard), closestCenter, and arrayMove.
	interface EnumDragState {
		activeId: string;
		mode: 'pointer' | 'keyboard';
		overIndex: number;
		values: SchemaBuilderEnumValue[];
		onChange: (values: SchemaBuilderEnumValue[]) => void;
	}

	let enumDrag = $state.raw<EnumDragState | null>(null);

	const enumLabel = (value: SchemaBuilderEnumValue | undefined) => value?.value || 'empty value';

	function startEnumDrag(
		activeId: string,
		mode: EnumDragState['mode'],
		values: SchemaBuilderEnumValue[],
		onChange: EnumDragState['onChange']
	): void {
		const overIndex = values.findIndex((value) => value.id === activeId);
		enumDrag = { activeId, mode, overIndex, values, onChange };
		announcement = `Picked up draggable item ${enumLabel(values[overIndex])}.`;
	}

	function moveEnumOver(overIndex: number): void {
		if (!enumDrag || overIndex === enumDrag.overIndex) return;
		const { values, activeId } = enumDrag;
		enumDrag = { ...enumDrag, overIndex };
		const active = values.find((value) => value.id === activeId);
		announcement = `Draggable item ${enumLabel(active)} was moved over droppable area ${enumLabel(values[overIndex])}.`;
	}

	function endEnumDrag(drop: boolean): void {
		stopWindowListeners?.();
		stopWindowListeners = null;
		if (!enumDrag) return;
		const { activeId, mode, overIndex, values, onChange } = enumDrag;
		enumDrag = null;
		const from = values.findIndex((value) => value.id === activeId);
		const label = enumLabel(values[from]);
		if (!drop) {
			announcement = `Dragging was cancelled. Draggable item ${label} was dropped.`;
			return;
		}
		announcement = `Draggable item ${label} was dropped over droppable area ${enumLabel(values[overIndex])}.`;
		if (from !== overIndex) {
			const next = [...values];
			next.splice(overIndex, 0, ...next.splice(from, 1));
			onChange(next);
		}
		if (mode === 'keyboard') {
			void tick().then(() =>
				rootElement
					?.querySelector<HTMLElement>(`[data-schema-builder-enum-handle="${CSS.escape(activeId)}"]`)
					?.focus()
			);
		}
	}

	function handleEnumHandlePointerDown(
		event: PointerEvent,
		activeId: string,
		values: SchemaBuilderEnumValue[],
		onChange: EnumDragState['onChange']
	): void {
		if (event.button !== 0 || drag || enumDrag) return;
		const list = (event.currentTarget as HTMLElement).closest('.schema-builder-enum');
		const start = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
		stopWindowListeners?.();
		const controller = new AbortController();
		const options = { signal: controller.signal };
		stopWindowListeners = () => controller.abort();
		window.addEventListener(
			'pointermove',
			(move) => {
				if (move.pointerId !== start.pointerId) return;
				if (!enumDrag) {
					const distance = Math.hypot(move.clientX - start.x, move.clientY - start.y);
					if (distance < DRAG_ACTIVATION_DISTANCE) return;
					startEnumDrag(activeId, 'pointer', values, onChange);
				}
				move.preventDefault();
				// closestCenter: the row whose vertical center is nearest the pointer.
				let closest = enumDrag!.overIndex;
				let closestDistance = Number.POSITIVE_INFINITY;
				list?.querySelectorAll<HTMLElement>('.schema-builder-enum-row').forEach((row, index) => {
					const rect = row.getBoundingClientRect();
					const distance = Math.abs(rect.top + rect.height / 2 - move.clientY);
					if (distance < closestDistance) {
						closest = index;
						closestDistance = distance;
					}
				});
				moveEnumOver(closest);
			},
			options
		);
		window.addEventListener(
			'pointerup',
			(up) => up.pointerId === start.pointerId && endEnumDrag(true),
			options
		);
		window.addEventListener('pointercancel', () => endEnumDrag(false), options);
		window.addEventListener(
			'keydown',
			(key) => {
				if (key.key === 'Escape' && enumDrag) {
					key.preventDefault();
					endEnumDrag(false);
				}
			},
			options
		);
	}

	function handleEnumHandleKeyDown(
		event: KeyboardEvent,
		activeId: string,
		values: SchemaBuilderEnumValue[],
		onChange: EnumDragState['onChange']
	): void {
		if (enumDrag?.mode === 'pointer' || drag) return;
		const { key } = event;
		if (!enumDrag) {
			if (key === ' ' || key === 'Enter') {
				event.preventDefault();
				startEnumDrag(activeId, 'keyboard', values, onChange);
			}
			return;
		}
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			event.preventDefault();
			const step = key === 'ArrowDown' ? 1 : -1;
			moveEnumOver(Math.min(Math.max(enumDrag.overIndex + step, 0), enumDrag.values.length - 1));
		} else if (key === ' ' || key === 'Enter') {
			event.preventDefault();
			endEnumDrag(true);
		} else if (key === 'Escape') {
			event.preventDefault();
			endEnumDrag(false);
		}
	}

	// Nested editors (object fields, array items, enum values) start open, like upstream.
	const collapsedEditors = new SvelteSet<string>();

	function setEnumValues(propertyId: string, enumValues: SchemaBuilderEnumValue[]): void {
		patchProperty(propertyId, { enumValues });
	}

	function setArrayItemEnumValues(propertyId: string, enumValues: SchemaBuilderEnumValue[]): void {
		updateProperties((properties) =>
			updatePropertyById(properties, propertyId, (property) => ({
				...property,
				items: { type: 'enum', ...property.items, enumValues }
			}))
		);
	}

	function setArrayItemType(propertyId: string, type: SchemaBuilderArrayItemType): void {
		updateProperties((properties) =>
			updatePropertyById(properties, propertyId, (property) => {
				const previous = property.items;
				if (type === 'object') {
					return {
						...property,
						items: {
							type,
							properties: previous?.properties?.length
								? previous.properties
								: [createSchemaBuilderProperty('string')]
						}
					};
				}
				if (type === 'enum') {
					return {
						...property,
						items: {
							type,
							enumValues: previous?.enumValues?.length
								? previous.enumValues
								: [createSchemaBuilderEnumValue()]
						}
					};
				}
				return { ...property, items: { type } };
			})
		);
	}
</script>

{#snippet enumEditor(
	values: SchemaBuilderEnumValue[],
	onChange: (values: SchemaBuilderEnumValue[]) => void
)}
	{@const sorting = enumDrag && values.some((value) => value.id === enumDrag?.activeId) ? enumDrag : null}
	{@const from = sorting ? values.findIndex((value) => value.id === sorting.activeId) : -1}
	<div class="schema-builder-enum" data-testid="schema-builder-enum-editor">
		{#each values as enumValue, index (enumValue.id)}
			<div
				class={['schema-builder-enum-row', sorting?.activeId === enumValue.id && 'is-dragging']}
				data-testid="schema-builder-enum-value"
			>
				{#if sorting && index === sorting.overIndex && index !== from}
					{@render dropIndicator(index < from ? 'before' : 'after')}
				{/if}
				<button
					type="button"
					class="schema-builder-drag-handle"
					aria-label={`Drag enum value ${enumLabel(enumValue)}`}
					aria-describedby={instructionsId}
					aria-roledescription="draggable"
					aria-pressed={sorting?.activeId === enumValue.id ? true : undefined}
					data-schema-builder-enum-handle={enumValue.id}
					onpointerdown={(event) => handleEnumHandlePointerDown(event, enumValue.id, values, onChange)}
					onkeydown={(event) => handleEnumHandleKeyDown(event, enumValue.id, values, onChange)}
					onblur={() => enumDrag?.mode === 'keyboard' && endEnumDrag(false)}
				>
					{@render grip()}
				</button>
				<input
					type="text"
					aria-label="Enum value"
					placeholder="Value"
					value={enumValue.value}
					{@attach syncField(() => enumValue.value)}
					oninput={(event) =>
						onChange(
							values.map((value) =>
								value.id === enumValue.id ? { ...value, value: event.currentTarget.value } : value
							)
						)}
				/>
				<input
					type="text"
					aria-label="Enum description"
					placeholder="Description (optional)"
					value={enumValue.description}
					{@attach syncField(() => enumValue.description)}
					oninput={(event) =>
						onChange(
							values.map((value) =>
								value.id === enumValue.id
									? { ...value, description: event.currentTarget.value }
									: value
							)
						)}
				/>
				<button
					type="button"
					onclick={() => onChange(values.filter((value) => value.id !== enumValue.id))}
				>
					Remove enum value
				</button>
			</div>
		{/each}
		<button type="button" onclick={() => onChange([...values, createSchemaBuilderEnumValue()])}>
			Add enum value
		</button>
	</div>
{/snippet}

{#snippet grip()}
	<svg viewBox="0 0 24 24" aria-hidden="true" class="schema-builder-grip">
		<circle cx="9" cy="5" r="1.5" /><circle cx="15" cy="5" r="1.5" />
		<circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
		<circle cx="9" cy="19" r="1.5" /><circle cx="15" cy="19" r="1.5" />
	</svg>
{/snippet}

{#snippet dropIndicator(placement: 'before' | 'after' | 'empty')}
	<div
		class="schema-builder-drop-indicator schema-builder-drop-indicator-{placement}"
		data-testid="schema-builder-drop-indicator"
		aria-hidden="true"
	></div>
{/snippet}

{#snippet fieldRows(
	properties: SchemaBuilderProperty[],
	nested: boolean,
	label: string,
	containerId: string
)}
	<div class="schema-builder-list" role="list" aria-label={label}>
	{#if properties.length === 0 && isDropTarget(containerId, 0)}
		{@render dropIndicator('empty')}
	{/if}
	{#each properties as property, index (property.id)}
		{@const rowTestId = nested ? 'schema-builder-nested-field' : 'schema-builder-field'}
		<div
			class={['schema-builder-field', drag?.activeId === property.id && 'is-dragging']}
			role="listitem"
			data-testid={rowTestId}
			data-field-id={property.id}
			data-schema-builder-property-id={property.id}
		>
			{#if isDropTarget(containerId, index)}
				{@render dropIndicator('before')}
			{/if}
			{#if index === properties.length - 1 && isDropTarget(containerId, properties.length)}
				{@render dropIndicator('after')}
			{/if}
			<div class="schema-builder-field-row" data-schema-builder-property-row-id={property.id}>
			<button
				type="button"
				class="schema-builder-drag-handle"
				aria-label={`Drag ${property.key || 'property'}`}
				aria-describedby={instructionsId}
				aria-roledescription="draggable"
				aria-pressed={drag?.activeId === property.id ? true : undefined}
				data-schema-builder-drag-handle={property.id}
				onpointerdown={(event) => handleHandlePointerDown(event, property.id)}
				onkeydown={(event) => handleHandleKeyDown(event, property.id)}
				onblur={handleHandleBlur}
			>
				{@render grip()}
			</button>
			<input
				type="text"
				aria-label="Field key"
				placeholder="Field name"
				value={property.key}
				{@attach syncField(() => property.key)}
				oninput={(event) => patchProperty(property.id, { key: event.currentTarget.value })}
			/>
			<select
				aria-label="Field type"
				value={property.type}
				{@attach syncField(() => property.type)}
				onchange={(event) =>
					setPropertyType(property.id, event.currentTarget.value as SchemaBuilderFieldType)}
			>
				{#each SCHEMA_BUILDER_FIELD_TYPES as type (type)}
					<option value={type}>{type}</option>
				{/each}
			</select>
			<label>
				<input
					type="checkbox"
					aria-label="Required"
					checked={property.required ?? false}
					{@attach syncField(() => property.required ?? false)}
					onchange={(event) => patchProperty(property.id, { required: event.currentTarget.checked })}
				/>
				Required
			</label>
			<input
				type="text"
				aria-label="Description"
				placeholder="Description (optional)"
				value={property.description}
				{@attach syncField(() => property.description)}
				oninput={(event) => patchProperty(property.id, { description: event.currentTarget.value })}
			/>
			<button type="button" onclick={() => removeProperty(property.id)}>Remove field</button>
			</div>
			{#if property.type === 'enum' || property.type === 'object' || property.type === 'array'}
				{@const open = !collapsedEditors.has(property.id)}
				<div class="schema-builder-nested-toggle-row">
					<button
						type="button"
						class="schema-builder-nested-toggle"
						aria-expanded={open}
						onclick={() =>
							open ? collapsedEditors.add(property.id) : collapsedEditors.delete(property.id)}
					>
						<svg viewBox="0 0 24 24" aria-hidden="true" class={['schema-builder-chevron', !open && 'closed']}>
							<path d="m6 9 6 6 6-6" />
						</svg>
						{property.type === 'enum' ? 'Configure enums' : 'Configure schema'} for {property.key ||
							'property'}
					</button>
					{#if property.type === 'array'}
						<label>
							Array item type
							<select
								aria-label="Array item type"
								value={property.items?.type ?? 'string'}
								{@attach syncField(() => property.items?.type ?? 'string')}
								onchange={(event) =>
									setArrayItemType(
										property.id,
										event.currentTarget.value as SchemaBuilderArrayItemType
									)}
							>
								{#each SCHEMA_BUILDER_ARRAY_ITEM_TYPES as itemType (itemType)}
									<option value={itemType}>{itemType}</option>
								{/each}
							</select>
						</label>
					{/if}
				</div>
			{/if}
			{#if collapsedEditors.has(property.id)}
				<!-- Collapsed: the panel unmounts, like upstream's CollapsiblePanel. -->
			{:else if property.type === 'enum'}
				{@render enumEditor(property.enumValues ?? [], (values) => setEnumValues(property.id, values))}
			{:else if property.type === 'object'}
				<div
					class="schema-builder-nested"
					data-testid="schema-builder-nested"
					data-schema-builder-container-id={getObjectContainerId(property.id)}
				>
					{@render fieldRows(
						property.properties ?? [],
						true,
						`${property.key || 'Object'} fields`,
						getObjectContainerId(property.id)
					)}
					<button type="button" onclick={() => addNestedField(property.id)}>
						Add nested field
					</button>
				</div>
			{:else if property.type === 'array'}
				<div
					class="schema-builder-array"
					data-testid="schema-builder-array-editor"
					data-schema-builder-container-id={property.items?.type === 'object'
						? getArrayObjectContainerId(property.id)
						: undefined}
				>
					{#if property.items?.type === 'object'}
						{@render fieldRows(
							property.items.properties ?? [],
							true,
							`${property.key || 'Array'} item fields`,
							getArrayObjectContainerId(property.id)
						)}
						<button type="button" onclick={() => addArrayItemField(property.id)}>
							Add nested field
						</button>
					{:else if property.items?.type === 'enum'}
						{@render enumEditor(property.items.enumValues ?? [], (values) =>
							setArrayItemEnumValues(property.id, values)
						)}
					{/if}
				</div>
			{/if}
		</div>
	{/each}
	</div>
{/snippet}

<section
	bind:this={rootElement}
	data-testid="schema-builder"
	data-theme={dark ? 'dark' : 'light'}
	data-dragging={drag ? drag.mode : undefined}
	class={['schema-builder', dark && 'dark', classProp, className].filter(Boolean).join(' ')}
>
	<header class="schema-builder-header">
		<h2>Schema Builder</h2>
	</header>

	<div class="schema-builder-body">
		<div
			class="schema-builder-fields"
			data-testid="schema-builder-fields"
			data-schema-builder-container-id={ROOT_SCHEMA_CONTAINER_ID}
		>
			{#if current.properties.length === 0}
				<p data-testid="schema-builder-empty">No fields yet. Add the first field to begin.</p>
			{/if}
			{@render fieldRows(current.properties, false, 'Fields', ROOT_SCHEMA_CONTAINER_ID)}
			<button type="button" onclick={addField}>Add field</button>
		</div>

		<SchemaJsonView schema={current} theme={dark ? 'dark' : 'light'} />
	</div>

	<!-- dnd-kit's default screen-reader instructions and live region, as upstream gets them. -->
	<div id={instructionsId} class="schema-builder-sr-only">
		To pick up a draggable item, press the space bar. While dragging, use the arrow keys to move
		the item. Press space again to drop the item in its new position, or press escape to cancel.
	</div>
	<div
		class="schema-builder-sr-only"
		role="status"
		aria-live="assertive"
		aria-atomic="true"
		data-testid="schema-builder-announcer"
	>
		{announcement}
	</div>

	{#if drag?.mode === 'pointer' && dragProperty}
		<div
			class="schema-builder-drag-overlay"
			data-testid="schema-builder-drag-overlay"
			aria-hidden="true"
			style:left="{drag.x}px"
			style:top="{drag.y}px"
		>
			<span class="schema-builder-drag-overlay-key">{dragProperty.key || 'property_key'}</span>
			<span class="schema-builder-drag-overlay-type">
				{dragProperty.type === 'array'
					? `array<${dragProperty.items?.type ?? 'string'}>`
					: dragProperty.type}
			</span>
		</div>
	{/if}
</section>

<style>
	.schema-builder {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		border: 1px solid var(--color-border, #e5e7eb);
		border-radius: 0.75rem;
		padding: 1rem;
		background: var(--color-surface, #fff);
		color: var(--color-foreground, #111);
	}
	.schema-builder.dark {
		--color-border: #3f3f46;
		--color-surface: #18181b;
		--color-foreground: #fafafa;
	}
	.schema-builder-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.schema-builder-header h2 {
		margin: 0;
		font-size: 1rem;
	}
	.schema-builder-body {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1rem;
	}
	.schema-builder-fields,
	.schema-builder-list {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.schema-builder-field {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		border: 1px solid var(--color-border, #e5e7eb);
		border-radius: 0.5rem;
		padding: 0.5rem;
	}
	.schema-builder-field.is-dragging {
		opacity: 0.7;
	}
	.schema-builder-field-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}
	.schema-builder[data-dragging] {
		user-select: none;
	}
	.schema-builder[data-dragging='pointer'] {
		cursor: grabbing;
	}
	.schema-builder-drag-handle {
		display: grid;
		place-items: center;
		width: 1.25rem;
		height: 1.25rem;
		padding: 0;
		border: 1px solid var(--color-border, #e5e7eb);
		border-radius: 0.375rem;
		background: var(--color-surface, #fff);
		color: var(--color-muted-foreground, #71717a);
		cursor: grab;
		touch-action: none;
		user-select: none;
	}
	.schema-builder-drag-handle:hover,
	.schema-builder-drag-handle[aria-pressed='true'] {
		color: var(--color-foreground, #111);
	}
	.schema-builder-drag-handle:focus-visible {
		outline: 2px solid var(--color-ring, #a1a1aa);
		outline-offset: 1px;
	}
	.schema-builder-drag-handle:active {
		cursor: grabbing;
	}
	.schema-builder-grip {
		width: 0.875rem;
		height: 0.875rem;
		fill: currentColor;
	}
	/* Upstream's drop preview: a 1px primary line with a dot, taking no layout space. */
	.schema-builder-drop-indicator {
		position: absolute;
		left: 0.5rem;
		right: 0.5rem;
		z-index: 20;
		height: 1px;
		background: var(--color-primary, #27272a);
		pointer-events: none;
	}
	.schema-builder-drop-indicator::before {
		content: '';
		position: absolute;
		left: 0;
		top: 50%;
		width: 0.375rem;
		height: 0.375rem;
		border-radius: 9999px;
		background: inherit;
		transform: translate(-50%, -50%);
	}
	.schema-builder-drop-indicator-before {
		top: calc(-0.25rem - 1px);
	}
	.schema-builder-drop-indicator-after {
		bottom: calc(-0.25rem - 1px);
	}
	.schema-builder-drop-indicator-empty {
		position: relative;
		left: auto;
		right: auto;
		margin: 0.25rem 0.5rem;
	}
	.schema-builder.dark .schema-builder-drop-indicator {
		background: var(--color-primary, #f4f4f5);
	}
	.schema-builder-drag-overlay {
		position: fixed;
		z-index: 50;
		display: flex;
		gap: 0.5rem;
		align-items: center;
		max-width: min(680px, calc(100vw - 2rem));
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--color-border, #e5e7eb);
		border-radius: 0.5rem;
		background: var(--color-surface, #fff);
		color: var(--color-foreground, #111);
		box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);
		font-size: 0.875rem;
		pointer-events: none;
		transform: translate(0.75rem, -50%);
	}
	.schema-builder-drag-overlay-key {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
	.schema-builder-drag-overlay-type {
		padding: 0.125rem 0.5rem;
		border-radius: 9999px;
		background: var(--color-muted, #f4f4f5);
		color: var(--color-muted-foreground, #52525b);
		font-size: 0.75rem;
	}
	.schema-builder-sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
	.schema-builder-nested,
	.schema-builder-array,
	.schema-builder-enum {
		flex-basis: 100%;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding-left: 1rem;
		border-left: 2px solid var(--color-border, #e5e7eb);
	}
	.schema-builder-enum-row {
		position: relative;
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	.schema-builder-enum-row.is-dragging {
		opacity: 0.7;
	}
	.schema-builder-nested-toggle-row {
		flex-basis: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.schema-builder-nested-toggle {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 0.5rem;
		border: none;
		background: none;
		padding: 0.25rem 0;
		color: inherit;
		font: inherit;
		font-size: 0.75rem;
		font-weight: 500;
		opacity: 0.75;
		cursor: pointer;
	}
	.schema-builder-nested-toggle:hover,
	.schema-builder-nested-toggle:focus-visible {
		opacity: 1;
	}
	.schema-builder-chevron {
		width: 0.875rem;
		height: 0.875rem;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition: transform 200ms;
	}
	.schema-builder-chevron.closed {
		transform: rotate(-90deg);
	}
</style>
