import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createProfile, listProfiles, switchActiveProfile } from '#lib/server/profiles';
import { getScanProgressState } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';
import type {
	DarkSubTheme,
	LightSubTheme,
	SortOption,
	ThemeMode,
	ViewMode
} from '#lib/shared/types';

export const GET: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const data = await listProfiles();
	return json(data);
};

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;

	const body = (await event.request.json().catch(() => ({}))) as {
		name?: string;
		avatarDataUrl?: string | null;
		themeMode?: ThemeMode;
		lightTheme?: LightSubTheme;
		darkTheme?: DarkSubTheme;
		sortBy?: SortOption;
		viewMode?: ViewMode;
		switchTo?: boolean;
	};

	if (body.switchTo) {
		const scan = getScanProgressState();
		if (scan.isScanning || scan.isEnriching) {
			return json(
				{ message: 'Cannot switch profiles while a library scan or enrichment is running.' },
				{ status: 409 }
			);
		}
	}

	try {
		const created = await createProfile({
			name: body.name ?? '',
			avatarDataUrl: body.avatarDataUrl,
			themeMode: body.themeMode,
			lightTheme: body.lightTheme,
			darkTheme: body.darkTheme,
			sortBy: body.sortBy,
			viewMode: body.viewMode
		});

		if (body.switchTo) {
			await switchActiveProfile(created.id);
		}

		const data = await listProfiles();
		return json({ profile: created, ...data }, { status: 201 });
	} catch (err) {
		return json(
			{ message: err instanceof Error ? err.message : 'Could not create profile.' },
			{ status: 400 }
		);
	}
};
