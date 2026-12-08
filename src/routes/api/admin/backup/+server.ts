import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exportLibraryBackup, importLibraryBackup, type BackupPayload } from '#lib/server/movies';
import { forbidIfRemote } from '#lib/server/security';

export const GET: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const backup = await exportLibraryBackup();
	const dateTag = new Date().toISOString().slice(0, 10);

	return new Response(JSON.stringify(backup, null, 2), {
		status: 200,
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			'Content-Disposition': `attachment; filename="moviecat-backup-${dateTag}.json"`
		}
	});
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

	try {
		const summary = await importLibraryBackup(payload);
		return json({ ok: true, ...summary });
	} catch (err) {
		return json(
			{ message: err instanceof Error ? err.message : 'Backup import failed.' },
			{ status: 400 }
		);
	}
};
