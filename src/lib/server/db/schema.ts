import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const folders = sqliteTable('folders', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	name: text('name').notNull(),
	path: text('path').notNull().unique(),
	enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
	lastScannedAt: integer('last_scanned_at'),
	createdAt: integer('created_at')
		.notNull()
		.$defaultFn(() => Date.now())
});

export const movies = sqliteTable('movies', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	folderId: text('folder_id')
		.notNull()
		.references(() => folders.id, { onDelete: 'cascade' }),
	status: text('status').$type<'pending' | 'queued' | 'approved'>().notNull().default('pending'),
	originalTitle: text('original_title').notNull(),
	parsedTitle: text('parsed_title').notNull(),
	parsedYear: integer('parsed_year'),
	title: text('title').notNull(),
	year: integer('year'),
	rating: real('rating'),
	imdbId: text('imdb_id'),
	imdbUrl: text('imdb_url'),
	wikiUrl: text('wiki_url'),
	runtimeMinutes: integer('runtime_minutes'),
	contentRating: text('content_rating'),
	language: text('language'),
	synopsis: text('synopsis'),
	genresJson: text('genres_json').notNull().default('[]'),
	directorsJson: text('directors_json').notNull().default('[]'),
	castJson: text('cast_json').notNull().default('[]'),
	sourceBadge: text('source_badge').notNull().default('Local'),
	localFolderPath: text('local_folder_path').notNull(),
	matchKey: text('match_key').notNull().unique(),
	isMultiMovieFile: integer('is_multi_movie_file', { mode: 'boolean' }).notNull().default(false),
	hasLocalFolderJpg: integer('has_local_folder_jpg', { mode: 'boolean' }).notNull().default(false),
	localFolderJpgPath: text('local_folder_jpg_path'),
	cachedPosterFile: text('cached_poster_file'),
	cachedBackdropFile: text('cached_backdrop_file'),
	posterSourceUrl: text('poster_source_url'),
	trailerUrl: text('trailer_url'),
	isMissing: integer('is_missing', { mode: 'boolean' }).notNull().default(false),
	enrichmentState: text('enrichment_state')
		.$type<'pending' | 'done' | 'omdb_pending' | 'failed'>()
		.notNull()
		.default('pending'),
	enrichmentError: text('enrichment_error'),
	approvedAt: integer('approved_at'),
	createdAt: integer('created_at')
		.notNull()
		.$defaultFn(() => Date.now()),
	updatedAt: integer('updated_at')
		.notNull()
		.$defaultFn(() => Date.now())
});

export const movieFiles = sqliteTable('movie_files', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	movieId: text('movie_id')
		.notNull()
		.references(() => movies.id, { onDelete: 'cascade' }),
	fileName: text('file_name').notNull(),
	filePath: text('file_path').notNull(),
	extension: text('extension').notNull(),
	sizeBytes: integer('size_bytes').notNull(),
	partIndex: integer('part_index').notNull().default(0),
	isMissing: integer('is_missing', { mode: 'boolean' }).notNull().default(false),
	createdAt: integer('created_at')
		.notNull()
		.$defaultFn(() => Date.now())
});

export const settings = sqliteTable('settings', {
	key: text('key').primaryKey(),
	value: text('value').notNull()
});

export type FolderRow = typeof folders.$inferSelect;
export type MovieRow = typeof movies.$inferSelect;
export type MovieFileRow = typeof movieFiles.$inferSelect;
