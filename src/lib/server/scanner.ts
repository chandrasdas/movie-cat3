import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { and, eq, inArray } from 'drizzle-orm';
import { db, ensureDatabaseReady } from './db';
import { folders, movieFiles, movies, type MovieFileRow, type MovieRow } from './db/schema';
import {
	enrichSingleMovie,
	fetchMissingOmdbRatingsForMovie,
	isOmdbRateLimitedToday
} from './metadata';
import {
	discoverMoviesInDirectory,
	isHiddenOrSystemDirName,
	ScanAbortedError,
	withTimeoutAndAbort,
	type DiscoveredMovieCandidate
} from './discovery';
import { getActiveProfileId } from './profiles';
import { type ScanLogEntry, type ScanProgressState } from '#lib/shared/types';

const FOLDER_ACCESS_TIMEOUT_MS = 5000;
const FILE_CHECK_TIMEOUT_MS = 3000;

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
// Relinking Helper (Pure matching for moved / missing movies)
// ============================================================================

const GENERIC_VIDEO_STEMS = new Set(['movie', 'video', 'film', 'feature', 'main', 'cd1', 'cd2']);

function normalizeMatchText(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

export interface RelinkMovieSummary {
	id: string;
	folderId: string;
	isMissing: boolean;
	originalTitle: string;
	parsedTitle: string;
	parsedYear: number | null;
	title: string;
	year: number | null;
}

export interface RelinkFileSummary {
	fileName: string;
	filePath: string;
	sizeBytes: number;
	extension: string;
}

export function scoreRelinkCandidate(
	candidate: DiscoveredMovieCandidate,
	existingMovie: RelinkMovieSummary,
	existingFiles: RelinkFileSummary[]
): number {
	// 1. Exact video file match (filename + exact byte size)
	for (const cf of candidate.files) {
		const cfName = cf.fileName.toLowerCase();
		for (const ef of existingFiles) {
			if (ef.fileName.toLowerCase() === cfName) {
				if (cf.sizeBytes > 0 && ef.sizeBytes === cf.sizeBytes) {
					return 100;
				}
				const stem = path.basename(cfName, path.extname(cfName));
				if (stem.length >= 6 && !GENERIC_VIDEO_STEMS.has(stem)) {
					const maxSize = Math.max(cf.sizeBytes, ef.sizeBytes, 1);
					const diffRatio = Math.abs(cf.sizeBytes - ef.sizeBytes) / maxSize;
					if (diffRatio <= 0.01) {
						return 85;
					}
				}
			}
		}
	}

	// 2. Exact original folder / file stem name match
	const candOrig = candidate.originalTitle.trim().toLowerCase();
	const existOrig = existingMovie.originalTitle.trim().toLowerCase();
	if (candOrig && candOrig === existOrig) {
		if (candidate.parsedYear === existingMovie.parsedYear) {
			return 80;
		}
		if (candidate.parsedYear === null || existingMovie.parsedYear === null) {
			return 70;
		}
	}

	// 3. Normalized parsed title + year match
	const normCand = normalizeMatchText(candidate.parsedTitle);
	const normExistParsed = normalizeMatchText(existingMovie.parsedTitle);
	const normExistTitle = normalizeMatchText(existingMovie.title);

	if (normCand.length >= 2 && (normCand === normExistParsed || normCand === normExistTitle)) {
		if (
			candidate.parsedYear !== null &&
			(candidate.parsedYear === existingMovie.parsedYear ||
				candidate.parsedYear === existingMovie.year)
		) {
			return 72;
		}
	}

	return 0;
}

async function anyFileExistsOnDisk(
	files: Array<{ filePath: string }>,
	signal?: AbortSignal
): Promise<boolean> {
	for (const f of files) {
		if (signal?.aborted) throw new ScanAbortedError();
		try {
			await withTimeoutAndAbort(fs.access(f.filePath), FILE_CHECK_TIMEOUT_MS, signal);
			return true;
		} catch (err) {
			if (err instanceof ScanAbortedError) throw err;
			// File not present or timed out at old path
		}
	}
	return false;
}

// ============================================================================
// Live Scan State & Event Stream + Sequential Enrichment Queue
// ============================================================================

export const scanEmitter = new EventEmitter();
scanEmitter.setMaxListeners(50);

const scanState: ScanProgressState = {
	seq: 0,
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
		relinkedCount: 0,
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
let activeScanRunId = 0;
let scanSeq = 0;
let scanAbortController: AbortController | null = null;
let enrichmentAbortController: AbortController | null = null;

export function cancelLibraryScan(): { cancelled: boolean } {
	if (!scanState.isScanning && !scanState.isEnriching) {
		return { cancelled: false };
	}

	activeScanRunId += 1;
	scanAbortController?.abort();
	scanAbortController = null;
	enrichmentAbortController?.abort();
	enrichmentAbortController = null;

	enrichmentQueue.length = 0;
	enrichmentQueuedSet.clear();
	enrichmentRunning = false;

	scanState.isScanning = false;
	scanState.isEnriching = false;
	scanState.phase = 'complete';
	scanState.currentItem = 'Stopped';
	pushScanLog('warn', 'Scan stopped by user.');
	emitProgress();

	return { cancelled: true };
}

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
	scanState.seq = ++scanSeq;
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
	const controller = new AbortController();
	enrichmentAbortController = controller;
	scanState.isEnriching = true;
	if (!scanState.isScanning) {
		scanState.phase = 'enriching';
	}
	emitProgress();

	try {
		while (enrichmentQueue.length > 0) {
			if (controller.signal.aborted) break;
			const movieId = enrichmentQueue.shift()!;
			enrichmentQueuedSet.delete(movieId);

			const rows = await db.select().from(movies).where(eq(movies.id, movieId));
			const movie = rows[0];
			if (!movie || controller.signal.aborted) continue;

			scanState.currentItem = `Enriching: ${movie.parsedTitle}${movie.parsedYear ? ` (${movie.parsedYear})` : ''}`;
			emitProgress();

			const result = await enrichSingleMovie(movieId);
			if (controller.signal.aborted) break;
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
		if (enrichmentAbortController === controller) {
			enrichmentAbortController = null;
		}
		if (!controller.signal.aborted) {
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
	const scanProfileId = await getActiveProfileId();
	const rateState = await isOmdbRateLimitedToday();

	let targetFolders = await db.select().from(folders).where(eq(folders.profileId, scanProfileId));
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
	scanState.seq = ++scanSeq;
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
		relinkedCount: 0,
		missingFlagged: 0,
		enrichedCount: 0
	};
	scanState.enrichmentTotal = 0;
	scanState.enrichmentProcessed = 0;
	scanState.logs = [];
	scanState.omdbRateLimited = rateState.limited;
	scanState.omdbRateLimitedMessage = rateState.message;

	const runId = ++activeScanRunId;
	const controller = new AbortController();
	scanAbortController = controller;
	const isRunCancelled = () => runId !== activeScanRunId || controller.signal.aborted;

	pushScanLog('info', `Scanning ${targetFolders.length} library folder(s)...`);

	// Run asynchronously so the API trigger returns immediately and SSE streams progress
	void (async () => {
		const newlyCreatedIds: string[] = [];

		try {
			const scannedFolderIds = new Set<string>(targetFolders.map((f) => f.id));
			const allCandidates: Array<{
				folderId: string;
				folderPath: string;
				candidate: DiscoveredMovieCandidate;
			}> = [];
			const seenMatchKeysInScan = new Set<string>();

			for (const folder of targetFolders) {
				if (isRunCancelled()) return;
				scanState.currentItem = `Walking: ${folder.path}`;
				emitProgress();

				try {
					const stat = await withTimeoutAndAbort(
						fs.stat(folder.path),
						FOLDER_ACCESS_TIMEOUT_MS,
						controller.signal,
						`Timed out accessing folder: ${folder.path}`
					);
					if (!stat.isDirectory()) {
						pushScanLog(
							'warn',
							`Folder path is not a directory: ${folder.path} (existing movies will be marked missing unless found in another folder)`
						);
						continue;
					}
				} catch (err) {
					if (err instanceof ScanAbortedError || isRunCancelled()) return;
					const msg = err instanceof Error ? err.message : String(err);
					pushScanLog(
						'warn',
						`Folder unreachable on PC / device (${msg}): ${folder.path} (existing movies will be marked missing unless found in another folder)`
					);
					continue;
				}

				const candidates = await discoverMoviesInDirectory(folder.path, {
					signal: controller.signal,
					onLog: (msg) => {
						if (!isRunCancelled()) pushScanLog('warn', msg);
					}
				});
				if (isRunCancelled()) return;
				for (const candidate of candidates) {
					if (seenMatchKeysInScan.has(candidate.matchKey)) continue;
					seenMatchKeysInScan.add(candidate.matchKey);
					allCandidates.push({
						folderId: folder.id,
						folderPath: folder.path,
						candidate
					});
				}
				scanState.summary.foldersScanned += 1;
				scanState.totalDiscovered = allCandidates.length;
				scanState.summary.discoveredMovies = allCandidates.length;
				pushScanLog('info', `Found ${candidates.length} movie candidate(s) in "${folder.name}"`);

				await db
					.update(folders)
					.set({ lastScannedAt: Date.now() })
					.where(eq(folders.id, folder.id));
			}

			const total = Math.max(1, allCandidates.length);
			const allProfileMovies = await db
				.select()
				.from(movies)
				.where(eq(movies.profileId, scanProfileId));

			const profileMovieIds = allProfileMovies.map((m) => m.id);
			const allProfileFiles =
				profileMovieIds.length > 0
					? await db.select().from(movieFiles).where(inArray(movieFiles.movieId, profileMovieIds))
					: [];

			const filesByMovieId = new Map<string, MovieFileRow[]>();
			for (const f of allProfileFiles) {
				const list = filesByMovieId.get(f.movieId) ?? [];
				list.push(f);
				filesByMovieId.set(f.movieId, list);
			}

			const movieByMatchKey = new Map<string, MovieRow>(
				allProfileMovies.map((m) => [m.matchKey, m])
			);
			const matchedMovieIds = new Set<string>();
			const unmatchedCandidates: typeof allCandidates = [];

			// Pass 1: Match exact locations (matchKey)
			for (const item of allCandidates) {
				if (isRunCancelled()) return;
				const existing = movieByMatchKey.get(item.candidate.matchKey);
				if (!existing) {
					unmatchedCandidates.push(item);
					continue;
				}

				matchedMovieIds.add(existing.id);
				scanState.currentItem = item.candidate.originalTitle;
				const now = Date.now();

				await db
					.update(movies)
					.set({
						folderId: item.folderId,
						isMissing: false,
						localFolderPath: item.candidate.localFolderPath,
						hasLocalFolderJpg: item.candidate.localFolderJpgPath !== null,
						localFolderJpgPath: item.candidate.localFolderJpgPath,
						updatedAt: now
					})
					.where(eq(movies.id, existing.id));

				await db.delete(movieFiles).where(eq(movieFiles.movieId, existing.id));
				for (const file of item.candidate.files) {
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
				scanState.processedCount += 1;
				scanState.percent = Math.min(100, Math.round((scanState.processedCount / total) * 100));
				emitProgress();
			}

			// Pass 2: Relink moved / previously missing movies found in a different folder location
			const trulyNewCandidates: typeof allCandidates = [];
			for (const item of unmatchedCandidates) {
				if (isRunCancelled()) return;
				scanState.currentItem = item.candidate.originalTitle;

				let bestMovie: MovieRow | null = null;
				let bestScore = 0;
				let bestIsPriority = false;

				for (const m of allProfileMovies) {
					if (matchedMovieIds.has(m.id)) continue;
					const mFiles = filesByMovieId.get(m.id) ?? [];
					const score = scoreRelinkCandidate(item.candidate, m, mFiles);
					if (score < 65) continue;

					const isPriority = m.isMissing || scannedFolderIds.has(m.folderId);
					if (score > bestScore || (score === bestScore && isPriority && !bestIsPriority)) {
						bestMovie = m;
						bestScore = score;
						bestIsPriority = isPriority;
					}
				}

				let canRelink = bestMovie !== null;
				if (bestMovie && !bestMovie.isMissing && !scannedFolderIds.has(bestMovie.folderId)) {
					// Movie belongs to a folder not scanned in this run; only relink if its old files are actually gone
					const oldFiles = filesByMovieId.get(bestMovie.id) ?? [];
					const stillExists = await anyFileExistsOnDisk(oldFiles, controller.signal);
					if (isRunCancelled()) return;
					if (stillExists) {
						canRelink = false;
					}
				}

				if (canRelink && bestMovie) {
					const now = Date.now();
					matchedMovieIds.add(bestMovie.id);

					await db
						.update(movies)
						.set({
							folderId: item.folderId,
							matchKey: item.candidate.matchKey,
							originalTitle: item.candidate.originalTitle,
							localFolderPath: item.candidate.localFolderPath,
							isMultiMovieFile: item.candidate.isMultiMovieFile,
							hasLocalFolderJpg: item.candidate.localFolderJpgPath !== null,
							localFolderJpgPath: item.candidate.localFolderJpgPath,
							isMissing: false,
							updatedAt: now
						})
						.where(eq(movies.id, bestMovie.id));

					await db.delete(movieFiles).where(eq(movieFiles.movieId, bestMovie.id));
					for (const file of item.candidate.files) {
						await db.insert(movieFiles).values({
							movieId: bestMovie.id,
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
					scanState.summary.relinkedCount += 1;
					pushScanLog(
						'success',
						`Relinked "${bestMovie.title}" to new location: ${item.candidate.localFolderPath}`
					);

					scanState.processedCount += 1;
					scanState.percent = Math.min(100, Math.round((scanState.processedCount / total) * 100));
					emitProgress();
				} else {
					trulyNewCandidates.push(item);
				}
			}

			// Pass 3: Insert genuinely new movie candidates
			for (const item of trulyNewCandidates) {
				if (isRunCancelled()) return;
				const now = Date.now();
				const newId = crypto.randomUUID();
				scanState.currentItem = item.candidate.originalTitle;

				await db.insert(movies).values({
					id: newId,
					profileId: scanProfileId,
					folderId: item.folderId,
					status: 'pending',
					originalTitle: item.candidate.originalTitle,
					parsedTitle: item.candidate.parsedTitle,
					parsedYear: item.candidate.parsedYear,
					title: item.candidate.parsedTitle,
					year: item.candidate.parsedYear,
					genresJson: '[]',
					directorsJson: '[]',
					castJson: '[]',
					sourceBadge: 'Local',
					localFolderPath: item.candidate.localFolderPath,
					matchKey: item.candidate.matchKey,
					isMultiMovieFile: item.candidate.isMultiMovieFile,
					hasLocalFolderJpg: item.candidate.localFolderJpgPath !== null,
					localFolderJpgPath: item.candidate.localFolderJpgPath,
					isMissing: false,
					watched: false,
					watchedAt: null,
					enrichmentState: 'pending',
					createdAt: now,
					updatedAt: now
				});

				for (const file of item.candidate.files) {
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
					`New candidate: ${item.candidate.parsedTitle}${item.candidate.parsedYear ? ` (${item.candidate.parsedYear})` : ''}`
				);

				scanState.processedCount += 1;
				scanState.percent = Math.min(100, Math.round((scanState.processedCount / total) * 100));
				emitProgress();
			}

			// Pass 4: Preserve missing movies and mark them missing from PC / device
			const missingIds = allProfileMovies
				.filter(
					(m) => scannedFolderIds.has(m.folderId) && !matchedMovieIds.has(m.id) && !m.isMissing
				)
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
					`Marked ${missingIds.length} movie(s) as missing from PC / device (entries preserved).`
				);
			}

			if (isRunCancelled()) return;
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
			if (err instanceof ScanAbortedError || isRunCancelled()) return;
			scanState.isScanning = false;
			scanState.phase = 'error';
			pushScanLog('error', `Scan failed: ${err instanceof Error ? err.message : String(err)}`);
			emitProgress();
		} finally {
			if (scanAbortController === controller) {
				scanAbortController = null;
			}
			if (!isRunCancelled()) {
				scanState.isScanning = false;
			}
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

	const activeProfileId = await getActiveProfileId();
	const allMovies = await db
		.select()
		.from(movies)
		.where(and(eq(movies.profileId, activeProfileId)));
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
		const controller = new AbortController();
		enrichmentAbortController = controller;
		try {
			for (const target of targets) {
				if (controller.signal.aborted) break;
				scanState.currentItem = `Fetching rating: ${target.title}`;
				emitProgress();
				const res = await fetchMissingOmdbRatingsForMovie(target.id);
				if (controller.signal.aborted) break;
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
			if (enrichmentAbortController === controller) {
				enrichmentAbortController = null;
			}
			if (!controller.signal.aborted) {
				enrichmentRunning = false;
				scanState.isEnriching = false;
				scanState.phase = 'complete';
				scanState.percent = 100;
				scanState.currentItem = 'Complete';
				emitProgress();
			}
		}
	})();

	return { started: true, count: targets.length };
}
