<!-- MIT License — Svelte 5 port of Extend UI schema-builder. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import SchemaBuilder from '#lib/components/schema-builder/SchemaBuilder.svelte';
	import type {
		SchemaBuilderSchema,
		SerializedSchema
	} from '#lib/components/schema-builder/SchemaBuilder.svelte';

	let isDark = $derived(docsTheme.isDark);
	let schema = $state<SchemaBuilderSchema>({
		properties: [
			{ id: 'demo-vendor', key: 'vendor', type: 'string', description: 'Invoice vendor' },
			{ id: 'demo-total', key: 'total', type: 'number', description: '', required: true },
			{
				id: 'demo-remit-to',
				key: 'remit_to',
				type: 'object',
				description: 'Where the payment goes',
				properties: [
					{ id: 'demo-remit-name', key: 'name', type: 'string', description: '' },
					{ id: 'demo-remit-city', key: 'city', type: 'string', description: '' }
				]
			}
		]
	});
	let serialized = $state<SerializedSchema | null>(null);
</script>

<h1>Schema Builder</h1>
<p>
	Svelte 5 port of the Extend UI schema-builder: a visual JSON-schema field builder with
	drag-and-drop between nesting levels, nested objects, arrays, enums, required flags, and a live
	serialized output.
</p>

<h2>Drag fields between levels</h2>
<p>
	Every field has a drag handle. Drag a nested field (<code>name</code> or <code>city</code> under
	<code>remit_to</code>) out to the top level, or drag a top-level field over the right part of
	<code>remit_to</code>'s header row to drop it in as the first nested field. A line marks where the
	field will land; a field never drops into its own nested fields.
</p>
<p>
	Keyboard: focus a handle, press <kbd>Space</kbd> or <kbd>Enter</kbd> to pick the field up,
	<kbd>ArrowUp</kbd> and <kbd>ArrowDown</kbd> to step through every position at every level, then
	<kbd>Space</kbd> or <kbd>Enter</kbd> to drop it, or <kbd>Escape</kbd> to cancel. Each step is
	announced to screen readers.
</p>
<p>
	Enum values have handles too: set a field's type to <code>enum</code>, add a few values, and drag
	(or pick up with <kbd>Space</kbd>) a value to reorder it. Click
	<b>Configure schema for remit_to</b> (or any <b>Configure …</b> row) to collapse or expand a nested
	editor.
</p>

<p>
	<label>
		<input type="checkbox" bind:checked={isDark} />
		Dark mode
	</label>
</p>

<SchemaBuilder
	{schema}
	{isDark}
	onSchemaChange={(next) => (schema = next)}
	onSerializedSchemaChange={(next) => (serialized = next)}
/>

{#if serialized}
	<h2>Emitted schema</h2>
	<pre data-testid="schema-builder-docs-output">{JSON.stringify(serialized, null, 2)}</pre>
{/if}

<section aria-labelledby="differences-from-upstream">
	<h2 id="differences-from-upstream">Differences from upstream</h2>
	<ul>
		<li>
			Exported as both <code>SchemaBuilder</code> and the upstream name
			<code>SchemaBuilderPanel</code>; <code>className</code> and <code>class</code> are both
			accepted.
		</li>
		<li>
			Theme: <code>isDark</code> follows the repo-wide parent-controlled contract. The upstream
			<code>theme</code> prop (<code>"light" | "dark"</code>) is still accepted and wins when
			given; without either, the builder is light (it does not read an app theme).
		</li>
		<li>
			The form and the serialized JSON show side by side instead of in Form and JSON tabs, and
			the JSON is plain text instead of a highlighted code block.
		</li>
		<li>
			Drag-and-drop uses pointer events instead of dnd-kit, with upstream's rules: a 6px
			activation distance, moves between any nesting levels, no drops into a field's own
			descendants, and hovering right of 18% of an object's header row drops into it. A drop line
			marks every target, including same-level reorders (upstream slides the rows apart instead),
			and the floating preview shows only the key and type. There is no auto-scroll while
			dragging.
		</li>
		<li>
			The keyboard path matches dnd-kit's (<kbd>Space</kbd>/<kbd>Enter</kbd>, arrows,
			<kbd>Escape</kbd>), but <kbd>ArrowUp</kbd>/<kbd>ArrowDown</kbd> step through every drop
			position in document order, and announcements use dnd-kit's default wording with field keys
			and positions instead of internal ids.
		</li>
		<li>
			Enum values reorder with the same pointer and keyboard rules within their list; a drop line
			marks the target row instead of the rows sliding apart.
		</li>
		<li>
			The add buttons read <code>Add field</code> and <code>Add nested field</code> instead of
			upstream's <code>Add property</code>.
		</li>
		<li>
			Port additions: a per-field <code>required</code> flag (upstream has none), serialized as a
			<code>required</code> list on its parent object at every level, including array item
			objects; <code>onSerializedSchemaChange</code>; and the <code>Remove field</code> and
			<code>Remove enum value</code> buttons (upstream has no way to remove a field or an enum
			value).
		</li>
		<li>
			<code>SchemaJsonView</code> is exported like upstream, but renders plain preformatted JSON
			instead of the syntax-highlighted, virtualized code file.
		</li>
		<li>
			Port-only exports, the component under its port name, its props type, and the field factory helpers and type lists: <code>SchemaBuilder</code>, <code>SchemaBuilderProps</code>, <code>createSchemaBuilderEnumValue</code>, <code>createSchemaBuilderId</code>, <code>createSchemaBuilderProperty</code>, <code>normalizePropertyForType</code>, <code>SCHEMA_BUILDER_ARRAY_ITEM_TYPES</code>, and <code>SCHEMA_BUILDER_FIELD_TYPES</code>.
		</li>
	</ul>
</section>

<p><a href="/">Back to overview</a></p>
