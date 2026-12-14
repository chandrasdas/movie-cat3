import { and, eq, inArray } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { movies } from '#lib/server/db/schema';
import { deleteCachedImages } from '#lib/server/cache';
import { getMoviesByStatus } from '#lib/server/movies';
import { getActiveProfileId } from '#lib/server/profiles';
import { forbidIfRemote } from '#lib/server/security';

export const GET: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const items = await getMoviesByStatus(['pending', 'queued'], {
		onlyEnabledFolders: false,
		includeLocalPaths: true
	});

	return json({
		pending: items.filter((m) => m.status === 'pending'),
		queued: items.filter((m) => m.status === 'queued')
	});
};

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	await ensureDatabaseReady();

	const body = (await event.request.json().catch(() => ({}))) as {
		action?: 'accept_all' | 'queue_all' | 'accept_selected' | 'queue_selected' | 'delete_selected';
		movieIds?: string[];
	};

	const activeProfileId = await getActiveProfileId();
	const targetIds = Array.isArray(body.movieIds)
		? body.movieIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
		: [];

	if (body.action === 'accept_all') {
		const now = Date.now();
		await db
			.update(movies)
			.set({
				status: 'approved',
				approvedAt: now,
				updatedAt: now
			})
			.where(and(eq(movies.profileId, activeProfileId), eq(movies.status, 'pending')));
	} else if (body.action === 'queue_all') {
		await db
			.update(movies)
			.set({
				status: 'queued',
				updatedAt: Date.now()
			})
			.where(and(eq(movies.profileId, activeProfileId), eq(movies.status, 'pending')));
	} else if (body.action === 'accept_selected') {
		if (targetIds.length === 0) {
			return json({ message: 'Select at least one movie.' }, { status: 400 });
		}
		const now = Date.now();
		await db
			.update(movies)
			.set({
				status: 'approved',
				approvedAt: now,
				updatedAt: now
			})
			.where(
				and(
					eq(movies.profileId, activeProfileId),
					inArray(movies.status, ['pending', 'queued']),
					inArray(movies.id, targetIds)
				)
			);
	} else if (body.action === 'queue_selected') {
		if (targetIds.length === 0) {
			return json({ message: 'Select at least one movie.' }, { status: 400 });
		}
		await db
			.update(movies)
			.set({
				status: 'queued',
				updatedAt: Date.now()
			})
			.where(
				and(
					eq(movies.profileId, activeProfileId),
					eq(movies.status, 'pending'),
					inArray(movies.id, targetIds)
				)
			);
	} else if (body.action === 'delete_selected') {
		if (targetIds.length === 0) {
			return json({ message: 'Select at least one movie.' }, { status: 400 });
		}
		const toDelete = await db
			.select()
			.from(movies)
			.where(
				and(
					eq(movies.profileId, activeProfileId),
					inArray(movies.status, ['pending', 'queued']),
					inArray(movies.id, targetIds)
				)
			);
		await Promise.all(
			toDelete.map((m) => deleteCachedImages(m.cachedPosterFile, m.cachedBackdropFile))
		);
		if (toDelete.length > 0) {
			await db.delete(movies).where(
				and(
					eq(movies.profileId, activeProfileId),
					inArray(
						movies.id,
						toDelete.map((m) => m.id)
					)
				)
			);
		}
	} else {
		return json({ message: 'Invalid queue bulk action.' }, { status: 400 });
	}

	const items = await getMoviesByStatus(['pending', 'queued'], {
		onlyEnabledFolders: false,
		includeLocalPaths: true
	});
	return json({
		pending: items.filter((m) => m.status === 'pending'),
		queued: items.filter((m) => m.status === 'queued')
	});
};
