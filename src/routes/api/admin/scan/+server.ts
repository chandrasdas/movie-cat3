import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getScanProgressState, startLibraryScan } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const body = (await event.request.json().catch(() => ({}))) as {
		folderIds?: string[];
	};

	const result = await startLibraryScan(body.folderIds);
	if (!result.started) {
		return json({ message: result.reason ?? 'Could not start scan.' }, { status: 409 });
	}

	return json({ started: true, state: getScanProgressState() });
};
