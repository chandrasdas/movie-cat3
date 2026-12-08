import { eq, inArray } from 'drizzle-orm';
import { db, ensureDatabaseReady } from './db';
import {
	folders,
	movieFiles,
	movies,
	type FolderRow,
	type MovieFileRow,
	type MovieRow
} from './db/schema';
import {
	isNativePlayableExtension,
	type FolderDto,
	type MovieDto,
	type MovieStatus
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
	}
): Promise<MovieDto[]> {
	await ensureDatabaseReady();

	const allFolders = await db.select().from(folders);
	const folderMap = new Map<string, FolderRow>(allFolders.map((f) => [f.id, f]));

	const movieRows = await db.select().from(movies).where(inArray(movies.status, statuses));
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

export async function getFoldersWithCounts(): Promise<FolderDto[]> {
	await ensureDatabaseReady();
	const allFolders = await db.select().from(folders);
	const allMovies = await db.select().from(movies);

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

export interface BackupPayload {
	version: 1;
	exportedAt: string;
	folders: Array<{
		id: string;
		name: string;
		path: string;
		enabled: boolean;
		lastScannedAt: number | null;
		createdAt: number;
	}>;
	movies: Array<{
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
	}>;
}

export async function exportLibraryBackup(): Promise<BackupPayload> {
	await ensureDatabaseReady();
	const allFolders = await db.select().from(folders);
	const allMovies = await db.select().from(movies);
	const allFiles = await db.select().from(movieFiles);

	const filesByMovie = new Map<string, MovieFileRow[]>();
	for (const f of allFiles) {
		const list = filesByMovie.get(f.movieId) ?? [];
		list.push(f);
		filesByMovie.set(f.movieId, list);
	}

	return {
		version: 1,
		exportedAt: new Date().toISOString(),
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

export async function importLibraryBackup(payload: BackupPayload): Promise<{
	foldersImported: number;
	moviesImported: number;
}> {
	await ensureDatabaseReady();
	if (
		!payload ||
		payload.version !== 1 ||
		!Array.isArray(payload.folders) ||
		!Array.isArray(payload.movies)
	) {
		throw new Error('Invalid backup JSON format.');
	}

	let foldersImported = 0;
	let moviesImported = 0;
	const folderIdMap = new Map<string, string>();

	for (const f of payload.folders) {
		const existingByPath = await db.select().from(folders).where(eq(folders.path, f.path));
		if (existingByPath[0]) {
			folderIdMap.set(f.id, existingByPath[0].id);
			await db
				.update(folders)
				.set({ name: f.name, enabled: f.enabled, lastScannedAt: f.lastScannedAt })
				.where(eq(folders.id, existingByPath[0].id));
		} else {
			const newFolderId = f.id || crypto.randomUUID();
			folderIdMap.set(f.id, newFolderId);
			await db.insert(folders).values({
				id: newFolderId,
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

		const existingByMatch = await db.select().from(movies).where(eq(movies.matchKey, m.matchKey));
		const now = Date.now();
		const targetMovieId = existingByMatch[0]?.id ?? m.id ?? crypto.randomUUID();

		const values = {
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

	return { foldersImported, moviesImported };
}
