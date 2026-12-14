import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { browseDirectories } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';

export const GET: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const targetPath = event.url.searchParams.get('path') ?? undefined;
	const includeFiles = event.url.searchParams.get('includeFiles') === '1';
	try {
		const result = await browseDirectories(targetPath, { includeFiles });
		return json(result);
	} catch (err) {
		return json(
			{ message: err instanceof Error ? err.message : 'Unable to browse directory.' },
			{ status: 400 }
		);
	}
};
