import { eq } from 'drizzle-orm';
import { db, ensureDatabaseReady } from './db';
import { folders, movies, profiles, settings, type ProfileRow } from './db/schema';
import { deleteCachedImages } from './cache';
import type {
	DarkSubTheme,
	LightSubTheme,
	ProfileDto,
	SortOption,
	ThemeMode,
	ViewMode
} from '#lib/shared/types';

export function normalizeThemeMode(value: unknown): ThemeMode {
	return value === 'dark' ? 'dark' : 'light';
}

export function normalizeLightTheme(value: unknown): LightSubTheme {
	return value === 'mist' || value === 'rose' || value === 'lavender' ? value : 'stone';
}

export function normalizeDarkTheme(value: unknown): DarkSubTheme {
	return value === 'nordic' || value === 'crimson' || value === 'midnight' ? value : 'obsidian';
}

export function normalizeSortBy(value: unknown): SortOption {
	if (
		value === 'recent' ||
		value === 'year_desc' ||
		value === 'year_asc' ||
		value === 'title_asc' ||
		value === 'rating_desc'
	) {
		return value;
	}
	return 'recent';
}

export function normalizeViewMode(value: unknown): ViewMode {
	return value === 'list' ? 'list' : 'grid';
}

export function sanitizeAvatarDataUrl(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	// Allow data URLs for PNG/JPEG/WEBP/GIF up to ~500 KB
	if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
		if (trimmed.length <= 700_000) return trimmed;
	}
	return null;
}

export async function getActiveProfileId(): Promise<string> {
	await ensureDatabaseReady();
	const rows = await db.select().from(settings).where(eq(settings.key, 'activeProfileId'));
	const configuredId = rows[0]?.value;
	if (configuredId) {
		const check = await db
			.select({ id: profiles.id })
			.from(profiles)
			.where(eq(profiles.id, configuredId));
		if (check[0]) return check[0].id;
	}

	const allProfiles = await db.select().from(profiles);
	if (allProfiles[0]) {
		await db
			.insert(settings)
			.values({ key: 'activeProfileId', value: allProfiles[0].id })
			.onConflictDoUpdate({ target: settings.key, set: { value: allProfiles[0].id } });
		return allProfiles[0].id;
	}

	const now = Date.now();
	const fallbackId = 'default';
	await db.insert(profiles).values({
		id: fallbackId,
		name: 'Default',
		themeMode: 'light',
		lightTheme: 'stone',
		darkTheme: 'obsidian',
		sortBy: 'recent',
		viewMode: 'grid',
		createdAt: now,
		updatedAt: now
	});
	await db
		.insert(settings)
		.values({ key: 'activeProfileId', value: fallbackId })
		.onConflictDoUpdate({ target: settings.key, set: { value: fallbackId } });
	return fallbackId;
}

function mapProfileRow(
	row: ProfileRow,
	movieCount: number,
	folderCount: number,
	globalOmdbKey: string
): ProfileDto {
	const hasKey = Boolean((row.omdbApiKey && row.omdbApiKey.trim()) || globalOmdbKey.trim());
	return {
		id: row.id,
		name: row.name,
		avatarDataUrl: row.avatarDataUrl ?? null,
		themeMode: normalizeThemeMode(row.themeMode),
		lightTheme: normalizeLightTheme(row.lightTheme),
		darkTheme: normalizeDarkTheme(row.darkTheme),
		sortBy: normalizeSortBy(row.sortBy),
		viewMode: normalizeViewMode(row.viewMode),
		omdbApiKeyConfigured: hasKey,
		movieCount,
		folderCount,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt
	};
}

export async function listProfiles(): Promise<{
	profiles: ProfileDto[];
	activeProfileId: string;
}> {
	const activeProfileId = await getActiveProfileId();
	const [allProfiles, allFolders, allMovies, globalKeyRows] = await Promise.all([
		db.select().from(profiles),
		db.select({ id: folders.id, profileId: folders.profileId }).from(folders),
		db.select({ id: movies.id, profileId: movies.profileId, status: movies.status }).from(movies),
		db.select().from(settings).where(eq(settings.key, 'omdbApiKey'))
	]);

	const globalKey = globalKeyRows[0]?.value ?? '';
	const folderCounts = new Map<string, number>();
	for (const f of allFolders) {
		folderCounts.set(f.profileId, (folderCounts.get(f.profileId) ?? 0) + 1);
	}

	const movieCounts = new Map<string, number>();
	for (const m of allMovies) {
		if (m.status === 'approved') {
			movieCounts.set(m.profileId, (movieCounts.get(m.profileId) ?? 0) + 1);
		}
	}

	const sorted = allProfiles
		.slice()
		.sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name))
		.map((p) =>
			mapProfileRow(p, movieCounts.get(p.id) ?? 0, folderCounts.get(p.id) ?? 0, globalKey)
		);

	return { profiles: sorted, activeProfileId };
}

export async function getActiveProfile(): Promise<ProfileDto> {
	const { profiles: list, activeProfileId } = await listProfiles();
	return list.find((p) => p.id === activeProfileId) ?? list[0];
}

