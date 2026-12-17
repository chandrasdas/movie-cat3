import fs from 'node:fs/promises';
import path from 'node:path';
import { ALL_VIDEO_EXTENSIONS } from '#lib/shared/types';
import { detectMultiPart, parseTitleAndYear } from '#lib/shared/parser';

export const MIN_VIDEO_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_SCAN_DEPTH = 8;
const DEFAULT_IO_TIMEOUT_MS = 8000;

const SYSTEM_DIR_NAMES = new Set([
	'$recycle.bin',
	'system volume information',
	'windows',
	'programdata',
	'recovery',
	'perflogs',
	'config.msi',
	'msocache',
	'node_modules',
	'.git',
	'.svn',
	'@eadir',
	'__macosx',
	'thumbs'
]);

const AUXILIARY_DIR_NAMES = new Set([
	'subs',
	'subtitles',
	'subtitle',
	'sub',
	'srt',
	'sample',
	'samples',
	'trailer',
	'trailers',
	'extras',
	'extra',
	'featurettes',
	'behind the scenes',
	'deleted scenes',
	'bonus'
]);

export function isHiddenOrSystemDirName(name: string): boolean {
	const lower = name.toLowerCase();
	if (lower.startsWith('.') || lower.startsWith('$')) return true;
	return SYSTEM_DIR_NAMES.has(lower);
}

export function isAuxiliaryMovieSubdirName(name: string): boolean {
	return AUXILIARY_DIR_NAMES.has(name.trim().toLowerCase());
}

export function isJunkVideoFilename(fileName: string): boolean {
	const stem = path.basename(fileName, path.extname(fileName));
	return /(?:^|[\s._-])(sample|trailer)(?:[\s._-]|$)/i.test(stem);
}

export class ScanAbortedError extends Error {
	constructor() {
		super('Scan aborted');
		this.name = 'ScanAbortedError';
	}
}

export function withTimeoutAndAbort<T>(
	promise: Promise<T>,
	timeoutMs: number,
	signal?: AbortSignal,
	timeoutMessage = 'Filesystem operation timed out'
): Promise<T> {
	if (signal?.aborted) {
		return Promise.reject(new ScanAbortedError());
	}

	return new Promise<T>((resolve, reject) => {
		let settled = false;

		const cleanup = () => {
			clearTimeout(timer);
			if (signal) {
				signal.removeEventListener('abort', onAbort);
			}
		};

		const onAbort = () => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(new ScanAbortedError());
		};

		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(new Error(timeoutMessage));
		}, timeoutMs);

		if (signal) {
			signal.addEventListener('abort', onAbort, { once: true });
		}

		promise.then(
			(val) => {
				if (settled) return;
				settled = true;
				cleanup();
				resolve(val);
			},
			(err) => {
				if (settled) return;
				settled = true;
				cleanup();
				reject(err instanceof Error ? err : new Error(String(err)));
			}
		);
	});
}

export interface DiscoveredFile {
	fileName: string;
	filePath: string;
	extension: string;
	sizeBytes: number;
	partIndex: number;
}

export interface DiscoveredMovieCandidate {
	matchKey: string;
	originalTitle: string;
	parsedTitle: string;
	parsedYear: number | null;
	localFolderPath: string;
	isMultiMovieFile: boolean;
	localFolderJpgPath: string | null;
	files: DiscoveredFile[];
}

async function findFolderJpgPath(
	dirPath: string,
	dirEntries: import('node:fs').Dirent[],
	ioTimeoutMs: number,
	signal?: AbortSignal
): Promise<string | null> {
	for (const entry of dirEntries) {
		if (
			!entry.isDirectory() &&
			!entry.isSymbolicLink() &&
			entry.name.toLowerCase() === 'folder.jpg'
		) {
			return path.join(dirPath, entry.name);
		}
	}
	try {
		const directPath = path.join(dirPath, 'folder.jpg');
		const st = await withTimeoutAndAbort(fs.stat(directPath), ioTimeoutMs, signal);
		if (st.isFile()) return directPath;
	} catch (err) {
		if (err instanceof ScanAbortedError) throw err;
		// Not present
	}
	return null;
}

/**
 * Pure disk discovery function for a root directory.
 */
