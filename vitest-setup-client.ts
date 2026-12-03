import '@testing-library/jest-dom/vitest';

// Node 25+ defines its own global localStorage/sessionStorage, which is undefined
// without --localstorage-file and hides jsdom's. Put jsdom's storage back.
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window;
for (const key of ['localStorage', 'sessionStorage'] as const) {
	if (jsdomWindow && !globalThis[key]) {
		Object.defineProperty(globalThis, key, { value: jsdomWindow[key], configurable: true });
	}
}

// Components load the PDF engine with a dynamic import in onMount. A test file
// can finish before that import resolves, and Vitest then fails the run with
// "EnvironmentTeardownError" while loading the engine's worker URL. Loading the
// engine module up front makes those later imports resolve from the cache.
await import('./src/lib/engines/pdf/index.js');
