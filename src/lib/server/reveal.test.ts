import { describe, expect, it } from 'vitest';
import { buildWindowsExplorerInvocation, buildWindowsOpenAsFallbackInvocation } from './reveal';

describe('buildWindowsExplorerInvocation', () => {
	it('keeps /select, outside quotes for file paths containing spaces', () => {
		const res = buildWindowsExplorerInvocation(
			'F:/1080p/Avatar (2009) [1080p] {5.1}/Avatar.BluRay.mp4',
			'select-file'
		);
		expect(res.windowsVerbatimArguments).toBe(true);
		expect(res.args).toEqual([
			'/select,"F:\\1080p\\Avatar (2009) [1080p] {5.1}\\Avatar.BluRay.mp4"'
		]);
	});

	it('trims trailing backslashes when opening a folder with spaces', () => {
		const res = buildWindowsExplorerInvocation(
			'F:\\1080p\\Inception (2010) 1080p\\',
			'open-folder'
		);
		expect(res.windowsVerbatimArguments).toBe(true);
		expect(res.args).toEqual(['"F:\\1080p\\Inception (2010) 1080p"']);
	});

	it('keeps drive root intact without quote-escaping issues', () => {
		const res = buildWindowsExplorerInvocation('F:\\', 'open-folder');
		expect(res.windowsVerbatimArguments).toBe(false);
		expect(res.args).toEqual(['F:\\']);
	});
});

describe('buildWindowsOpenAsFallbackInvocation', () => {
	it('passes unquoted normalized path for OpenAs_RunDLL', () => {
		const res = buildWindowsOpenAsFallbackInvocation(
			'F:/1080p/Inception (2010) 1080p/Inception.mkv'
		);
		expect(res.windowsVerbatimArguments).toBe(true);
		expect(res.args).toEqual([
			'shell32.dll,OpenAs_RunDLL F:\\1080p\\Inception (2010) 1080p\\Inception.mkv'
		]);
	});
});
