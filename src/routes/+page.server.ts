import type { PageServerLoad } from './$types';
import { getFoldersWithCounts, getMoviesByStatus } from '#lib/server/movies';
import { getSettingsSummary } from '#lib/server/metadata';
import { getLanAccessInfo, isLocalhostEvent } from '#lib/server/security';
import { getScanProgressState } from '#lib/server/scanner';

export const load: PageServerLoad = async (event) => {
	const isHost = isLocalhostEvent(event);
	const approvedMovies = await getMoviesByStatus(['approved'], {
		onlyEnabledFolders: true,
		includeLocalPaths: isHost
	});

	if (!isHost) {
		return {
			isHost: false,
			movies: approvedMovies,
			lanInfo: null,
			pendingCount: 0,
			queuedCount: 0,
			folders: [],
			settings: null,
			scanState: null
		};
	}

	const [queueItems, folders, settings, lanInfo] = await Promise.all([
		getMoviesByStatus(['pending', 'queued'], {
			onlyEnabledFolders: false,
			includeLocalPaths: true
		}),
		getFoldersWithCounts(),
		getSettingsSummary(),
		getLanAccessInfo(event.url)
	]);

	return {
		isHost: true,
		movies: approvedMovies,
		lanInfo,
		pendingCount: queueItems.filter((m) => m.status === 'pending').length,
		queuedCount: queueItems.filter((m) => m.status === 'queued').length,
		folders,
		settings,
		scanState: getScanProgressState()
	};
};
