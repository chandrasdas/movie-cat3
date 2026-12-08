import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getScanProgressState } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';

export const GET: RequestHandler = (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	return json(getScanProgressState());
};
