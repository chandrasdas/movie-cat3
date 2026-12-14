import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { db, ensureDatabaseReady } from './db';
import {
	folders,
	movieFiles,
	movies,
	profiles,
	type FolderRow,
	type MovieFileRow,
	type MovieRow
} from './db/schema';
import { isJunkVideoFilename } from './discovery';
import { detectMultiPart } from '#lib/shared/parser';
import {
	createProfile,
	getActiveProfileId,
	normalizeDarkTheme,
	normalizeLightTheme,
	normalizeSortBy,
	normalizeThemeMode,
	normalizeViewMode,
	sanitizeAvatarDataUrl,
	switchActiveProfile,
	updateProfile
} from './profiles';
import {
	ALL_VIDEO_EXTENSIONS,
	isNativePlayableExtension,
	type DarkSubTheme,
	type FolderDto,
	type LightSubTheme,
	type MovieDto,
	type MovieStatus,
	type SortOption,
	type ThemeMode,
	type ViewMode
} from '#lib/shared/types';
import { normalizeGenres } from '#lib/shared/genres';

function parseStringArray(jsonText: string | null | undefined): string[] {
	if (!jsonText) return [];
	try {
		const parsed: unknown = JSON.parse(jsonText);
		return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
	} catch {
		return [];
	}
}

export function mapMovieToDto(
	row: MovieRow,
	files: MovieFileRow[],
	includeLocalPaths: boolean,
	folderName?: string
): MovieDto {
	const hasPoster =
		Boolean(row.hasLocalFolderJpg && row.localFolderJpgPath) || Boolean(row.cachedPosterFile);
	const hasBackdrop =
		Boolean(row.hasLocalFolderJpg && row.localFolderJpgPath) ||
		Boolean(row.cachedBackdropFile) ||
		Boolean(row.cachedPosterFile);

	const versionToken = row.updatedAt;
	const posterUrl = hasPoster ? `/api/media/${row.id}/poster?v=${versionToken}` : null;
	const backdropUrl = hasBackdrop ? `/api/media/${row.id}/backdrop?v=${versionToken}` : null;

	return {
		id: row.id,
		folderId: row.folderId,
		folderName,
		status: row.status,
		originalTitle: row.originalTitle,
		parsedTitle: row.parsedTitle,
		parsedYear: row.parsedYear,
		title: row.title,
		year: row.year,
		rating: row.rating,
		imdbId: row.imdbId,
		imdbUrl: row.imdbUrl,
		wikiUrl: row.wikiUrl,
		runtimeMinutes: row.runtimeMinutes,
		contentRating: row.contentRating,
		language: row.language,
		synopsis: row.synopsis,
		genres: parseStringArray(row.genresJson),
		directors: parseStringArray(row.directorsJson),
		cast: parseStringArray(row.castJson),
		sourceBadge: row.sourceBadge,
		localFolderPath: includeLocalPaths ? row.localFolderPath : null,
		isMultiMovieFile: row.isMultiMovieFile,
		hasLocalFolderJpg: row.hasLocalFolderJpg,
		hasPoster,
		hasBackdrop,
		posterUrl,
		backdropUrl,
		trailerUrl: row.trailerUrl,
		isMissing: row.isMissing,
		watched: row.watched,
		watchedAt: row.watchedAt,
		enrichmentState: row.enrichmentState,
		enrichmentError: row.enrichmentError,
		approvedAt: row.approvedAt,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		files: files
			.slice()
			.sort((a, b) => a.partIndex - b.partIndex || a.fileName.localeCompare(b.fileName))
			.map((f) => ({
				id: f.id,
				movieId: f.movieId,
				fileName: f.fileName,
				extension: f.extension,
				sizeBytes: f.sizeBytes,
				partIndex: f.partIndex,
				isMissing: f.isMissing,
				isNativeBrowserPlayable: isNativePlayableExtension(f.extension)
			}))
	};
}

