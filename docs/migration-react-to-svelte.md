# Migrating from Extend UI (React) to extend-ui-svelte

This note is for teams porting an app from the React library
[`extend-hq/ui`](https://github.com/extend-hq/ui) (MIT) to this Svelte 5 port.
The port keeps the public contract wherever Svelte idioms allow; the
differences below are the ones you will actually touch during migration.

## Install

Components ship as a copy-in registry in the shadcn-svelte style, plus an
npm package for the heavy viewers and editors. Add one component at a time:

```sh
npx shadcn-svelte add <registry-url>/file-upload
```

Replace `<registry-url>` with the published registry URL for this repo.
Each item declares its `registryDependencies` (shared `dark-mode`, `utils`,
`virtual-list`, `engines`, or another component) and its npm `dependencies`,
so the CLI pulls everything the component needs. Engine packages
(`pdfjs-dist`, `docx-preview`, `xlsx`, `pptx-browser`, `pdf-lib`,
`signature_pad`, `papaparse`, `marked`, `jszip`) load on the client only via
dynamic `import()`, so no SSR guards are needed in your app.

## Prop parity

Prop names match the React versions. If you pass `isDark`,
`onIsDarkChange`, `className`, or component options such as `zoom`,
`activePage`, or `selectedPath`, the same names work here. Deliberate
renames, if any, are recorded per component in the docs site.

## Dark mode: `isDark` plus `onIsDarkChange`

Dark mode stays controlled by the parent, exactly as in React:

- The parent owns the theme state and passes it down via `isDark`.
- Components reflect it with a `dark` class on their root element
  (Tailwind class-based dark mode) and never change it themselves.
- `onIsDarkChange` is accepted for contract parity but is only invoked by
  components that render their own theme switcher control.

```svelte
<script>
	let isDark = $state(false);
</script>

<PdfViewer {isDark} onIsDarkChange={(value) => (isDark = value)} />
```

## Controlled props stay controlled

Value-plus-callback pairs work as they do in React: pass the value down and
update it from the change callback. The component renders only what the
parent passes, so a parent can reject an edit by not updating its state.

| React | Svelte |
|---|---|
| `splits` + `onSplitsChange` | `{splits}` + `onSplitsChange` |
| `schema` + `onSchemaChange` | `{schema}` + `onSchemaChange` |
| `value` + `onValueChange` (ToggleGroup) | `{value}` + `onValueChange` |
| `value` + `onChange` (ColorPicker) | `{value}` + `onChange` |

```svelte
<script>
	let splits = $state(createInitialSplits(pageCount));
</script>

<DocumentSplits
	{splits}
	activePage={1}
	onSelectPage={(page) => (selectedPage = page)}
	onSplitsChange={(next) => (splits = next)}
/>
```

A few props are also `$bindable` as a port convenience, so `bind:` works for
them: `values` and `activeFieldKey` on `BoundingBoxCitations`, `selectedPath`
on `FileSystem`, and `positionX`, `positionY`, `signatureWidth`,
`signatureHeight`, and `scale` on `ESignature`. Each component's docs page
lists its bindable props.

Event-style notifications that are not state mirrors (file acceptance,
page changes, export, save) stay callback props with the React names:
`onFilesAccepted`, `onActivePageChange`, `onExport`, `onSave`, and so on.

## Snippets replace render props and `children`

React render props and `children` become Svelte snippets, rendered with
`{@render ...}`. Pass snippet content as component children or named
snippet props, following each component's docs page:

```svelte
<Group>
	<GroupText>Pages</GroupText>
	<GroupSeparator />
</Group>
```

Components that overlay custom UI (PDF page overlays, viewer sidebars,
toggle groups) document which snippet they accept and what data it
receives; the shape mirrors the React render-prop arguments.

## Sidebar: `DocumentViewerSidebar` is now `DocumentViewerThumbnailSidebar`

Early registry versions shipped a section/nav `DocumentViewerSidebar` with the
`DocumentViewerSidebarItem` and `DocumentViewerSidebarSection` types. That
component does not exist upstream, so it was replaced by
`DocumentViewerThumbnailSidebar` (props: `open`, `inline`, `className`,
`closedInlineClassName`, `widthClassName`, `children`), plus
`DocumentViewerSidebarSkeleton` and the `useInlineThumbnailSidebar` helpers.
This is a deliberate breaking change: update imports from
`document-viewer-sidebar` when you re-run the registry install.

## FileSystem: `getFileUrl` is asked again on a fresh open

Upstream calls `getFileUrl` once per file and keeps the result for the life
of the component. Presigned URLs expire, so a long session could reopen a
file with a dead URL. The port changes this on purpose; the prop names and
signatures are the same:

- A preview that is still mounted (the four most recently shown stay
  mounted) keeps its URL. Returning to it does not call `getFileUrl` and
  does not reload.
- A fresh open calls `getFileUrl` again and replaces the cached URL. An open
  is fresh when the file has no mounted preview, or when `onFileOpen`
  handles it. So `onFileOpen` gets a newly resolved URL every time.
- A preview dropped from the pool drops its URL, so a later gallery stage
  asks again.

If `getFileUrl` is costly, memoize it in your app, keyed by path and expiry.
One gap remains. A viewer that fails to load does not clear its URL, because
the viewers have no load-error callback. While that preview stays mounted,
reopening the file shows the same error. Once the preview leaves the pool,
the next open presigns again.

## Layout blocks: the sample PDF is not shipped

`LayoutBlocksBlock` defaults `file` to `PDF_URL` (`/samples/attention.pdf`),
the same as upstream. Only this repo's docs site serves that file, from
`static/samples/attention.pdf`. The npm package and the registry item do not
include it. In your app, pass `file` (or `src`), or host the sample PDF at
that path yourself.

## Checklist

1. Install each component with the registry command above.
2. Move theme state to the parent and pass `isDark` down.
3. Keep value-plus-callback pairs controlled; use `bind:` only for the props a
   component lists as bindable.
4. Replace render props with snippets.
5. Keep engine usage client-side: the wrappers already dynamic-import
   their libraries, but do not import engine modules in server-only code.

## Attribution

MIT License. This library is a Svelte 5 port of `extend-hq/ui` (MIT);
credit is kept in the package metadata and each ported component's header.
