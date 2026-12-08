import { eq } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { folders, movies } from '#lib/server/db/schema';
import { deleteCachedImages } from '#lib/server/cache';
import { getFoldersWithCounts } from '#lib/server/movies';
import { forbidIfRemote } from '#lib/server/security';

export const PATCH: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	await ensureDatabaseReady();

	const { folderId } = event.params;
	const body = (await event.request.json().catch(() => ({}))) as {
		enabled?: boolean;
		name?: string;
	};

	const rows = await db.select().from(folders).where(eq(folders.id, folderId));
	if (!rows[0]) {
		return json({ message: 'Folder not found' }, { status: 404 });
	}

	const updates: Partial<typeof folders.$inferInsert> = {};
	if (typeof body.enabled === 'boolean') updates.enabled = body.enabled;
	if (typeof body.name === 'string' && body.name.trim()) updates.name = body.name.trim();

	if (Object.keys(updates).length > 0) {
		await db.update(folders).set(updates).where(eq(folders.id, folderId));
	}

	const list = await getFoldersWithCounts();
	return json({ folders: list });
};

export const DELETE: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	await ensureDatabaseReady();

	const { folderId } = event.params;
	const rows = await db.select().from(folders).where(eq(folders.id, folderId));
	if (!rows[0]) {
		return json({ message: 'Folder not found' }, { status: 404 });
	}

	const folderMovies = await db.select().from(movies).where(eq(movies.folderId, folderId));
	await Promise.all(
		folderMovies.map((m) => deleteCachedImages(m.cachedPosterFile, m.cachedBackdropFile))
	);

	await db.delete(folders).where(eq(folders.id, folderId));
	const list = await getFoldersWithCounts();
	return json({ folders: list });
};
