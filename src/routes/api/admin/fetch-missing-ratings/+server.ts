import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getScanProgressState, startFetchMissingRatings } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const result = await startFetchMissingRatings();
	if (!result.started) {
		return json({ message: result.reason ?? 'Could not fetch missing ratings.' }, { status: 400 });
	}
	return json({ started: true, count: result.count, state: getScanProgressState() });
};
