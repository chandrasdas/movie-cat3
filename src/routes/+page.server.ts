import type { PageServerLoad } from './$types';
import { getFoldersWithCounts, getMoviesByStatus } from '#lib/server/movies';
import { getSettingsSummary } from '#lib/server/metadata';
import { getActiveProfile, listProfiles } from '#lib/server/profiles';
import { getLanAccessInfo, isLocalhostEvent } from '#lib/server/security';
import { getScanProgressState } from '#lib/server/scanner';

export const load: PageServerLoad = async (event) => {
	const isHost = isLocalhostEvent(event);
	const activeProfile = await getActiveProfile();
	const approvedMovies = await getMoviesByStatus(['approved'], {
		onlyEnabledFolders: true,
		includeLocalPaths: isHost,
		profileId: activeProfile.id
	});

	if (!isHost) {
		return {
			isHost: false,
			activeProfile,
			profiles: [],
			movies: approvedMovies,
			lanInfo: null,
			pendingCount: 0,
			queuedCount: 0,
			folders: [],
			settings: null,
			scanState: null
		};
	}

	const [queueItems, folders, settings, lanInfo, profileData] = await Promise.all([
		getMoviesByStatus(['pending', 'queued'], {
			onlyEnabledFolders: false,
			includeLocalPaths: true,
			profileId: activeProfile.id
		}),
		getFoldersWithCounts(activeProfile.id),
		getSettingsSummary(),
		getLanAccessInfo(event.url),
		listProfiles()
	]);

	return {
		isHost: true,
		activeProfile,
		profiles: profileData.profiles,
		movies: approvedMovies,
		lanInfo,
		pendingCount: queueItems.filter((m) => m.status === 'pending').length,
		queuedCount: queueItems.filter((m) => m.status === 'queued').length,
		folders,
		settings,
		scanState: getScanProgressState()
	};
};
