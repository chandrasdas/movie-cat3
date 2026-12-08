import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { eq, inArray } from 'drizzle-orm';
import { db, ensureDatabaseReady } from './db';
import { folders, movieFiles, movies } from './db/schema';
import {
	enrichSingleMovie,
	fetchMissingOmdbRatingsForMovie,
	isOmdbRateLimitedToday
} from './metadata';
import {
	discoverMoviesInDirectory,
	isHiddenOrSystemDirName,
	type DiscoveredMovieCandidate
} from './discovery';
import { type ScanLogEntry, type ScanProgressState } from '#lib/shared/types';

const execFileAsync = promisify(execFile);

export interface DirectoryEntry {
	name: string;
	path: string;
}

export interface DirectoryBrowseResult {
	currentPath: string | null;
	parentPath: string | null;
	drives: DirectoryEntry[];
	directories: DirectoryEntry[];
}

async function listWindowsDrives(): Promise<DirectoryEntry[]> {
	const drives: DirectoryEntry[] = [];
	const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
	await Promise.all(
		Array.from(letters).map(async (letter) => {
			const root = `${letter}:\\`;
			try {
				await fs.access(root);
				drives.push({ name: `${letter}: Drive`, path: root });
			} catch {
				// Drive not present
			}
		})
	);
	drives.sort((a, b) => a.path.localeCompare(b.path));
	return drives;
}

export async function browseDirectories(targetPath?: string): Promise<DirectoryBrowseResult> {
	const isWindows = process.platform === 'win32';
	const drives = isWindows ? await listWindowsDrives() : [{ name: '/', path: '/' }];

	if (!targetPath || !targetPath.trim()) {
		return {
			currentPath: null,
			parentPath: null,
			drives,
			directories: drives
		};
	}

	const resolved = path.resolve(targetPath.trim());
	const entries = await fs.readdir(resolved, { withFileTypes: true });

	const directories: DirectoryEntry[] = [];
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		if (isHiddenOrSystemDirName(entry.name)) continue;
		directories.push({
			name: entry.name,
			path: path.join(resolved, entry.name)
		});
	}

	directories.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

	const parsed = path.parse(resolved);
	const parentPath = parsed.root === resolved ? null : path.dirname(resolved);

	return {
		currentPath: resolved,
		parentPath,
		drives,
		directories
	};
}

/**
 * Opens the native OS folder picker dialog on the host PC (Windows).
 */
