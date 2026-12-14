import { drizzle } from 'drizzle-orm/libsql';
import { createClient, type Client } from '@libsql/client';
import * as schema from './schema';
import { DATABASE_URL } from '$app/env/private';

if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');

const client = createClient({ url: DATABASE_URL });

export const db = drizzle(client, { schema });

let initPromise: Promise<void> | null = null;

async function getTableColumns(targetClient: Client, tableName: string): Promise<Set<string>> {
	const res = await targetClient.execute(`PRAGMA table_info(${tableName});`);
	const cols = new Set<string>();
	for (const row of res.rows) {
		const name = row.name;
		if (typeof name === 'string') cols.add(name);
	}
	return cols;
}

async function tableExists(targetClient: Client, tableName: string): Promise<boolean> {
	const res = await targetClient.execute({
		sql: `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?;`,
		args: [tableName]
	});
	return res.rows.length > 0;
}

async function ensureDefaultProfile(targetClient: Client): Promise<string> {
	const existing = await targetClient.execute(
		`SELECT id FROM profiles ORDER BY created_at ASC LIMIT 1;`
	);
	if (existing.rows.length > 0 && typeof existing.rows[0].id === 'string') {
		return existing.rows[0].id;
	}

	const now = Date.now();
	const defaultId = 'default';
	await targetClient.execute({
		sql: `
			INSERT INTO profiles (
				id, name, avatar_data_url, theme_mode, light_theme, dark_theme,
				sort_by, view_mode, omdb_api_key, created_at, updated_at
			) VALUES (?, ?, NULL, 'light', 'stone', 'obsidian', 'recent', 'grid', NULL, ?, ?);
		`,
		args: [defaultId, 'Default', now, now]
	});
	return defaultId;
}

