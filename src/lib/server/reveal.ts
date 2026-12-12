import path from 'node:path';

export interface WindowsProcessArgs {
	args: string[];
	windowsVerbatimArguments: boolean;
}

/**
 * Build explorer.exe arguments safe for paths with spaces on Windows.
 *
 * Node's `execFile` automatically wraps any argument containing spaces in quotes.
 * Passing `"/select,C:\My Movies\film.mkv"` causes explorer.exe to fail parsing
 * `/select,` and fall back to opening the user's Documents folder. Using
 * `windowsVerbatimArguments: true` keeps `/select,` outside the quotes.
 */
export function buildWindowsExplorerInvocation(
	targetPath: string,
	mode: 'select-file' | 'open-folder'
): WindowsProcessArgs {
	const clean = path.win32.normalize(targetPath).replace(/"/g, '');
	if (mode === 'select-file') {
		return {
			args: [`/select,"${clean}"`],
			windowsVerbatimArguments: true
		};
	}

	const isDriveRoot = /^[A-Za-z]:\\$/.test(clean);
	if (isDriveRoot) {
		return {
			args: [clean],
			windowsVerbatimArguments: false
		};
	}

	const trimmed = clean.replace(/\\+$/, '');
	return {
		args: [`"${trimmed}"`],
		windowsVerbatimArguments: true
	};
}

/**
 * Build fallback rundll32 arguments for Windows Open With dialog.
 * `OpenAs_RunDLL` parses the remainder of the command line as a literal
 * unquoted path, so quotes around the path break file lookup.
 */
export function buildWindowsOpenAsFallbackInvocation(filePath: string): WindowsProcessArgs {
	const clean = path.win32.normalize(filePath).replace(/"/g, '');
	return {
		args: [`shell32.dll,OpenAs_RunDLL ${clean}`],
		windowsVerbatimArguments: true
	};
}
