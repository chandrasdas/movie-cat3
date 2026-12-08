import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { movieFiles, movies } from '#lib/server/db/schema';
import { forbidIfRemote } from '#lib/server/security';

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	await ensureDatabaseReady();

	const { movieId } = event.params;
	const rows = await db.select().from(movies).where(eq(movies.id, movieId));
	const movie = rows[0];
	if (!movie) {
		return json({ message: 'Movie not found' }, { status: 404 });
	}

	const files = await db.select().from(movieFiles).where(eq(movieFiles.movieId, movieId));
	const primaryFile = files[0]?.filePath;

	if (process.platform === 'win32') {
		if (primaryFile) {
			try {
				await fs.access(primaryFile);
				execFile('explorer.exe', [`/select,${primaryFile}`]);
				return json({ ok: true });
			} catch {
				// Fallback to opening folder
			}
		}
		execFile('explorer.exe', [movie.localFolderPath]);
		return json({ ok: true });
	}

	if (process.platform === 'darwin') {
		execFile('open', [
			primaryFile ? '-R' : movie.localFolderPath,
			...(primaryFile ? [primaryFile] : [])
		]);
		return json({ ok: true });
	}

	execFile('xdg-open', [movie.localFolderPath]);
	return json({ ok: true });
};
