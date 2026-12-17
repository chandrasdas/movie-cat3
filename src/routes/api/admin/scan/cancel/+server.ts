import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { cancelLibraryScan, getScanProgressState } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';

export const POST: RequestHandler = (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;

	const res = cancelLibraryScan();
	return json({ ...res, state: getScanProgressState() });
};
