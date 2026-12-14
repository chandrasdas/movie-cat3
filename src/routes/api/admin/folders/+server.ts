import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { folders } from '#lib/server/db/schema';
import { getFoldersWithCounts } from '#lib/server/movies';
import { getActiveProfileId } from '#lib/server/profiles';
import { forbidIfRemote } from '#lib/server/security';

export const GET: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	const list = await getFoldersWithCounts();
	return json({ folders: list });
};

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	await ensureDatabaseReady();

	const body = (await event.request.json().catch(() => ({}))) as {
		path?: string;
		name?: string;
	};

	const rawPath = (body.path ?? '').trim();
	if (!rawPath) {
		return json({ message: 'Folder path is required.' }, { status: 400 });
	}

	const resolved = path.resolve(rawPath);
	try {
		const stat = await fs.stat(resolved);
		if (!stat.isDirectory()) {
			return json({ message: 'Selected path is not a directory.' }, { status: 400 });
		}
	} catch {
		return json(
			{ message: `Directory does not exist or is unreadable: ${resolved}` },
			{ status: 400 }
		);
	}

	const activeProfileId = await getActiveProfileId();
	const existing = await db
		.select()
		.from(folders)
		.where(and(eq(folders.profileId, activeProfileId), eq(folders.path, resolved)));
	if (existing[0]) {
		return json({ message: 'This folder is already added to Library Sources.' }, { status: 409 });
	}

	const name = (body.name ?? '').trim() || path.basename(resolved) || resolved;
	const newId = crypto.randomUUID();
	await db.insert(folders).values({
		id: newId,
		profileId: activeProfileId,
		name,
		path: resolved,
		enabled: true,
		createdAt: Date.now()
	});

	const list = await getFoldersWithCounts();
	return json({ folderId: newId, folders: list }, { status: 201 });
};