export async function getMoviesByStatus(
	statuses: MovieStatus[],
	options: {
		onlyEnabledFolders: boolean;
		includeLocalPaths: boolean;
		profileId?: string;
	}
): Promise<MovieDto[]> {
	await ensureDatabaseReady();
	const profileId = options.profileId ?? (await getActiveProfileId());

	const allFolders = await db.select().from(folders).where(eq(folders.profileId, profileId));
	const folderMap = new Map<string, FolderRow>(allFolders.map((f) => [f.id, f]));

	const movieRows = await db
		.select()
		.from(movies)
		.where(and(eq(movies.profileId, profileId), inArray(movies.status, statuses)));
	const visibleRows = options.onlyEnabledFolders
		? movieRows.filter((m) => folderMap.get(m.folderId)?.enabled === true)
		: movieRows;

	if (visibleRows.length === 0) return [];

	const movieIds = visibleRows.map((m) => m.id);
	const fileRows = await db.select().from(movieFiles).where(inArray(movieFiles.movieId, movieIds));

	const filesByMovie = new Map<string, MovieFileRow[]>();
	for (const f of fileRows) {
		const list = filesByMovie.get(f.movieId) ?? [];
		list.push(f);
		filesByMovie.set(f.movieId, list);
	}

	return visibleRows.map((row) =>
		mapMovieToDto(
			row,
			filesByMovie.get(row.id) ?? [],
			options.includeLocalPaths,
			folderMap.get(row.folderId)?.name
		)
	);
}

export async function getMovieDtoById(
	movieId: string,
	includeLocalPaths: boolean
): Promise<MovieDto | null> {
	await ensureDatabaseReady();
	const rows = await db.select().from(movies).where(eq(movies.id, movieId));
	const row = rows[0];
	if (!row) return null;

	const folderRows = await db.select().from(folders).where(eq(folders.id, row.folderId));
	const files = await db.select().from(movieFiles).where(eq(movieFiles.movieId, movieId));

	return mapMovieToDto(row, files, includeLocalPaths, folderRows[0]?.name);
}

export async function getFoldersWithCounts(profileId?: string): Promise<FolderDto[]> {
	await ensureDatabaseReady();
	const targetProfileId = profileId ?? (await getActiveProfileId());
	const allFolders = await db.select().from(folders).where(eq(folders.profileId, targetProfileId));
	const allMovies = await db.select().from(movies).where(eq(movies.profileId, targetProfileId));

	const counts = new Map<string, { approved: number; pending: number; queued: number }>();
	for (const m of allMovies) {
		const entry = counts.get(m.folderId) ?? { approved: 0, pending: 0, queued: 0 };
		if (m.status === 'approved') entry.approved++;
		else if (m.status === 'pending') entry.pending++;
		else if (m.status === 'queued') entry.queued++;
		counts.set(m.folderId, entry);
	}

	return allFolders
		.slice()
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((f) => {
			const c = counts.get(f.id) ?? { approved: 0, pending: 0, queued: 0 };
			return {
				id: f.id,
				name: f.name,
				path: f.path,
				enabled: f.enabled,
				lastScannedAt: f.lastScannedAt,
				createdAt: f.createdAt,
				approvedCount: c.approved,
				pendingCount: c.pending,
				queuedCount: c.queued
			};
		});
}

export interface BackupFolderItem {
	id: string;
	name: string;
	path: string;
	enabled: boolean;
	lastScannedAt: number | null;
	createdAt: number;
}

