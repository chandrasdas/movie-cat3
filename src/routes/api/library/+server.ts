import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getMoviesByStatus } from '#lib/server/movies';
import { getLanAccessInfo, isLocalhostEvent } from '#lib/server/security';

export const GET: RequestHandler = async (event) => {
	const isHost = isLocalhostEvent(event);
	const approvedMovies = await getMoviesByStatus(['approved'], {
		onlyEnabledFolders: true,
		includeLocalPaths: isHost
	});

	let pendingCount = 0;
	let queuedCount = 0;
	let lanInfo = null;

	if (isHost) {
		const queueMovies = await getMoviesByStatus(['pending', 'queued'], {
			onlyEnabledFolders: false,
			includeLocalPaths: true
		});
		pendingCount = queueMovies.filter((m) => m.status === 'pending').length;
		queuedCount = queueMovies.filter((m) => m.status === 'queued').length;
		lanInfo = await getLanAccessInfo(event.url);
	}

	return json({
		isHost,
		movies: approvedMovies,
		pendingCount,
		queuedCount,
		lanInfo
	});
};
