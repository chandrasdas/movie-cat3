import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deleteProfile, listProfiles, updateProfile } from '#lib/server/profiles';
import { getScanProgressState } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';
import type {
	DarkSubTheme,
	LightSubTheme,
	SortOption,
	ThemeMode,
	ViewMode
} from '#lib/shared/types';

export const PATCH: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;

	const { profileId } = event.params;
	const body = (await event.request.json().catch(() => ({}))) as {
		name?: string;
		avatarDataUrl?: string | null;
		themeMode?: ThemeMode;
		lightTheme?: LightSubTheme;
		darkTheme?: DarkSubTheme;
		sortBy?: SortOption;
		viewMode?: ViewMode;
		omdbApiKey?: string | null;
	};

	try {
		const updated = await updateProfile(profileId, body);
		if (!updated) {
			return json({ message: 'Profile not found.' }, { status: 404 });
		}
		const data = await listProfiles();
		return json({ profile: updated, ...data });
	} catch (err) {
		return json(
			{ message: err instanceof Error ? err.message : 'Could not update profile.' },
			{ status: 400 }
		);
	}
};

export const DELETE: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;

	const scan = getScanProgressState();
	if (scan.isScanning || scan.isEnriching) {
		return json(
			{ message: 'Cannot delete a profile while a library scan or enrichment is running.' },
			{ status: 409 }
		);
	}

	const { profileId } = event.params;
	const res = await deleteProfile(profileId);
	if (!res.deleted) {
		return json({ message: res.reason ?? 'Could not delete profile.' }, { status: 400 });
	}

	const data = await listProfiles();
	return json({ deleted: true, ...data });
};
