import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { movieFiles, movies } from '#lib/server/db/schema';
import { buildWindowsExplorerInvocation } from '#lib/server/reveal';
import { forbidIfRemote } from '#lib/server/security';

function spawnIgnoreExit(
	command: string,
	args: string[],
	options?: { windowsVerbatimArguments?: boolean }
) {
	const child = execFile(command, args, {
		windowsVerbatimArguments: options?.windowsVerbatimArguments
	});
	child.on('error', () => {
		// Explorer may exit early or non-zero on handoff
	});
}

async function findExistingFile(paths: string[]): Promise<string | null> {
	for (const candidate of paths) {
		try {
			const stat = await fs.stat(candidate);
			if (stat.isFile()) return candidate;
		} catch {
			// Try next file
		}
	}
	return null;
}

export const POST: RequestHandler = async (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;
	await ensureDatabaseReady();

	const { movieId } = event.params;
	const rows = await db.select().from(movies).where(eq(movies.id, movieId));
	const movie = rows[0];
	if (!movie) {
		return json({ message: 'Movie not found' }, { status: 404 });
	}

	const files = await db.select().from(movieFiles).where(eq(movieFiles.movieId, movieId));
	const sortedFiles = [...files].sort((a, b) => a.partIndex - b.partIndex);

	if (process.platform === 'win32') {
		const winFiles = sortedFiles.map((f) => path.win32.normalize(f.filePath));
		const existingFile = await findExistingFile(winFiles);
		if (existingFile) {
			const inv = buildWindowsExplorerInvocation(existingFile, 'select-file');
			spawnIgnoreExit('explorer.exe', inv.args, {
				windowsVerbatimArguments: inv.windowsVerbatimArguments
			});
			return json({ ok: true });
		}

		const winFolder = path.win32.normalize(movie.localFolderPath);
		try {
			const stat = await fs.stat(winFolder);
			if (!stat.isDirectory()) {
				return json({ message: 'Movie folder is not accessible on disk.' }, { status: 404 });
			}
		} catch {
			return json(
				{ message: 'Movie folder not found on disk (drive disconnected?).' },
				{ status: 404 }
			);
		}

		const inv = buildWindowsExplorerInvocation(winFolder, 'open-folder');
		spawnIgnoreExit('explorer.exe', inv.args, {
			windowsVerbatimArguments: inv.windowsVerbatimArguments
		});
		return json({ ok: true });
	}

	const existingFile = await findExistingFile(sortedFiles.map((f) => f.filePath));

	if (process.platform === 'darwin') {
		spawnIgnoreExit('open', [
			existingFile ? '-R' : movie.localFolderPath,
			...(existingFile ? [existingFile] : [])
		]);
		return json({ ok: true });
	}

	spawnIgnoreExit('xdg-open', [movie.localFolderPath]);
	return json({ ok: true });
};
