import fs from 'node:fs/promises';
import path from 'node:path';
import { ALL_VIDEO_EXTENSIONS } from '#lib/shared/types';
import { detectMultiPart, parseTitleAndYear } from '#lib/shared/parser';

export const MIN_VIDEO_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_SCAN_DEPTH = 8;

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
	dirEntries: import('node:fs').Dirent[]
): Promise<string | null> {
	for (const entry of dirEntries) {
		if (!entry.isDirectory() && entry.name.toLowerCase() === 'folder.jpg') {
			return path.join(dirPath, entry.name);
		}
	}
	try {
		const directPath = path.join(dirPath, 'folder.jpg');
		const st = await fs.stat(directPath);
		if (st.isFile()) return directPath;
	} catch {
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
		onLog?: (msg: string) => void;
	} = {}
): Promise<DiscoveredMovieCandidate[]> {
	const minSizeBytes = options.minSizeBytes ?? MIN_VIDEO_SIZE_BYTES;
	const maxDepth = options.maxDepth ?? MAX_SCAN_DEPTH;
	const results: DiscoveredMovieCandidate[] = [];

	async function walk(currentDir: string, depth: number): Promise<void> {
		if (depth > maxDepth) return;

		let entries: import('node:fs').Dirent[];
		try {
			entries = await fs.readdir(currentDir, { withFileTypes: true });
		} catch {
			options.onLog?.(`Skipped unreadable directory: ${currentDir}`);
			return;
		}

		const directVideoFiles: DiscoveredFile[] = [];
		const subdirs: string[] = [];

		for (const entry of entries) {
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
				const st = await fs.stat(fullPath);
				if (st.size < minSizeBytes) continue;
				directVideoFiles.push({
					fileName: entry.name,
					filePath: fullPath,
					extension: ext,
					sizeBytes: st.size,
					partIndex: 0
				});
			} catch {
				// Skip inaccessible file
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

			const folderJpgPath = await findFolderJpgPath(currentDir, entries);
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