export interface BackupMovieItem {
	id: string;
	folderId: string;
	status: MovieStatus;
	originalTitle: string;
	parsedTitle: string;
	parsedYear: number | null;
	title: string;
	year: number | null;
	rating: number | null;
	imdbId: string | null;
	imdbUrl: string | null;
	wikiUrl: string | null;
	runtimeMinutes: number | null;
	contentRating: string | null;
	language: string | null;
	synopsis: string | null;
	genres: string[];
	directors: string[];
	cast: string[];
	sourceBadge: string;
	localFolderPath: string;
	matchKey: string;
	isMultiMovieFile: boolean;
	hasLocalFolderJpg: boolean;
	localFolderJpgPath: string | null;
	posterSourceUrl: string | null;
	trailerUrl: string | null;
	isMissing: boolean;
	watched?: boolean;
	watchedAt?: number | null;
	approvedAt: number | null;
	createdAt: number;
	updatedAt: number;
	files: Array<{
		fileName: string;
		filePath: string;
		extension: string;
		sizeBytes: number;
		partIndex: number;
		isMissing: boolean;
	}>;
}

export interface BackupProfileData {
	id?: string;
	name: string;
	avatarDataUrl: string | null;
	themeMode: ThemeMode;
	lightTheme: LightSubTheme;
	darkTheme: DarkSubTheme;
	sortBy: SortOption;
	viewMode: ViewMode;
	omdbApiKey?: string | null;
}

export interface BackupPayloadV1 {
	version: 1;
	exportedAt: string;
	folders: BackupFolderItem[];
	movies: BackupMovieItem[];
}

export interface BackupPayloadV2 {
	version: 2;
	exportedAt: string;
	profile: BackupProfileData;
	folders: BackupFolderItem[];
	movies: BackupMovieItem[];
}

export type BackupPayload = BackupPayloadV1 | BackupPayloadV2;

export async function exportLibraryBackup(profileId?: string): Promise<BackupPayloadV2> {
	await ensureDatabaseReady();
	const targetProfileId = profileId ?? (await getActiveProfileId());
	const profileRows = await db.select().from(profiles).where(eq(profiles.id, targetProfileId));
	const profileRow = profileRows[0];
	if (!profileRow) {
		throw new Error('Profile not found.');
	}

	const allFolders = await db.select().from(folders).where(eq(folders.profileId, targetProfileId));
	const allMovies = await db.select().from(movies).where(eq(movies.profileId, targetProfileId));

	const movieIds = allMovies.map((m) => m.id);
	const allFiles =
		movieIds.length > 0
			? await db.select().from(movieFiles).where(inArray(movieFiles.movieId, movieIds))
			: [];

	const filesByMovie = new Map<string, MovieFileRow[]>();
	for (const f of allFiles) {
		const list = filesByMovie.get(f.movieId) ?? [];
		list.push(f);
		filesByMovie.set(f.movieId, list);
	}

	return {
		version: 2,
		exportedAt: new Date().toISOString(),
		profile: {
			id: profileRow.id,
			name: profileRow.name,
			avatarDataUrl: profileRow.avatarDataUrl ?? null,
			themeMode: normalizeThemeMode(profileRow.themeMode),
			lightTheme: normalizeLightTheme(profileRow.lightTheme),
			darkTheme: normalizeDarkTheme(profileRow.darkTheme),
			sortBy: normalizeSortBy(profileRow.sortBy),
			viewMode: normalizeViewMode(profileRow.viewMode),
			omdbApiKey: profileRow.omdbApiKey ?? null
		},
		folders: allFolders.map((f) => ({
			id: f.id,
			name: f.name,
			path: f.path,
			enabled: f.enabled,
			lastScannedAt: f.lastScannedAt,
			createdAt: f.createdAt
		})),
		movies: allMovies.map((m) => ({
			id: m.id,
			folderId: m.folderId,
			status: m.status,
			originalTitle: m.originalTitle,
			parsedTitle: m.parsedTitle,
			parsedYear: m.parsedYear,
			title: m.title,
			year: m.year,
			rating: m.rating,
			imdbId: m.imdbId,
			imdbUrl: m.imdbUrl,
			wikiUrl: m.wikiUrl,
			runtimeMinutes: m.runtimeMinutes,
			contentRating: m.contentRating,
			language: m.language,
			synopsis: m.synopsis,
			genres: parseStringArray(m.genresJson),
			directors: parseStringArray(m.directorsJson),
			cast: parseStringArray(m.castJson),
			sourceBadge: m.sourceBadge,
			localFolderPath: m.localFolderPath,
			matchKey: m.matchKey,
			isMultiMovieFile: m.isMultiMovieFile,
			hasLocalFolderJpg: m.hasLocalFolderJpg,
			localFolderJpgPath: m.localFolderJpgPath,
			posterSourceUrl: m.posterSourceUrl,
			trailerUrl: m.trailerUrl,
			isMissing: m.isMissing,
			watched: m.watched,
			watchedAt: m.watchedAt,
			approvedAt: m.approvedAt,
			createdAt: m.createdAt,
			updatedAt: m.updatedAt,
			files: (filesByMovie.get(m.id) ?? []).map((f) => ({
				fileName: f.fileName,
				filePath: f.filePath,
				extension: f.extension,
				sizeBytes: f.sizeBytes,
				partIndex: f.partIndex,
				isMissing: f.isMissing
			}))
		}))
	};
}

