// MIT License — file-system docs page test. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import FileSystemPage from './+page.svelte';

describe('file-system docs page', () => {
	it('demonstrates the built-in viewer browser and the onFileOpen browser', () => {
		render(FileSystemPage);

		expect(screen.getByRole('heading', { level: 1, name: 'File System' })).toBeInTheDocument();
		const [main, custom] = screen.getAllByTestId('file-system');
		expect(within(main).getByText('Sample files')).toBeInTheDocument();
		expect(within(main).getByRole('listbox', { name: 'Files' })).toBeInTheDocument();
		expect(within(custom).getByText('Invoices')).toBeInTheDocument();
		expect(screen.getAllByTestId('custom-preview').length).toBeGreaterThan(0);
	});

	it('lists the differences from upstream', () => {
		render(FileSystemPage);

		const differences = screen.getByRole('region', { name: 'Differences from upstream' });
		for (const text of ['renderFilePreview', 'CsvTsvViewer', 'onIsDarkChange', 'onRename']) {
			expect(differences).toHaveTextContent(text);
		}
	});
});
