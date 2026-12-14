import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getMoviesByStatus } from '#lib/server/movies';
import { getActiveProfile, listProfiles } from '#lib/server/profiles';
import { getLanAccessInfo, isLocalhostEvent } from '#lib/server/security';

export const GET: RequestHandler = async (event) => {
	const isHost = isLocalhostEvent(event);
	const activeProfile = await getActiveProfile();
	const approvedMovies = await getMoviesByStatus(['approved'], {
		onlyEnabledFolders: true,
		includeLocalPaths: isHost,
		profileId: activeProfile.id
	});

	let pendingCount = 0;
	let queuedCount = 0;
	let lanInfo = null;
	let profiles = undefined;

	if (isHost) {
		const [queueMovies, lan, profileData] = await Promise.all([
			getMoviesByStatus(['pending', 'queued'], {
				onlyEnabledFolders: false,
				includeLocalPaths: true,
				profileId: activeProfile.id
			}),
			getLanAccessInfo(event.url),
			listProfiles()
		]);
		pendingCount = queueMovies.filter((m) => m.status === 'pending').length;
		queuedCount = queueMovies.filter((m) => m.status === 'queued').length;
		lanInfo = lan;
		profiles = profileData.profiles;
	}

	return json({
		isHost,
		activeProfile,
		profiles,
		movies: approvedMovies,
		pendingCount,
		queuedCount,
		lanInfo
	});
};
