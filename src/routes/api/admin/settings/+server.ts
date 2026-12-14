import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clearOmdbRateLimit, getSettingsSummary, setSetting } from '#lib/server/metadata';
import { getActiveProfileId, updateProfile } from '#lib/server/profiles';
import { forbidIfRemote } from '#lib/server/security';

export const GET: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const summary = await getSettingsSummary();
	return json(summary);
};

export const PATCH: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const body = (await event.request.json().catch(() => ({}))) as {
		omdbApiKey?: string;
		clearOmdbRateLimit?: boolean;
	};

	if (typeof body.omdbApiKey === 'string') {
		const trimmed = body.omdbApiKey.trim();
		const activeProfileId = await getActiveProfileId();
		await updateProfile(activeProfileId, { omdbApiKey: trimmed || null });
		await setSetting('omdbApiKey', trimmed);
		await clearOmdbRateLimit();
	}

	if (body.clearOmdbRateLimit) {
		await clearOmdbRateLimit();
	}

	const summary = await getSettingsSummary();
	return json(summary);
};
