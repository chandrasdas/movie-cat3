import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { searchAllProviders } from '#lib/server/metadata';
import { forbidIfRemote } from '#lib/server/security';

export const GET: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;

	const title = (event.url.searchParams.get('title') ?? '').trim();
	const yearRaw = event.url.searchParams.get('year');
	const year = yearRaw ? Number.parseInt(yearRaw, 10) : null;

	if (!title) {
		return json({ message: 'Search title is required.' }, { status: 400 });
	}

	const { results, omdbRateLimited } = await searchAllProviders(
		title,
		year && Number.isFinite(year) ? year : null
	);

	return json({ results, omdbRateLimited });
};