export async function openNativeFolderPicker(): Promise<string | null> {
	if (process.platform !== 'win32') {
		return null;
	}

	const psScript = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = 'Manual'
$owner.Location = New-Object System.Drawing.Point(-32000, -32000)
$owner.Show()
$owner.Hide()
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'Select a Movie Library Folder'
$dialog.UseDescriptionForTitle = $true
$dialog.ShowNewFolderButton = $false
$result = $dialog.ShowDialog($owner)
$owner.Dispose()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    Write-Output $dialog.SelectedPath
}
`.trim();

	try {
		const { stdout } = await execFileAsync(
			'powershell.exe',
			['-NoProfile', '-STA', '-Command', psScript],
			{ timeout: 120000 }
		);
		const selected = stdout.trim();
		return selected.length > 0 ? selected : null;
	} catch {
		return null;
	}
}

// ============================================================================
// Live Scan State & Event Stream + Sequential Enrichment Queue
// ============================================================================

export const scanEmitter = new EventEmitter();
scanEmitter.setMaxListeners(50);

const scanState: ScanProgressState = {
	isScanning: false,
	isEnriching: false,
	totalDiscovered: 0,
	processedCount: 0,
	percent: 0,
	currentItem: '',
	phase: 'idle',
	summary: {
		foldersScanned: 0,
		discoveredMovies: 0,
		newPending: 0,
		updatedExisting: 0,
		missingFlagged: 0,
		enrichedCount: 0
	},
	enrichmentTotal: 0,
	enrichmentProcessed: 0,
	logs: [],
	omdbRateLimited: false,
	omdbRateLimitedMessage: null
};

const enrichmentQueue: string[] = [];
const enrichmentQueuedSet = new Set<string>();
let enrichmentRunning = false;

function pushScanLog(level: ScanLogEntry['level'], message: string): void {
	const entry: ScanLogEntry = {
		id: crypto.randomUUID(),
		timestamp: Date.now(),
		level,
		message
	};
	scanState.logs = [...scanState.logs.slice(-119), entry];
	emitProgress();
}

function emitProgress(): void {
	scanEmitter.emit('progress', getScanProgressState());
}

export function getScanProgressState(): ScanProgressState {
	return {
		...scanState,
		summary: { ...scanState.summary },
		logs: [...scanState.logs]
	};
}

async function runEnrichmentWorker(): Promise<void> {
	if (enrichmentRunning) return;
	enrichmentRunning = true;
	scanState.isEnriching = true;
	if (!scanState.isScanning) {
		scanState.phase = 'enriching';
	}
	emitProgress();

	try {
		while (enrichmentQueue.length > 0) {
			const movieId = enrichmentQueue.shift()!;
			enrichmentQueuedSet.delete(movieId);

			const rows = await db.select().from(movies).where(eq(movies.id, movieId));
			const movie = rows[0];
			if (!movie) continue;

			scanState.currentItem = `Enriching: ${movie.parsedTitle}${movie.parsedYear ? ` (${movie.parsedYear})` : ''}`;
			emitProgress();

			const result = await enrichSingleMovie(movieId);
			scanState.enrichmentProcessed += 1;
			scanState.summary.enrichedCount += 1;

			if (result.omdbRateLimited && !scanState.omdbRateLimited) {
				scanState.omdbRateLimited = true;
				scanState.omdbRateLimitedMessage = result.rateLimitMessage;
				pushScanLog(
					'warn',
					result.rateLimitMessage ?? 'OMDb daily limit reached; continuing with Wikipedia & iTunes.'
				);
			} else {
				const updated = await db.select().from(movies).where(eq(movies.id, movieId));
				const titleLabel = updated[0]?.title ?? movie.parsedTitle;
				const badge = updated[0]?.sourceBadge ?? 'Local';
				pushScanLog('info', `Enriched "${titleLabel}" via ${badge}`);
			}

			if (scanState.enrichmentTotal > 0 && !scanState.isScanning) {
				scanState.percent = Math.min(
					100,
					Math.round((scanState.enrichmentProcessed / scanState.enrichmentTotal) * 100)
				);
			}
			emitProgress();
		}
	} finally {
		enrichmentRunning = false;
		scanState.isEnriching = false;
		if (!scanState.isScanning) {
			scanState.phase = 'complete';
			scanState.percent = 100;
			scanState.currentItem = 'Idle';
			pushScanLog(
				'success',
				`Metadata enrichment finished (${scanState.summary.enrichedCount} item(s)).`
			);
		}
		emitProgress();
	}
}

export function enqueueMoviesForEnrichment(movieIds: string[]): void {
	let added = 0;
	for (const id of movieIds) {
		if (!enrichmentQueuedSet.has(id)) {
			enrichmentQueuedSet.add(id);
			enrichmentQueue.push(id);
			added++;
		}
	}
	if (added > 0) {
		scanState.enrichmentTotal += added;
		void runEnrichmentWorker();
	}
}

export async function startLibraryScan(targetFolderIds?: string[]): Promise<{
	started: boolean;
	reason?: string;
}> {
	if (scanState.isScanning) {
		return { started: false, reason: 'A scan is already in progress.' };
	}

	await ensureDatabaseReady();
	const rateState = await isOmdbRateLimitedToday();

	let targetFolders = await db.select().from(folders);
	if (targetFolderIds && targetFolderIds.length > 0) {
		const idSet = new Set(targetFolderIds);
		targetFolders = targetFolders.filter((f) => idSet.has(f.id));
	} else {
		targetFolders = targetFolders.filter((f) => f.enabled);
	}

	if (targetFolders.length === 0) {
		return { started: false, reason: 'No enabled folders to scan.' };
	}

	// Reset scan state
	scanState.isScanning = true;
	scanState.phase = 'scanning';
	scanState.totalDiscovered = 0;
	scanState.processedCount = 0;
	scanState.percent = 0;
	scanState.currentItem = 'Starting scan...';
	scanState.summary = {
		foldersScanned: 0,
		discoveredMovies: 0,
		newPending: 0,
		updatedExisting: 0,
		missingFlagged: 0,
		enrichedCount: 0
	};
	scanState.enrichmentTotal = 0;
	scanState.enrichmentProcessed = 0;
	scanState.logs = [];
	scanState.omdbRateLimited = rateState.limited;
	scanState.omdbRateLimitedMessage = rateState.message;

	pushScanLog('info', `Scanning ${targetFolders.length} library folder(s)...`);

	// Run asynchronously so the API trigger returns immediately and SSE streams progress
	void (async () => {
		const newlyCreatedIds: string[] = [];

		try {
			const folderDiscoveries: Array<{
				folderId: string;
				folderPath: string;
				candidates: DiscoveredMovieCandidate[];
			}> = [];

			for (const folder of targetFolders) {
				scanState.currentItem = `Walking: ${folder.path}`;
				emitProgress();

				try {
					await fs.access(folder.path);
				} catch {
					pushScanLog('error', `Folder unreachable on disk: ${folder.path}`);
					continue;
				}

				const candidates = await discoverMoviesInDirectory(folder.path, {
					onLog: (msg) => pushScanLog('warn', msg)
				});
				folderDiscoveries.push({
					folderId: folder.id,
					folderPath: folder.path,
					candidates
				});
				scanState.summary.foldersScanned += 1;
				scanState.totalDiscovered += candidates.length;
				scanState.summary.discoveredMovies += candidates.length;
				pushScanLog('info', `Found ${candidates.length} movie candidate(s) in "${folder.name}"`);
			}

			const total = Math.max(1, scanState.totalDiscovered);

			for (const group of folderDiscoveries) {
				const existingInFolder = await db
					.select()
					.from(movies)
					.where(eq(movies.folderId, group.folderId));
				const existingByKey = new Map(existingInFolder.map((m) => [m.matchKey, m]));
				const seenKeys = new Set<string>();

				for (const candidate of group.candidates) {
					seenKeys.add(candidate.matchKey);
					scanState.currentItem = candidate.originalTitle;
					const existing = existingByKey.get(candidate.matchKey);
					const now = Date.now();

					if (existing) {
						// Preserve curated metadata! Only refresh video file list, missing flag, and local folder.jpg presence
						await db
							.update(movies)
							.set({
								isMissing: false,
								localFolderPath: candidate.localFolderPath,
								hasLocalFolderJpg: candidate.localFolderJpgPath !== null,
								localFolderJpgPath: candidate.localFolderJpgPath,
								updatedAt: now
							})
							.where(eq(movies.id, existing.id));

						await db.delete(movieFiles).where(eq(movieFiles.movieId, existing.id));
						for (const file of candidate.files) {
							await db.insert(movieFiles).values({
								movieId: existing.id,
								fileName: file.fileName,
								filePath: file.filePath,
								extension: file.extension,
								sizeBytes: file.sizeBytes,
								partIndex: file.partIndex,
								isMissing: false,
								createdAt: now
							});
						}
						scanState.summary.updatedExisting += 1;
					} else {
						const newId = crypto.randomUUID();
						await db.insert(movies).values({
							id: newId,
							folderId: group.folderId,
							status: 'pending',
							originalTitle: candidate.originalTitle,
							parsedTitle: candidate.parsedTitle,
							parsedYear: candidate.parsedYear,
							title: candidate.parsedTitle,
							year: candidate.parsedYear,
							genresJson: '[]',
							directorsJson: '[]',
							castJson: '[]',
							sourceBadge: 'Local',
							localFolderPath: candidate.localFolderPath,
							matchKey: candidate.matchKey,
							isMultiMovieFile: candidate.isMultiMovieFile,
							hasLocalFolderJpg: candidate.localFolderJpgPath !== null,
							localFolderJpgPath: candidate.localFolderJpgPath,
							isMissing: false,
							enrichmentState: 'pending',
							createdAt: now,
							updatedAt: now
						});

						for (const file of candidate.files) {
							await db.insert(movieFiles).values({
								movieId: newId,
								fileName: file.fileName,
								filePath: file.filePath,
								extension: file.extension,
								sizeBytes: file.sizeBytes,
								partIndex: file.partIndex,
								isMissing: false,
								createdAt: now
							});
						}

						newlyCreatedIds.push(newId);
						scanState.summary.newPending += 1;
						pushScanLog(
							'success',
							`New candidate: ${candidate.parsedTitle}${candidate.parsedYear ? ` (${candidate.parsedYear})` : ''}`
						);
					}

					scanState.processedCount += 1;
					scanState.percent = Math.min(100, Math.round((scanState.processedCount / total) * 100));
					emitProgress();
				}

				// Flag missing movies instead of silently deleting curated metadata
				const missingIds = existingInFolder
					.filter((m) => !seenKeys.has(m.matchKey) && !m.isMissing)
					.map((m) => m.id);

				if (missingIds.length > 0) {
					await db
						.update(movies)
						.set({ isMissing: true, updatedAt: Date.now() })
						.where(inArray(movies.id, missingIds));
					await db
						.update(movieFiles)
						.set({ isMissing: true })
						.where(inArray(movieFiles.movieId, missingIds));
					scanState.summary.missingFlagged += missingIds.length;
					pushScanLog(
						'warn',
						`Flagged ${missingIds.length} missing/unavailable movie(s) in "${group.folderPath}"`
					);
				}

				await db
					.update(folders)
					.set({ lastScannedAt: Date.now() })
					.where(eq(folders.id, group.folderId));
			}

			scanState.isScanning = false;
			if (newlyCreatedIds.length > 0) {
				pushScanLog(
					'info',
					`Starting sequential metadata enrichment for ${newlyCreatedIds.length} new movie(s)...`
				);
				enqueueMoviesForEnrichment(newlyCreatedIds);
			} else {
				scanState.phase = 'complete';
				scanState.percent = 100;
				scanState.currentItem = 'Complete';
				pushScanLog('success', 'Scan complete.');
				emitProgress();
			}
		} catch (err) {
			scanState.isScanning = false;
			scanState.phase = 'error';
			pushScanLog('error', `Scan failed: ${err instanceof Error ? err.message : String(err)}`);
			emitProgress();
		}
	})();

	return { started: true };
}

/**
 * Host-only action to retry OMDb ratings for movies whose rating is still null.
 */
export async function startFetchMissingRatings(): Promise<{
	started: boolean;
	count: number;
	reason?: string;
}> {
	await ensureDatabaseReady();
	if (enrichmentRunning) {
		return { started: false, count: 0, reason: 'Enrichment is already running.' };
	}

	const rateState = await isOmdbRateLimitedToday();
	if (rateState.limited) {
		return {
			started: false,
			count: 0,
			reason: rateState.message ?? 'OMDb daily limit reached.'
		};
	}

	const allMovies = await db.select().from(movies);
	const targets = allMovies.filter((m) => m.rating === null);
	if (targets.length === 0) {
		return { started: false, count: 0, reason: 'No movies are missing ratings.' };
	}

	scanState.isEnriching = true;
	scanState.phase = 'enriching';
	scanState.enrichmentTotal = targets.length;
	scanState.enrichmentProcessed = 0;
	scanState.omdbRateLimited = false;
	scanState.omdbRateLimitedMessage = null;
	pushScanLog('info', `Fetching missing OMDb ratings for ${targets.length} movie(s)...`);

	void (async () => {
		enrichmentRunning = true;
		try {
			for (const target of targets) {
				scanState.currentItem = `Fetching rating: ${target.title}`;
				emitProgress();
				const res = await fetchMissingOmdbRatingsForMovie(target.id);
				scanState.enrichmentProcessed += 1;
				scanState.percent = Math.round((scanState.enrichmentProcessed / targets.length) * 100);
				if (res.rateLimited) {
					scanState.omdbRateLimited = true;
					scanState.omdbRateLimitedMessage = res.message;
					pushScanLog('warn', res.message ?? 'OMDb rate limit hit; stopping rating fetch.');
					break;
				}
				if (res.updated) {
					pushScanLog('success', `Updated IMDb rating for "${target.title}"`);
				}
				emitProgress();
			}
		} finally {
			enrichmentRunning = false;
			scanState.isEnriching = false;
			scanState.phase = 'complete';
			scanState.percent = 100;
			scanState.currentItem = 'Complete';
			emitProgress();
		}
	})();

	return { started: true, count: targets.length };
}