export async function getProfileDtoById(profileId: string): Promise<ProfileDto | null> {
	const { profiles: list } = await listProfiles();
	return list.find((p) => p.id === profileId) ?? null;
}

export async function createProfile(input: {
	id?: string;
	name: string;
	avatarDataUrl?: string | null;
	themeMode?: ThemeMode;
	lightTheme?: LightSubTheme;
	darkTheme?: DarkSubTheme;
	sortBy?: SortOption;
	viewMode?: ViewMode;
	omdbApiKey?: string | null;
}): Promise<ProfileDto> {
	await ensureDatabaseReady();
	const trimmedName = input.name.trim();
	if (!trimmedName) {
		throw new Error('Profile name is required.');
	}

	const now = Date.now();
	const id = input.id?.trim() || crypto.randomUUID();
	await db.insert(profiles).values({
		id,
		name: trimmedName.slice(0, 60),
		avatarDataUrl: sanitizeAvatarDataUrl(input.avatarDataUrl),
		themeMode: normalizeThemeMode(input.themeMode),
		lightTheme: normalizeLightTheme(input.lightTheme),
		darkTheme: normalizeDarkTheme(input.darkTheme),
		sortBy: normalizeSortBy(input.sortBy),
		viewMode: normalizeViewMode(input.viewMode),
		omdbApiKey:
			typeof input.omdbApiKey === 'string' && input.omdbApiKey.trim()
				? input.omdbApiKey.trim()
				: null,
		createdAt: now,
		updatedAt: now
	});

	return (await getProfileDtoById(id))!;
}

export async function updateProfile(
	profileId: string,
	patch: {
		name?: string;
		avatarDataUrl?: string | null;
		themeMode?: ThemeMode;
		lightTheme?: LightSubTheme;
		darkTheme?: DarkSubTheme;
		sortBy?: SortOption;
		viewMode?: ViewMode;
		omdbApiKey?: string | null;
	}
): Promise<ProfileDto | null> {
	await ensureDatabaseReady();
	const existing = await db.select().from(profiles).where(eq(profiles.id, profileId));
	if (!existing[0]) return null;

	const updates: Partial<typeof profiles.$inferInsert> = {
		updatedAt: Date.now()
	};

	if (typeof patch.name === 'string') {
		const trimmed = patch.name.trim();
		if (!trimmed) throw new Error('Profile name cannot be empty.');
		updates.name = trimmed.slice(0, 60);
	}
	if (patch.avatarDataUrl !== undefined) {
		updates.avatarDataUrl = sanitizeAvatarDataUrl(patch.avatarDataUrl);
	}
	if (patch.themeMode !== undefined) {
		updates.themeMode = normalizeThemeMode(patch.themeMode);
	}
	if (patch.lightTheme !== undefined) {
		updates.lightTheme = normalizeLightTheme(patch.lightTheme);
	}
	if (patch.darkTheme !== undefined) {
		updates.darkTheme = normalizeDarkTheme(patch.darkTheme);
	}
	if (patch.sortBy !== undefined) {
		updates.sortBy = normalizeSortBy(patch.sortBy);
	}
	if (patch.viewMode !== undefined) {
		updates.viewMode = normalizeViewMode(patch.viewMode);
	}
	if (patch.omdbApiKey !== undefined) {
		updates.omdbApiKey =
			typeof patch.omdbApiKey === 'string' && patch.omdbApiKey.trim()
				? patch.omdbApiKey.trim()
				: null;
	}

	await db.update(profiles).set(updates).where(eq(profiles.id, profileId));
	return getProfileDtoById(profileId);
}

export async function switchActiveProfile(profileId: string): Promise<ProfileDto | null> {
	await ensureDatabaseReady();
	const rows = await db.select().from(profiles).where(eq(profiles.id, profileId));
	if (!rows[0]) return null;

	await db
		.insert(settings)
		.values({ key: 'activeProfileId', value: profileId })
		.onConflictDoUpdate({ target: settings.key, set: { value: profileId } });

	return getProfileDtoById(profileId);
}

export async function deleteProfile(profileId: string): Promise<{
	deleted: boolean;
	reason?: string;
	nextActiveProfileId?: string;
}> {
	await ensureDatabaseReady();
	const all = await db.select().from(profiles);
	if (all.length <= 1) {
		return { deleted: false, reason: 'Cannot delete the last remaining profile.' };
	}

	const target = all.find((p) => p.id === profileId);
	if (!target) {
		return { deleted: false, reason: 'Profile not found.' };
	}

	const profileMovies = await db.select().from(movies).where(eq(movies.profileId, profileId));
	await Promise.all(
		profileMovies.map((m) => deleteCachedImages(m.cachedPosterFile, m.cachedBackdropFile))
	);

	await db.delete(profiles).where(eq(profiles.id, profileId));

	const currentActiveId = await getActiveProfileId();
	if (currentActiveId === profileId) {
		const remaining = await db.select().from(profiles);
		const nextId = remaining[0].id;
		await switchActiveProfile(nextId);
		return { deleted: true, nextActiveProfileId: nextId };
	}

	return { deleted: true, nextActiveProfileId: currentActiveId };
}
