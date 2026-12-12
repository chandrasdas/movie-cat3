import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { movieFiles, movies } from '#lib/server/db/schema';
import { buildWindowsOpenAsFallbackInvocation } from '#lib/server/reveal';
import { forbidIfRemote } from '#lib/server/security';

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	await ensureDatabaseReady();

	const { movieId } = event.params;
	const movieRows = await db.select().from(movies).where(eq(movies.id, movieId));
	const movie = movieRows[0];
	if (!movie) {
		return json({ message: 'Movie not found' }, { status: 404 });
	}

	let requestedFileId: string | null = null;
	try {
		const body = (await event.request.json()) as { fileId?: unknown };
		if (typeof body?.fileId === 'string' && body.fileId.trim()) {
			requestedFileId = body.fileId.trim();
		}
	} catch {
		// Body optional; fall back to primary file
	}

	const fileRows = requestedFileId
		? await db
				.select()
				.from(movieFiles)
				.where(and(eq(movieFiles.id, requestedFileId), eq(movieFiles.movieId, movieId)))
		: await db.select().from(movieFiles).where(eq(movieFiles.movieId, movieId));

	const sorted = [...fileRows].sort((a, b) => a.partIndex - b.partIndex);
	const targetFile = sorted[0];
	if (!targetFile) {
		return json({ message: 'Video file not found' }, { status: 404 });
	}

	const resolvedPath =
		process.platform === 'win32' ? path.win32.normalize(targetFile.filePath) : targetFile.filePath;

	try {
		const stat = await fs.stat(resolvedPath);
		if (!stat.isFile()) {
			return json({ message: 'Video file is missing on disk' }, { status: 404 });
		}
	} catch {
		return json(
			{ message: 'Video file is missing on disk (drive disconnected?)' },
			{ status: 404 }
		);
	}

	if (process.platform === 'win32') {
		const cleanPath = resolvedPath.replace(/"/g, '');
		const child = execFile('OpenWith.exe', [cleanPath]);
		child.on('error', () => {
			const fallback = buildWindowsOpenAsFallbackInvocation(cleanPath);
			const fbChild = execFile('rundll32.exe', fallback.args, {
				windowsVerbatimArguments: fallback.windowsVerbatimArguments
			});
			fbChild.on('error', () => {
				// Ignore launcher error after handoff
			});
		});
		return json({ ok: true });
	}

	if (process.platform === 'darwin') {
		const child = execFile('open', [resolvedPath]);
		child.on('error', () => {});
		return json({ ok: true });
	}

	const child = execFile('xdg-open', [resolvedPath]);
	child.on('error', () => {});
	return json({ ok: true });
};
