import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { openNativeFolderPicker } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const selectedPath = await openNativeFolderPicker();
	return json({ path: selectedPath });
};
