import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exportLibraryBackup, importLibraryBackup, type BackupPayload } from '#lib/server/movies';
import { getActiveProfile, listProfiles } from '#lib/server/profiles';
import { getScanProgressState } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';

function slugifyName(name: string): string {
	return (
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 40) || 'profile'
	);
}

export const GET: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;

	const requestedProfileId = event.url.searchParams.get('profileId')?.trim() || undefined;
	try {
		const backup = await exportLibraryBackup(requestedProfileId);
		const dateTag = new Date().toISOString().slice(0, 10);
		const profileSlug = slugifyName(backup.profile.name);

		return new Response(JSON.stringify(backup, null, 2), {
			status: 200,
			headers: {
				'Content-Type': 'application/json; charset=utf-8',
				'Content-Disposition': `attachment; filename="moviecat-${profileSlug}-${dateTag}.json"`
			}
		});
	} catch (err) {
		return json(
			{ message: err instanceof Error ? err.message : 'Backup export failed.' },
			{ status: 404 }
		);
	}
};

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;

	let payload: BackupPayload;
	try {
		payload = (await event.request.json()) as BackupPayload;
	} catch {
		return json({ message: 'Invalid JSON file.' }, { status: 400 });
	}

	const modeParam = event.url.searchParams.get('mode');
	const mode: 'profile' | 'current' | undefined =
		modeParam === 'current' ? 'current' : modeParam === 'profile' ? 'profile' : undefined;

	if (mode !== 'current' && payload?.version === 2) {
		const scan = getScanProgressState();
		if (scan.isScanning || scan.isEnriching) {
			return json(
				{ message: 'Wait for the active scan or enrichment to finish before restoring a profile.' },
				{ status: 409 }
			);
		}
	}

	try {
		const summary = await importLibraryBackup(payload, { mode });
		const [activeProfile, profileData] = await Promise.all([getActiveProfile(), listProfiles()]);
		return json({
			ok: true,
			...summary,
			activeProfile,
			profiles: profileData.profiles
		});
	} catch (err) {
		return json(
			{ message: err instanceof Error ? err.message : 'Backup import failed.' },
			{ status: 400 }
		);
	}
};