export async function importLibraryBackup(
	payload: BackupPayload,
	options: { mode?: 'profile' | 'current'; targetProfileId?: string } = {}
): Promise<{
	foldersImported: number;
	moviesImported: number;
	profileId: string;
	profileName: string;
	profileSwitched: boolean;
}> {
	await ensureDatabaseReady();
	if (
		!payload ||
		(payload.version !== 1 && payload.version !== 2) ||
		!Array.isArray(payload.folders) ||
		!Array.isArray(payload.movies)
	) {
		throw new Error('Invalid backup JSON format.');
	}

	const mode = options.mode ?? (payload.version === 2 ? 'profile' : 'current');
	let targetProfileId = options.targetProfileId ?? (await getActiveProfileId());
	let profileSwitched = false;

	if (payload.version === 2 && payload.profile && mode === 'profile') {
		const p = payload.profile;
		const desiredName = (p.name ?? '').trim() || 'Restored Profile';
		const desiredId = p.id?.trim();

		const existingById = desiredId
			? await db.select().from(profiles).where(eq(profiles.id, desiredId))
			: [];
		const allExisting = existingById.length > 0 ? [] : await db.select().from(profiles);
		const existingByName = allExisting.find(
			(row) => row.name.toLowerCase() === desiredName.toLowerCase()
		);
		const matched = existingById[0] ?? existingByName;

		if (matched) {
			await updateProfile(matched.id, {
				name: desiredName,
				avatarDataUrl: sanitizeAvatarDataUrl(p.avatarDataUrl),
				themeMode: normalizeThemeMode(p.themeMode),
				lightTheme: normalizeLightTheme(p.lightTheme),
				darkTheme: normalizeDarkTheme(p.darkTheme),
				sortBy: normalizeSortBy(p.sortBy),
				viewMode: normalizeViewMode(p.viewMode),
				...(p.omdbApiKey !== undefined ? { omdbApiKey: p.omdbApiKey } : {})
			});
			targetProfileId = matched.id;
		} else {
			const created = await createProfile({
				id: desiredId,
				name: desiredName,
				avatarDataUrl: sanitizeAvatarDataUrl(p.avatarDataUrl),
				themeMode: normalizeThemeMode(p.themeMode),
				lightTheme: normalizeLightTheme(p.lightTheme),
				darkTheme: normalizeDarkTheme(p.darkTheme),
				sortBy: normalizeSortBy(p.sortBy),
				viewMode: normalizeViewMode(p.viewMode),
				omdbApiKey: p.omdbApiKey ?? null
			});
			targetProfileId = created.id;
		}

		await switchActiveProfile(targetProfileId);
		profileSwitched = true;
	}

	let foldersImported = 0;
	let moviesImported = 0;
	const folderIdMap = new Map<string, string>();

	for (const f of payload.folders) {
		const existingByPath = await db
			.select()
			.from(folders)
			.where(and(eq(folders.profileId, targetProfileId), eq(folders.path, f.path)));
		if (existingByPath[0]) {
			folderIdMap.set(f.id, existingByPath[0].id);
			await db
				.update(folders)
				.set({ name: f.name, enabled: f.enabled, lastScannedAt: f.lastScannedAt })
				.where(eq(folders.id, existingByPath[0].id));
		} else {
			const newFolderId = crypto.randomUUID();
			folderIdMap.set(f.id, newFolderId);
			await db.insert(folders).values({
				id: newFolderId,
				profileId: targetProfileId,
				name: f.name,
				path: f.path,
				enabled: f.enabled,
				lastScannedAt: f.lastScannedAt,
				createdAt: f.createdAt || Date.now()
			});
			foldersImported++;
		}
	}

	for (const m of payload.movies) {
		const mappedFolderId = folderIdMap.get(m.folderId);
		if (!mappedFolderId) continue;

		const existingByMatch = await db
			.select()
			.from(movies)
			.where(and(eq(movies.profileId, targetProfileId), eq(movies.matchKey, m.matchKey)));
		const now = Date.now();
		// Always generate fresh ID on cross-profile restore if ID collides in another profile
		let targetMovieId = existingByMatch[0]?.id;
		if (!targetMovieId) {
			const candidateId = m.id || crypto.randomUUID();
			const idCollision = await db
				.select({ id: movies.id })
				.from(movies)
				.where(eq(movies.id, candidateId));
			targetMovieId = idCollision[0] ? crypto.randomUUID() : candidateId;
		}

		const values = {
			profileId: targetProfileId,
			folderId: mappedFolderId,
			status: m.status,
			originalTitle: m.originalTitle,
			parsedTitle: m.parsedTitle,
			parsedYear: m.parsedYear,
			title: m.title,
			year: m.year,
			rating: m.rating,
			imdbId: m.imdbId,
			imdbUrl: m.imdbUrl,
			wikiUrl: m.wikiUrl,
			runtimeMinutes: m.runtimeMinutes,
			contentRating: m.contentRating,
			language: m.language,
			synopsis: m.synopsis,
			genresJson: JSON.stringify(normalizeGenres(m.genres)),
			directorsJson: JSON.stringify(m.directors ?? []),
			castJson: JSON.stringify(m.cast ?? []),
			sourceBadge: m.sourceBadge || 'Manual',
			localFolderPath: m.localFolderPath,
			matchKey: m.matchKey,
			isMultiMovieFile: Boolean(m.isMultiMovieFile),
			hasLocalFolderJpg: Boolean(m.hasLocalFolderJpg),
			localFolderJpgPath: m.localFolderJpgPath,
			posterSourceUrl: m.posterSourceUrl,
			trailerUrl: m.trailerUrl,
			isMissing: Boolean(m.isMissing),
			watched: Boolean(m.watched),
			watchedAt: m.watched ? (m.watchedAt ?? now) : null,
			approvedAt: m.approvedAt,
			updatedAt: now
		};

		if (existingByMatch[0]) {
			await db.update(movies).set(values).where(eq(movies.id, targetMovieId));
			await db.delete(movieFiles).where(eq(movieFiles.movieId, targetMovieId));
		} else {
			await db.insert(movies).values({
				id: targetMovieId,
				...values,
				enrichmentState: 'done',
				createdAt: m.createdAt || now
			});
		}

		for (const file of m.files ?? []) {
			await db.insert(movieFiles).values({
				movieId: targetMovieId,
				fileName: file.fileName,
				filePath: file.filePath,
				extension: file.extension,
				sizeBytes: file.sizeBytes,
				partIndex: file.partIndex ?? 0,
				isMissing: Boolean(file.isMissing),
				createdAt: now
			});
		}

		moviesImported++;
	}

	const profileRows = await db.select().from(profiles).where(eq(profiles.id, targetProfileId));
	const profileName = profileRows[0]?.name ?? 'Profile';

	return {
		foldersImported,
		moviesImported,
		profileId: targetProfileId,
		profileName,
		profileSwitched
	};
}