export async function discoverMoviesInDirectory(
	rootDir: string,
	options: {
		minSizeBytes?: number;
		maxDepth?: number;
		ioTimeoutMs?: number;
		signal?: AbortSignal;
		onLog?: (msg: string) => void;
	} = {}
): Promise<DiscoveredMovieCandidate[]> {
	const minSizeBytes = options.minSizeBytes ?? MIN_VIDEO_SIZE_BYTES;
	const maxDepth = options.maxDepth ?? MAX_SCAN_DEPTH;
	const ioTimeoutMs = options.ioTimeoutMs ?? DEFAULT_IO_TIMEOUT_MS;
	const signal = options.signal;
	const results: DiscoveredMovieCandidate[] = [];
	const visitedDirs = new Set<string>();

	async function walk(currentDir: string, depth: number): Promise<void> {
		if (signal?.aborted) throw new ScanAbortedError();
		if (depth > maxDepth) return;

		const normalizedKey = path.resolve(currentDir).toLowerCase();
		if (visitedDirs.has(normalizedKey)) return;
		visitedDirs.add(normalizedKey);

		let entries: import('node:fs').Dirent[];
		try {
			entries = await withTimeoutAndAbort(
				fs.readdir(currentDir, { withFileTypes: true }),
				ioTimeoutMs,
				signal,
				`Timed out reading directory: ${currentDir}`
			);
		} catch (err) {
			if (err instanceof ScanAbortedError) throw err;
			options.onLog?.(
				err instanceof Error && err.message.startsWith('Timed out')
					? `${err.message} (disconnected or slow drive?)`
					: `Skipped unreadable directory: ${currentDir}`
			);
			return;
		}

		const directVideoFiles: DiscoveredFile[] = [];
		const subdirs: string[] = [];

		for (const entry of entries) {
			if (signal?.aborted) throw new ScanAbortedError();
			if (entry.isSymbolicLink()) continue;

			const fullPath = path.join(currentDir, entry.name);
			if (entry.isDirectory()) {
				if (!isHiddenOrSystemDirName(entry.name) && !isAuxiliaryMovieSubdirName(entry.name)) {
					subdirs.push(fullPath);
				}
				continue;
			}

			if (!entry.isFile()) continue;
			const ext = path.extname(entry.name).toLowerCase();
			if (!ALL_VIDEO_EXTENSIONS.has(ext)) continue;
			if (isJunkVideoFilename(entry.name)) continue;

			try {
				const st = await withTimeoutAndAbort(
					fs.stat(fullPath),
					ioTimeoutMs,
					signal,
					`Timed out reading file: ${fullPath}`
				);
				if (st.size < minSizeBytes) continue;
				directVideoFiles.push({
					fileName: entry.name,
					filePath: fullPath,
					extension: ext,
					sizeBytes: st.size,
					partIndex: 0
				});
			} catch (err) {
				if (err instanceof ScanAbortedError) throw err;
				// Skip inaccessible or timed-out file
			}
		}

		// Always recurse into movie subdirectories (e.g. mixed folder containing both loose files and movie folders)
		if (subdirs.length > 0) {
			subdirs.sort((a, b) => a.localeCompare(b));
			for (const sub of subdirs) {
				await walk(sub, depth + 1);
			}
		}

		if (directVideoFiles.length === 0) {
			return;
		}

		// A directory with subdirectories is a mixed/parent container, so loose files inside it
		// must be parsed individually from their own filenames rather than named after the parent folder.
		let isSingleMovie = subdirs.length === 0 && directVideoFiles.length === 1;
		if (subdirs.length === 0 && directVideoFiles.length > 1) {
			const partInfos = directVideoFiles.map((f) =>
				detectMultiPart(path.basename(f.fileName, f.extension))
			);
			const allAreParts = partInfos.every((p) => p.isPart);
			const firstBase = partInfos[0]?.baseName ?? '';
			const sameBase =
				allAreParts && firstBase.length > 0 && partInfos.every((p) => p.baseName === firstBase);

			if (sameBase) {
				isSingleMovie = true;
				directVideoFiles.forEach((f, idx) => {
					f.partIndex = partInfos[idx].partNumber;
				});
				directVideoFiles.sort(
					(a, b) => a.partIndex - b.partIndex || a.fileName.localeCompare(b.fileName)
				);
			}
		}

		if (isSingleMovie) {
			const folderName = path.basename(currentDir) || directVideoFiles[0].fileName;
			const parsed = parseTitleAndYear(folderName);
			const resolvedTitle = parsed.title;
			let resolvedYear = parsed.year;

			// If folder name has no year (e.g., "1. X-Men 1080p Hindi"), check the primary video filename for a year
			if (resolvedYear === null && directVideoFiles.length === 1) {
				const fileStem = path.basename(directVideoFiles[0].fileName, directVideoFiles[0].extension);
				const fileParsed = parseTitleAndYear(fileStem);
				if (fileParsed.year !== null) {
					resolvedYear = fileParsed.year;
				}
			}

			const folderJpgPath = await findFolderJpgPath(currentDir, entries, ioTimeoutMs, signal);
			results.push({
				matchKey: path.resolve(currentDir).toLowerCase(),
				originalTitle: folderName,
				parsedTitle: resolvedTitle,
				parsedYear: resolvedYear,
				localFolderPath: currentDir,
				isMultiMovieFile: false,
				localFolderJpgPath: folderJpgPath,
				files: directVideoFiles
			});
			return;
		}

		for (const file of directVideoFiles) {
			const stem = path.basename(file.fileName, file.extension);
			const parsed = parseTitleAndYear(stem);
			results.push({
				matchKey: path.resolve(file.filePath).toLowerCase(),
				originalTitle: stem,
				parsedTitle: parsed.title,
				parsedYear: parsed.year,
				localFolderPath: currentDir,
				isMultiMovieFile: true,
				localFolderJpgPath: null,
				files: [file]
			});
		}
	}

	await walk(path.resolve(rootDir), 0);
	return results;
}
