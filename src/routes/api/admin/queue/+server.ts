import { eq } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { movies } from '#lib/server/db/schema';
import { getMoviesByStatus } from '#lib/server/movies';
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
		action?: 'accept_all' | 'queue_all';
	};

	if (body.action === 'accept_all') {
		const now = Date.now();
		await db
			.update(movies)
			.set({
				status: 'approved',
				approvedAt: now,
				updatedAt: now
			})
			.where(eq(movies.status, 'pending'));
	} else if (body.action === 'queue_all') {
		await db
			.update(movies)
			.set({
				status: 'queued',
				updatedAt: Date.now()
			})
			.where(eq(movies.status, 'pending'));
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