async function findFolderJpgInDir(dirPath: string): Promise<string | null> {
	try {
		const entries = await fs.readdir(dirPath, { withFileTypes: true });
		for (const entry of entries) {
			if (!entry.isDirectory() && entry.name.toLowerCase() === 'folder.jpg') {
				return path.join(dirPath, entry.name);
			}
		}
	} catch {
		// Ignore unreadable directory
	}
	return null;
}

function findBestMatchingFolderId(
	profileFolders: FolderRow[],
	targetDirPath: string,
	fallbackFolderId: string
): string {
	const resolvedTarget = path.resolve(targetDirPath).toLowerCase();
	let bestId = fallbackFolderId;
	let bestLen = -1;

	for (const f of profileFolders) {
		const resolvedFolder = path.resolve(f.path).toLowerCase();
		const sep = path.sep;
		const isMatch =
			resolvedTarget === resolvedFolder ||
			resolvedTarget.startsWith(
				resolvedFolder.endsWith(sep) ? resolvedFolder : `${resolvedFolder}${sep}`
			);
		if (isMatch && resolvedFolder.length > bestLen) {
			bestLen = resolvedFolder.length;
			bestId = f.id;
		}
	}
	return bestId;
}

export class RelocateMovieError extends Error {
	status: number;
	constructor(message: string, status = 400) {
		super(message);
		this.status = status;
	}
}