export async function migrateDatabaseClient(targetClient: Client): Promise<void> {
	await targetClient.execute('PRAGMA foreign_keys = ON;');
	await targetClient.execute('PRAGMA journal_mode = WAL;');

	await targetClient.execute(`
		CREATE TABLE IF NOT EXISTS profiles (
			id TEXT PRIMARY KEY NOT NULL,
			name TEXT NOT NULL,
			avatar_data_url TEXT,
			theme_mode TEXT NOT NULL DEFAULT 'light',
			light_theme TEXT NOT NULL DEFAULT 'stone',
			dark_theme TEXT NOT NULL DEFAULT 'obsidian',
			sort_by TEXT NOT NULL DEFAULT 'recent',
			view_mode TEXT NOT NULL DEFAULT 'grid',
			omdb_api_key TEXT,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		);
	`);

	await targetClient.execute(`
		CREATE TABLE IF NOT EXISTS settings (
			key TEXT PRIMARY KEY NOT NULL,
			value TEXT NOT NULL
		);
	`);

	const defaultProfileId = await ensureDefaultProfile(targetClient);

	const hasFolders = await tableExists(targetClient, 'folders');
	const hasMovies = await tableExists(targetClient, 'movies');

	if (!hasFolders || !hasMovies) {
		await targetClient.execute(`
			CREATE TABLE IF NOT EXISTS folders (
				id TEXT PRIMARY KEY NOT NULL,
				profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
				name TEXT NOT NULL,
				path TEXT NOT NULL,
				enabled INTEGER NOT NULL DEFAULT 1,
				last_scanned_at INTEGER,
				created_at INTEGER NOT NULL
			);
		`);
		await targetClient.execute(`
			CREATE UNIQUE INDEX IF NOT EXISTS folders_profile_path_idx ON folders(profile_id, path);
		`);

		await targetClient.execute(`
			CREATE TABLE IF NOT EXISTS movies (
				id TEXT PRIMARY KEY NOT NULL,
				profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
				folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
				status TEXT NOT NULL DEFAULT 'pending',
				original_title TEXT NOT NULL,
				parsed_title TEXT NOT NULL,
				parsed_year INTEGER,
				title TEXT NOT NULL,
				year INTEGER,
				rating REAL,
				imdb_id TEXT,
				imdb_url TEXT,
				wiki_url TEXT,
				runtime_minutes INTEGER,
				content_rating TEXT,
				language TEXT,
				synopsis TEXT,
				genres_json TEXT NOT NULL DEFAULT '[]',
				directors_json TEXT NOT NULL DEFAULT '[]',
				cast_json TEXT NOT NULL DEFAULT '[]',
				source_badge TEXT NOT NULL DEFAULT 'Local',
				local_folder_path TEXT NOT NULL,
				match_key TEXT NOT NULL,
				is_multi_movie_file INTEGER NOT NULL DEFAULT 0,
				has_local_folder_jpg INTEGER NOT NULL DEFAULT 0,
				local_folder_jpg_path TEXT,
				cached_poster_file TEXT,
				cached_backdrop_file TEXT,
				poster_source_url TEXT,
				trailer_url TEXT,
				is_missing INTEGER NOT NULL DEFAULT 0,
				watched INTEGER NOT NULL DEFAULT 0,
				watched_at INTEGER,
				enrichment_state TEXT NOT NULL DEFAULT 'pending',
				enrichment_error TEXT,
				approved_at INTEGER,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);
		`);
		await targetClient.execute(`
			CREATE UNIQUE INDEX IF NOT EXISTS movies_profile_match_key_idx ON movies(profile_id, match_key);
		`);

		await targetClient.execute(`
			CREATE TABLE IF NOT EXISTS movie_files (
				id TEXT PRIMARY KEY NOT NULL,
				movie_id TEXT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
				file_name TEXT NOT NULL,
				file_path TEXT NOT NULL,
				extension TEXT NOT NULL,
				size_bytes INTEGER NOT NULL,
				part_index INTEGER NOT NULL DEFAULT 0,
				is_missing INTEGER NOT NULL DEFAULT 0,
				created_at INTEGER NOT NULL
			);
		`);
	} else {
		const folderCols = await getTableColumns(targetClient, 'folders');
		const movieCols = await getTableColumns(targetClient, 'movies');

		if (!folderCols.has('profile_id') || !movieCols.has('profile_id')) {
			// Migrate legacy single-library tables to multi-profile schema without losing data
			await targetClient.execute('PRAGMA foreign_keys = OFF;');
			try {
				await targetClient.execute(`
					CREATE TABLE folders_new (
						id TEXT PRIMARY KEY NOT NULL,
						profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
						name TEXT NOT NULL,
						path TEXT NOT NULL,
						enabled INTEGER NOT NULL DEFAULT 1,
						last_scanned_at INTEGER,
						created_at INTEGER NOT NULL
					);
				`);

				await targetClient.execute({
					sql: `
						INSERT INTO folders_new (id, profile_id, name, path, enabled, last_scanned_at, created_at)
						SELECT id, ?, name, path, enabled, last_scanned_at, created_at FROM folders;
					`,
					args: [defaultProfileId]
				});

				await targetClient.execute(`
					CREATE TABLE movies_new (
						id TEXT PRIMARY KEY NOT NULL,
						profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
						folder_id TEXT NOT NULL REFERENCES folders_new(id) ON DELETE CASCADE,
						status TEXT NOT NULL DEFAULT 'pending',
						original_title TEXT NOT NULL,
						parsed_title TEXT NOT NULL,
						parsed_year INTEGER,
						title TEXT NOT NULL,
						year INTEGER,
						rating REAL,
						imdb_id TEXT,
						imdb_url TEXT,
						wiki_url TEXT,
						runtime_minutes INTEGER,
						content_rating TEXT,
						language TEXT,
						synopsis TEXT,
						genres_json TEXT NOT NULL DEFAULT '[]',
						directors_json TEXT NOT NULL DEFAULT '[]',
						cast_json TEXT NOT NULL DEFAULT '[]',
						source_badge TEXT NOT NULL DEFAULT 'Local',
						local_folder_path TEXT NOT NULL,
						match_key TEXT NOT NULL,
						is_multi_movie_file INTEGER NOT NULL DEFAULT 0,
						has_local_folder_jpg INTEGER NOT NULL DEFAULT 0,
						local_folder_jpg_path TEXT,
						cached_poster_file TEXT,
						cached_backdrop_file TEXT,
						poster_source_url TEXT,
						trailer_url TEXT,
						is_missing INTEGER NOT NULL DEFAULT 0,
						watched INTEGER NOT NULL DEFAULT 0,
						watched_at INTEGER,
						enrichment_state TEXT NOT NULL DEFAULT 'pending',
						enrichment_error TEXT,
						approved_at INTEGER,
						created_at INTEGER NOT NULL,
						updated_at INTEGER NOT NULL
					);
				`);

				const hasWatched = movieCols.has('watched');
				const hasWatchedAt = movieCols.has('watched_at');

				await targetClient.execute({
					sql: `
						INSERT INTO movies_new (
							id, profile_id, folder_id, status, original_title, parsed_title, parsed_year,
							title, year, rating, imdb_id, imdb_url, wiki_url, runtime_minutes,
							content_rating, language, synopsis, genres_json, directors_json, cast_json,
							source_badge, local_folder_path, match_key, is_multi_movie_file,
							has_local_folder_jpg, local_folder_jpg_path, cached_poster_file,
							cached_backdrop_file, poster_source_url, trailer_url, is_missing,
							watched, watched_at, enrichment_state, enrichment_error,
							approved_at, created_at, updated_at
						)
						SELECT
							id, ?, folder_id, status, original_title, parsed_title, parsed_year,
							title, year, rating, imdb_id, imdb_url, wiki_url, runtime_minutes,
							content_rating, language, synopsis, genres_json, directors_json, cast_json,
							source_badge, local_folder_path, match_key, is_multi_movie_file,
							has_local_folder_jpg, local_folder_jpg_path, cached_poster_file,
							cached_backdrop_file, poster_source_url, trailer_url, is_missing,
							${hasWatched ? 'watched' : '0'}, ${hasWatchedAt ? 'watched_at' : 'NULL'},
							enrichment_state, enrichment_error, approved_at, created_at, updated_at
						FROM movies;
					`,
					args: [defaultProfileId]
				});

				await targetClient.execute(`
					CREATE TABLE movie_files_new (
						id TEXT PRIMARY KEY NOT NULL,
						movie_id TEXT NOT NULL REFERENCES movies_new(id) ON DELETE CASCADE,
						file_name TEXT NOT NULL,
						file_path TEXT NOT NULL,
						extension TEXT NOT NULL,
						size_bytes INTEGER NOT NULL,
						part_index INTEGER NOT NULL DEFAULT 0,
						is_missing INTEGER NOT NULL DEFAULT 0,
						created_at INTEGER NOT NULL
					);
				`);

				if (await tableExists(targetClient, 'movie_files')) {
					await targetClient.execute(`
						INSERT INTO movie_files_new (
							id, movie_id, file_name, file_path, extension, size_bytes, part_index, is_missing, created_at
						)
						SELECT id, movie_id, file_name, file_path, extension, size_bytes, part_index, is_missing, created_at
						FROM movie_files;
					`);
					await targetClient.execute('DROP TABLE movie_files;');
				}

				await targetClient.execute('DROP TABLE movies;');
				await targetClient.execute('DROP TABLE folders;');

				await targetClient.execute('ALTER TABLE folders_new RENAME TO folders;');
				await targetClient.execute('ALTER TABLE movies_new RENAME TO movies;');
				await targetClient.execute('ALTER TABLE movie_files_new RENAME TO movie_files;');

				await targetClient.execute(`
					CREATE UNIQUE INDEX IF NOT EXISTS folders_profile_path_idx ON folders(profile_id, path);
				`);
				await targetClient.execute(`
					CREATE UNIQUE INDEX IF NOT EXISTS movies_profile_match_key_idx ON movies(profile_id, match_key);
				`);
			} finally {
				await targetClient.execute('PRAGMA foreign_keys = ON;');
			}
		} else {
			if (!movieCols.has('watched')) {
				await targetClient.execute(
					`ALTER TABLE movies ADD COLUMN watched INTEGER NOT NULL DEFAULT 0;`
				);
			}
			if (!movieCols.has('watched_at')) {
				await targetClient.execute(`ALTER TABLE movies ADD COLUMN watched_at INTEGER;`);
			}
			await targetClient.execute(`
				CREATE UNIQUE INDEX IF NOT EXISTS folders_profile_path_idx ON folders(profile_id, path);
			`);
			await targetClient.execute(`
				CREATE UNIQUE INDEX IF NOT EXISTS movies_profile_match_key_idx ON movies(profile_id, match_key);
			`);
		}
	}

	// Ensure activeProfileId points to an existing profile
	const activeSetting = await targetClient.execute({
		sql: `SELECT value FROM settings WHERE key = 'activeProfileId' LIMIT 1;`,
		args: []
	});
	const activeVal =
		activeSetting.rows[0] && typeof activeSetting.rows[0].value === 'string'
			? activeSetting.rows[0].value
			: null;

	let validActive = false;
	if (activeVal) {
		const check = await targetClient.execute({
			sql: `SELECT id FROM profiles WHERE id = ? LIMIT 1;`,
			args: [activeVal]
		});
		validActive = check.rows.length > 0;
	}

	if (!validActive) {
		await targetClient.execute({
			sql: `
				INSERT INTO settings (key, value) VALUES ('activeProfileId', ?)
				ON CONFLICT(key) DO UPDATE SET value = excluded.value;
			`,
			args: [defaultProfileId]
		});
	}
}

export async function ensureDatabaseReady(): Promise<void> {
	if (!initPromise) {
		initPromise = migrateDatabaseClient(client).catch((err) => {
			initPromise = null;
			throw err;
		});
	}
	return initPromise;
}
