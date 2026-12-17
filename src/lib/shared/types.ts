export type MovieStatus = 'pending' | 'queued' | 'approved';
export type EnrichmentState = 'pending' | 'done' | 'omdb_pending' | 'failed';
export type SortOption = 'recent' | 'year_desc' | 'year_asc' | 'title_asc' | 'rating_desc';
export type ViewMode = 'grid' | 'list';
export type ThemeMode = 'light' | 'dark';
export type LightSubTheme = 'stone' | 'mist' | 'rose' | 'lavender';
export type DarkSubTheme = 'obsidian' | 'nordic' | 'crimson' | 'midnight';

export interface ProfileDto {
	id: string;
	name: string;
	avatarDataUrl: string | null;
	themeMode: ThemeMode;
	lightTheme: LightSubTheme;
	darkTheme: DarkSubTheme;
	sortBy: SortOption;
	viewMode: ViewMode;
	omdbApiKeyConfigured: boolean;
	movieCount: number;
	folderCount: number;
	createdAt: number;
	updatedAt: number;
}

export function getProfileInitials(name: string): string {
	const cleaned = name.trim();
	if (!cleaned) return 'P';
	const words = cleaned.split(/\s+/).filter(Boolean);
	if (words.length >= 2) {
		return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
	}
	return cleaned.slice(0, 2).toUpperCase();
}

export interface MovieFileDto {
	id: string;
	movieId: string;
	fileName: string;
	extension: string;
	sizeBytes: number;
	partIndex: number;
	isMissing: boolean;
	isNativeBrowserPlayable: boolean;
}

export interface MovieDto {
	id: string;
	folderId: string;
	folderName?: string;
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
	/** Only populated on localhost; omitted/null for remote LAN clients */
	localFolderPath: string | null;
	isMultiMovieFile: boolean;
	hasLocalFolderJpg: boolean;
	hasPoster: boolean;
	hasBackdrop: boolean;
	posterUrl: string | null;
	backdropUrl: string | null;
	trailerUrl: string | null;
	isMissing: boolean;
	watched: boolean;
	watchedAt: number | null;
	enrichmentState: EnrichmentState;
	enrichmentError: string | null;
	approvedAt: number | null;
	createdAt: number;
	updatedAt: number;
	files: MovieFileDto[];
}

export interface FolderDto {
	id: string;
	name: string;
	path: string;
	enabled: boolean;
	lastScannedAt: number | null;
	createdAt: number;
	approvedCount: number;
	pendingCount: number;
	queuedCount: number;
}

export interface ScanLogEntry {
	id: string;
	timestamp: number;
	level: 'info' | 'success' | 'warn' | 'error';
	message: string;
}

export interface ScanProgressState {
	seq?: number;
	isScanning: boolean;
	isEnriching: boolean;
	totalDiscovered: number;
	processedCount: number;
	percent: number;
	currentItem: string;
	phase: 'idle' | 'scanning' | 'enriching' | 'complete' | 'error';
	summary: {
		foldersScanned: number;
		discoveredMovies: number;
		newPending: number;
		updatedExisting: number;
		relinkedCount: number;
		missingFlagged: number;
		enrichedCount: number;
	};
	enrichmentTotal: number;
	enrichmentProcessed: number;
	logs: ScanLogEntry[];
	omdbRateLimited: boolean;
	omdbRateLimitedMessage: string | null;
}

export interface SearchMatchResult {
	source: 'OMDb' | 'Wikipedia' | 'iTunes';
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
	posterUrl: string | null;
	trailerUrl: string | null;
}

export interface SettingsDto {
	omdbApiKeyConfigured: boolean;
	omdbApiKeyMasked: string;
	omdbRateLimited: boolean;
	omdbRateLimitedMessage: string | null;
	missingRatingsCount: number;
}

export const NATIVE_VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.webm']);
export const EXTERNAL_LIKELY_EXTENSIONS = new Set(['.mkv', '.avi', '.wmv', '.flv', '.mov']);
export const ALL_VIDEO_EXTENSIONS = new Set([
	'.mkv',
	'.mp4',
	'.avi',
	'.mov',
	'.wmv',
	'.m4v',
	'.webm',
	'.flv'
]);

export function isNativePlayableExtension(ext: string): boolean {
	return NATIVE_VIDEO_EXTENSIONS.has(ext.toLowerCase());
}

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
	const value = bytes / Math.pow(1024, idx);
	return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(2)} ${units[idx]}`;
}

export function formatRuntime(minutes: number | null | undefined): string {
	if (!minutes || minutes <= 0) return '';
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	if (h === 0) return `${m}m`;
	if (m === 0) return `${h}h`;
	return `${h}h ${m}m`;
}

export function truncateSynopsis(text: string | null | undefined, maxChars = 180): string {
	if (!text) return '';
	const normalized = text.replace(/\s+/g, ' ').trim();
	if (normalized.length <= maxChars) return normalized;
	const slice = normalized.slice(0, maxChars);
	const lastSpace = slice.lastIndexOf(' ');
	const cut = lastSpace > Math.floor(maxChars * 0.6) ? slice.slice(0, lastSpace) : slice;
	return `${cut.replace(/[,:;.\s-]+$/, '')}...`;
}