export async function relocateMovieToPath(movieId: string, rawPath: string): Promise<MovieDto> {
	await ensureDatabaseReady();
	const trimmed = rawPath.trim();
	if (!trimmed) {
		throw new RelocateMovieError('A folder or video file path is required.', 400);
	}

	const existingRows = await db.select().from(movies).where(eq(movies.id, movieId));
	const existing = existingRows[0];
	if (!existing) {
		throw new RelocateMovieError('Movie not found.', 404);
	}

	const resolved = path.resolve(trimmed);
	let stat: Awaited<ReturnType<typeof fs.stat>>;
	try {
		stat = await fs.stat(resolved);
	} catch {
		throw new RelocateMovieError(`Path does not exist or is unreadable: ${resolved}`, 400);
	}

	const profileFolders = await db
		.select()
		.from(folders)
		.where(eq(folders.profileId, existing.profileId));

	const now = Date.now();
	let localFolderPath: string;
	let matchKey: string;
	let isMultiMovieFile: boolean;
	let filesToSave: Array<{
		fileName: string;
		filePath: string;
		extension: string;
		sizeBytes: number;
		partIndex: number;
	}> = [];

	if (stat.isFile()) {
		const ext = path.extname(resolved).toLowerCase();
		if (!ALL_VIDEO_EXTENSIONS.has(ext)) {
			throw new RelocateMovieError(
				`Unsupported file type (${ext || 'unknown'}). Please choose a video file.`,
				400
			);
		}
		localFolderPath = path.dirname(resolved);
		const fileName = path.basename(resolved);
		filesToSave = [
			{
				fileName,
				filePath: resolved,
				extension: ext,
				sizeBytes: stat.size,
				partIndex: 0
			}
		];

		// Check if other non-junk video files exist in the same directory
		const dirEntries = await fs.readdir(localFolderPath, { withFileTypes: true }).catch(() => []);
		const otherVideos = dirEntries.filter((e) => {
			if (!e.isFile()) return false;
			const eExt = path.extname(e.name).toLowerCase();
			return ALL_VIDEO_EXTENSIONS.has(eExt) && !isJunkVideoFilename(e.name);
		});

		const dirMatchKey = path.resolve(localFolderPath).toLowerCase();
		const fileMatchKey = resolved.toLowerCase();
		if (otherVideos.length <= 1) {
			const collision = await db
				.select({ id: movies.id })
				.from(movies)
				.where(
					and(
						eq(movies.profileId, existing.profileId),
						eq(movies.matchKey, dirMatchKey),
						ne(movies.id, movieId)
					)
				);
			matchKey = collision[0] ? fileMatchKey : dirMatchKey;
			isMultiMovieFile = Boolean(collision[0]);
		} else {
			matchKey = fileMatchKey;
			isMultiMovieFile = true;
		}
	} else if (stat.isDirectory()) {
		localFolderPath = resolved;
		const dirEntries = await fs.readdir(resolved, { withFileTypes: true });
		const foundVideos: typeof filesToSave = [];

		for (const entry of dirEntries) {
			if (!entry.isFile()) continue;
			const ext = path.extname(entry.name).toLowerCase();
			if (!ALL_VIDEO_EXTENSIONS.has(ext) || isJunkVideoFilename(entry.name)) continue;
			const filePath = path.join(resolved, entry.name);
			try {
				const fStat = await fs.stat(filePath);
				foundVideos.push({
					fileName: entry.name,
					filePath,
					extension: ext,
					sizeBytes: fStat.size,
					partIndex: 0
				});
			} catch {
				// Skip unreadable file
			}
		}

		if (foundVideos.length === 0) {
			throw new RelocateMovieError(
				'No video files found inside this folder. Open a subfolder or select a video file directly.',
				400
			);
		}

		if (foundVideos.length > 1) {
			const partInfos = foundVideos.map((f) =>
				detectMultiPart(path.basename(f.fileName, f.extension))
			);
			const allAreParts = partInfos.every((p) => p.isPart);
			const firstBase = partInfos[0]?.baseName ?? '';
			const sameBase =
				allAreParts && firstBase.length > 0 && partInfos.every((p) => p.baseName === firstBase);
			if (!sameBase) {
				throw new RelocateMovieError(
					'Multiple distinct video files found in this folder. Click the specific video file you want to link.',
					400
				);
			}
			foundVideos.forEach((f, idx) => {
				f.partIndex = partInfos[idx].partNumber;
			});
			foundVideos.sort((a, b) => a.partIndex - b.partIndex || a.fileName.localeCompare(b.fileName));
		}

		filesToSave = foundVideos;
		matchKey = resolved.toLowerCase();
		isMultiMovieFile = false;
	} else {
		throw new RelocateMovieError('Selected path must be a folder or video file.', 400);
	}

	const keyCollision = await db
		.select({ id: movies.id, title: movies.title })
		.from(movies)
		.where(
			and(
				eq(movies.profileId, existing.profileId),
				eq(movies.matchKey, matchKey),
				ne(movies.id, movieId)
			)
		);
	if (keyCollision[0]) {
		throw new RelocateMovieError(
			`That location is already linked to "${keyCollision[0].title}" in this profile.`,
			409
		);
	}

	const folderJpgPath = isMultiMovieFile ? null : await findFolderJpgInDir(localFolderPath);
	const mappedFolderId = findBestMatchingFolderId(
		profileFolders,
		localFolderPath,
		existing.folderId
	);

	await db
		.update(movies)
		.set({
			folderId: mappedFolderId,
			localFolderPath,
			matchKey,
			isMultiMovieFile,
			hasLocalFolderJpg: folderJpgPath !== null,
			localFolderJpgPath: folderJpgPath,
			isMissing: false,
			updatedAt: now
		})
		.where(eq(movies.id, movieId));

	await db.delete(movieFiles).where(eq(movieFiles.movieId, movieId));
	for (const file of filesToSave) {
		await db.insert(movieFiles).values({
			movieId,
			fileName: file.fileName,
			filePath: file.filePath,
			extension: file.extension,
			sizeBytes: file.sizeBytes,
			partIndex: file.partIndex,
			isMissing: false,
			createdAt: now
		});
	}

	return (await getMovieDtoById(movieId, true))!;
}
