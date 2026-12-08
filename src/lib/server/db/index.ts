import { drizzle } from 'drizzle-orm/libsql';
import { createClient } from '@libsql/client';
import * as schema from './schema';
import { DATABASE_URL } from '$app/env/private';

if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');

const client = createClient({ url: DATABASE_URL });

export const db = drizzle(client, { schema });

let initialized = false;

export async function ensureDatabaseReady(): Promise<void> {
	if (initialized) return;
	initialized = true;

	await client.execute('PRAGMA foreign_keys = ON;');
	await client.execute('PRAGMA journal_mode = WAL;');

	await client.execute(`
		CREATE TABLE IF NOT EXISTS folders (
			id TEXT PRIMARY KEY NOT NULL,
			name TEXT NOT NULL,
			path TEXT NOT NULL UNIQUE,
			enabled INTEGER NOT NULL DEFAULT 1,
			last_scanned_at INTEGER,
			created_at INTEGER NOT NULL
		);
	`);

	await client.execute(`
		CREATE TABLE IF NOT EXISTS movies (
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

	await client.execute(`
		CREATE TABLE IF NOT EXISTS settings (
			key TEXT PRIMARY KEY NOT NULL,
			value TEXT NOT NULL
		);
	`);
}
