import { eq } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { movies } from '#lib/server/db/schema';
import { deleteCachedImages, downloadAndCacheImage } from '#lib/server/cache';
import { getMovieDtoById, relocateMovieToPath, RelocateMovieError } from '#lib/server/movies';
import { forbidIfRemote } from '#lib/server/security';
import { normalizeGenres } from '#lib/shared/genres';
import type { MovieStatus, SearchMatchResult } from '#lib/shared/types';

export const PATCH: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	await ensureDatabaseReady();

	const { movieId } = event.params;
	const existingRows = await db.select().from(movies).where(eq(movies.id, movieId));
	const existing = existingRows[0];
	if (!existing) {
		return json({ message: 'Movie not found' }, { status: 404 });
	}

	const body = (await event.request.json().catch(() => ({}))) as {
		status?: MovieStatus;
		watched?: boolean;
		relocatePath?: string;
		linkMatch?: SearchMatchResult;
		manualEdit?: {
			title?: string;
			year?: number | null;
			rating?: number | null;
			runtimeMinutes?: number | null;
			contentRating?: string | null;
			language?: string | null;
			imdbId?: string | null;
			imdbUrl?: string | null;
			wikiUrl?: string | null;
			trailerUrl?: string | null;
			synopsis?: string | null;
			genres?: string[] | string;
			directors?: string[] | string;
			cast?: string[] | string;
			posterUrl?: string | null;
			backdropUrl?: string | null;
			preferLocalFolderJpg?: boolean;
		};
	};

	if (typeof body.relocatePath === 'string') {
		try {
			const dto = await relocateMovieToPath(movieId, body.relocatePath);
			return json({ movie: dto });
		} catch (err) {
			if (err instanceof RelocateMovieError) {
				return json({ message: err.message }, { status: err.status });
			}
			return json(
				{ message: err instanceof Error ? err.message : 'Could not relocate movie.' },
				{ status: 400 }
			);
		}
	}

	const now = Date.now();
	const updates: Partial<typeof movies.$inferInsert> = {
		updatedAt: now
	};

	if (body.status && ['pending', 'queued', 'approved'].includes(body.status)) {
		updates.status = body.status;
		if (body.status === 'approved' && !existing.approvedAt) {
			updates.approvedAt = now;
		}
	}

	if (typeof body.watched === 'boolean') {
		updates.watched = body.watched;
		updates.watchedAt = body.watched ? now : null;
	}

	if (body.linkMatch) {
		const m = body.linkMatch;
		updates.title = m.title || existing.title;
		updates.year = m.year ?? existing.year;
		updates.rating = m.rating;
		updates.imdbId = m.imdbId;
		updates.imdbUrl = m.imdbUrl;
		updates.wikiUrl = m.wikiUrl ?? existing.wikiUrl;
		updates.runtimeMinutes = m.runtimeMinutes ?? existing.runtimeMinutes;
		updates.contentRating = m.contentRating ?? existing.contentRating;
		updates.language = m.language ?? existing.language;
		updates.synopsis = m.synopsis ?? existing.synopsis;
		updates.genresJson = JSON.stringify(normalizeGenres(m.genres));
		updates.directorsJson = JSON.stringify(m.directors ?? []);
		updates.castJson = JSON.stringify(m.cast ?? []);
		updates.trailerUrl = m.trailerUrl ?? existing.trailerUrl;
		updates.sourceBadge = m.source;
		updates.enrichmentState = 'done';
		updates.enrichmentError = null;

		if (!existing.hasLocalFolderJpg && m.posterUrl) {
			const cached = await downloadAndCacheImage(m.posterUrl, movieId, 'poster');
			if (cached) {
				updates.cachedPosterFile = cached;
				updates.posterSourceUrl = m.posterUrl;
			}
		}
	}

	if (body.manualEdit) {
		const e = body.manualEdit;
		if (typeof e.title === 'string' && e.title.trim()) updates.title = e.title.trim();
		if (e.year !== undefined) updates.year = e.year;
		if (e.rating !== undefined) updates.rating = e.rating;
		if (e.runtimeMinutes !== undefined) updates.runtimeMinutes = e.runtimeMinutes;
		if (e.contentRating !== undefined) updates.contentRating = e.contentRating?.trim() || null;
		if (e.language !== undefined) updates.language = e.language?.trim() || null;
		if (e.imdbId !== undefined) updates.imdbId = e.imdbId?.trim() || null;
		if (e.imdbUrl !== undefined) {
			updates.imdbUrl = e.imdbUrl?.trim() || null;
		} else if (e.imdbId && e.imdbId.trim()) {
			updates.imdbUrl = `https://www.imdb.com/title/${e.imdbId.trim()}/`;
		}
		if (e.wikiUrl !== undefined) updates.wikiUrl = e.wikiUrl?.trim() || null;
		if (e.trailerUrl !== undefined) updates.trailerUrl = e.trailerUrl?.trim() || null;
		if (e.synopsis !== undefined) updates.synopsis = e.synopsis?.trim() || null;

		if (e.genres !== undefined) {
			updates.genresJson = JSON.stringify(normalizeGenres(e.genres));
		}
		if (e.directors !== undefined) {
			const list = Array.isArray(e.directors)
				? e.directors
				: e.directors
						.split(',')
						.map((s) => s.trim())
						.filter(Boolean);
			updates.directorsJson = JSON.stringify(list);
		}
		if (e.cast !== undefined) {
			const list = Array.isArray(e.cast)
				? e.cast
				: e.cast
						.split(',')
						.map((s) => s.trim())
						.filter(Boolean);
			updates.castJson = JSON.stringify(list);
		}

		if (e.preferLocalFolderJpg && existing.localFolderJpgPath) {
			updates.hasLocalFolderJpg = true;
		} else {
			if (e.posterUrl && /^https?:\/\//i.test(e.posterUrl.trim())) {
				const cached = await downloadAndCacheImage(e.posterUrl.trim(), movieId, 'poster');
				if (cached) {
					updates.cachedPosterFile = cached;
					updates.posterSourceUrl = e.posterUrl.trim();
					updates.hasLocalFolderJpg = false;
				}
			}
			if (e.backdropUrl && /^https?:\/\//i.test(e.backdropUrl.trim())) {
				const cached = await downloadAndCacheImage(e.backdropUrl.trim(), movieId, 'backdrop');
				if (cached) {
					updates.cachedBackdropFile = cached;
					updates.hasLocalFolderJpg = false;
				}
			}
		}

		updates.sourceBadge = 'Manual';
		updates.enrichmentState = 'done';
	}

	await db.update(movies).set(updates).where(eq(movies.id, movieId));
	const dto = await getMovieDtoById(movieId, true);
	return json({ movie: dto });
};

export const DELETE: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	await ensureDatabaseReady();

	const { movieId } = event.params;
	const rows = await db.select().from(movies).where(eq(movies.id, movieId));
	const movie = rows[0];
	if (!movie) {
		return json({ message: 'Movie not found' }, { status: 404 });
	}

	await deleteCachedImages(movie.cachedPosterFile, movie.cachedBackdropFile);
	await db.delete(movies).where(eq(movies.id, movieId));

	return json({ deleted: true, movieId });
};
