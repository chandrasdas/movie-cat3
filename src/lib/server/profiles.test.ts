import { createClient } from '@libsql/client';
import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ DATABASE_URL: 'file::memory:' }));

import { migrateDatabaseClient } from './db';
import { getProfileInitials } from '#lib/shared/types';

describe('getProfileInitials', () => {
	it('returns first letters of words or first two letters for single word', () => {
		expect(getProfileInitials('Palash Das')).toBe('PD');
		expect(getProfileInitials('Kids')).toBe('KI');
		expect(getProfileInitials('  John   Michael  Doe ')).toBe('JM');
		expect(getProfileInitials('')).toBe('P');
	});
});

describe('migrateDatabaseClient', () => {
	it('migrates legacy single-library schema without losing folders, movies, or files, and allows per-profile duplicates', async () => {
		const client = createClient({ url: ':memory:' });

		// Create legacy v1 schema
		await client.execute(`
			CREATE TABLE folders (
				id TEXT PRIMARY KEY NOT NULL,
				name TEXT NOT NULL,
				path TEXT NOT NULL UNIQUE,
				enabled INTEGER NOT NULL DEFAULT 1,
				last_scanned_at INTEGER,
				created_at INTEGER NOT NULL
			);
		`);
		await client.execute(`
			CREATE TABLE movies (
				id TEXT PRIMARY KEY NOT NULL,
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
				match_key TEXT NOT NULL UNIQUE,
				is_multi_movie_file INTEGER NOT NULL DEFAULT 0,
				has_local_folder_jpg INTEGER NOT NULL DEFAULT 0,
				local_folder_jpg_path TEXT,
				cached_poster_file TEXT,
				cached_backdrop_file TEXT,
				poster_source_url TEXT,
				trailer_url TEXT,
				is_missing INTEGER NOT NULL DEFAULT 0,
				enrichment_state TEXT NOT NULL DEFAULT 'pending',
				enrichment_error TEXT,
				approved_at INTEGER,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);
		`);
		await client.execute(`
			CREATE TABLE movie_files (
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

		await client.execute({
			sql: `INSERT INTO folders (id, name, path, enabled, created_at) VALUES (?, ?, ?, 1, 1000);`,
			args: ['f1', 'Movies', 'D:\\Movies']
		});
		await client.execute({
			sql: `
				INSERT INTO movies (
					id, folder_id, status, original_title, parsed_title, parsed_year,
					title, year, local_folder_path, match_key, created_at, updated_at
				) VALUES (?, ?, 'approved', 'Inception (2010)', 'Inception', 2010, 'Inception', 2010, 'D:\\Movies\\Inception (2010)', 'd:\\movies\\inception (2010)', 1000, 1000);
			`,
			args: ['m1', 'f1']
		});
		await client.execute({
			sql: `
				INSERT INTO movie_files (id, movie_id, file_name, file_path, extension, size_bytes, part_index, is_missing, created_at)
				VALUES (?, ?, 'Inception.mkv', 'D:\\Movies\\Inception (2010)\\Inception.mkv', '.mkv', 123456, 0, 0, 1000);
			`,
			args: ['mf1', 'm1']
		});

		// Run migration
		await migrateDatabaseClient(client);
		// Verify idempotency
		await migrateDatabaseClient(client);

		const folderRows = await client.execute(
			`SELECT profile_id, path FROM folders WHERE id = 'f1';`
		);
		expect(folderRows.rows[0]?.profile_id).toBe('default');
		expect(folderRows.rows[0]?.path).toBe('D:\\Movies');

		const movieRows = await client.execute(
			`SELECT profile_id, watched, title FROM movies WHERE id = 'm1';`
		);
		expect(movieRows.rows[0]?.profile_id).toBe('default');
		expect(movieRows.rows[0]?.watched).toBe(0);
		expect(movieRows.rows[0]?.title).toBe('Inception');

		const fileRows = await client.execute(`SELECT id FROM movie_files WHERE movie_id = 'm1';`);
		expect(fileRows.rows).toHaveLength(1);

		// Verify a second profile can add the same folder path and match_key
		await client.execute(`
			INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p2', 'Kids', 2000, 2000);
		`);
		await client.execute(`
			INSERT INTO folders (id, profile_id, name, path, enabled, created_at)
			VALUES ('f2', 'p2', 'Movies', 'D:\\Movies', 1, 2000);
		`);
		await client.execute(`
			INSERT INTO movies (
				id, profile_id, folder_id, status, original_title, parsed_title,
				title, local_folder_path, match_key, created_at, updated_at
			) VALUES ('m2', 'p2', 'f2', 'approved', 'Inception (2010)', 'Inception', 'Inception', 'D:\\Movies\\Inception (2010)', 'd:\\movies\\inception (2010)', 2000, 2000);
		`);

		const totalFolders = await client.execute(`SELECT COUNT(*) AS cnt FROM folders;`);
		expect(Number(totalFolders.rows[0]?.cnt)).toBe(2);

		client.close();
	});
});
