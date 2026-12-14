import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listProfiles, switchActiveProfile } from '#lib/server/profiles';
import { getScanProgressState } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;

	const scan = getScanProgressState();
	if (scan.isScanning || scan.isEnriching) {
		return json(
			{
				message:
					'Wait for the active library scan or enrichment to finish before switching profiles.'
			},
			{ status: 409 }
		);
	}

	const body = (await event.request.json().catch(() => ({}))) as { profileId?: string };
	const profileId = body.profileId?.trim();
	if (!profileId) {
		return json({ message: 'profileId is required.' }, { status: 400 });
	}

	const activeProfile = await switchActiveProfile(profileId);
	if (!activeProfile) {
		return json({ message: 'Profile not found.' }, { status: 404 });
	}

	const data = await listProfiles();
	return json({ activeProfile, ...data });
};
