import fs from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { folders, movies } from '#lib/server/db/schema';
import { getCachedImagePath } from '#lib/server/cache';
import { isLocalhostEvent } from '#lib/server/security';

function getImageContentType(filePath: string): string {
	const ext = path.extname(filePath).toLowerCase();
	if (ext === '.png') return 'image/png';
	if (ext === '.webp') return 'image/webp';
	if (ext === '.gif') return 'image/gif';
	return 'image/jpeg';
}

export const GET: RequestHandler = async (event) => {
	const { movieId, type } = event.params;
	if (type !== 'poster' && type !== 'backdrop') {
		return new Response('Invalid media type', { status: 400 });
	}

	await ensureDatabaseReady();
	const rows = await db.select().from(movies).where(eq(movies.id, movieId));
	const movie = rows[0];
	if (!movie) {
		return new Response('Movie not found', { status: 404 });
	}

	const isHost = isLocalhostEvent(event);
	if (!isHost) {
		if (movie.status !== 'approved') {
			return new Response('Forbidden', { status: 403 });
		}
		const folderRows = await db.select().from(folders).where(eq(folders.id, movie.folderId));
		if (!folderRows[0]?.enabled) {
			return new Response('Not available', { status: 404 });
		}
	}

	let targetPath: string | null = null;
	if (movie.hasLocalFolderJpg && movie.localFolderJpgPath) {
		targetPath = movie.localFolderJpgPath;
	} else if (type === 'backdrop' && movie.cachedBackdropFile) {
		targetPath = getCachedImagePath('backdrop', movie.cachedBackdropFile);
	} else if (movie.cachedPosterFile) {
		targetPath = getCachedImagePath('poster', movie.cachedPosterFile);
	}

	if (!targetPath) {
		return new Response('Artwork not found', { status: 404 });
	}

	try {
		const data = await fs.readFile(targetPath);
		return new Response(data, {
			status: 200,
			headers: {
				'Content-Type': getImageContentType(targetPath),
				'Content-Length': String(data.length),
				'Cache-Control': 'public, max-age=86400'
			}
		});
	} catch {
		return new Response('Artwork file unreadable', { status: 404 });
	}
};
