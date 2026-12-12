import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db, ensureDatabaseReady } from '#lib/server/db';
import { folders, movieFiles, movies } from '#lib/server/db/schema';
import { parseByteRangeHeader } from '#lib/server/range';
import { isLocalhostEvent } from '#lib/server/security';

const VIDEO_MIME_TYPES: Record<string, string> = {
	'.mp4': 'video/mp4',
	'.m4v': 'video/mp4',
	'.webm': 'video/webm',
	'.mkv': 'video/x-matroska',
	'.avi': 'video/x-msvideo',
	'.mov': 'video/quicktime',
	'.wmv': 'video/x-ms-wmv',
	'.flv': 'video/x-flv'
};

function nodeStreamToWebStream(nodeStream: fsSync.ReadStream): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			nodeStream.on('data', (chunk) => {
				controller.enqueue(typeof chunk === 'string' ? Buffer.from(chunk) : new Uint8Array(chunk));
			});
			nodeStream.on('end', () => {
				try {
					controller.close();
				} catch {
					// Already closed
				}
			});
			nodeStream.on('error', (err) => {
				try {
					controller.error(err);
				} catch {
					// Already errored
				}
			});
		},
		cancel() {
			nodeStream.destroy();
		}
	});
}

async function handleStreamRequest(
	event: Parameters<RequestHandler>[0],
	isHead: boolean
): Promise<Response> {
	const { movieId, fileId } = event.params;
	await ensureDatabaseReady();

	const movieRows = await db.select().from(movies).where(eq(movies.id, movieId));
	const movie = movieRows[0];
	if (!movie) {
		return new Response('Movie not found', { status: 404 });
	}

	const isHost = isLocalhostEvent(event);
	if (!isHost) {
		if (movie.status !== 'approved') {
			return new Response('Forbidden', { status: 403 });
		}
		const folderRows = await db.select().from(folders).where(eq(folders.id, movie.folderId));
		if (!folderRows[0]?.enabled) {
			return new Response('Not available', { status: 404 });
		}
	}

	const fileRows = await db
		.select()
		.from(movieFiles)
		.where(and(eq(movieFiles.id, fileId), eq(movieFiles.movieId, movieId)));
	const fileRow = fileRows[0];
	if (!fileRow) {
		return new Response('Video file not found', { status: 404 });
	}

	let stat: Awaited<ReturnType<typeof fs.stat>>;
	try {
		stat = await fs.stat(fileRow.filePath);
		if (!stat.isFile()) {
			return new Response('Video file is missing on disk', { status: 404 });
		}
	} catch {
		return new Response('Video file is missing on disk', { status: 404 });
	}

	const fileSize = stat.size;
	const safeName = fileRow.fileName.replace(/["\\\r\n]/g, '_');

	if (!isHead && event.url.searchParams.get('playlist') === 'm3u') {
		const safeTitle = `${movie.title}${movie.year ? ` (${movie.year})` : ''} - ${safeName}`.replace(
			/[\r\n]/g,
			' '
		);
		const streamUrl = `${event.url.origin}/api/stream/${movie.id}/${fileRow.id}`;
		const playlistBase = safeName.replace(/\.[^.]+$/, '') || 'movie';
		const m3uBody = `#EXTM3U\n#EXTINF:-1,${safeTitle}\n${streamUrl}\n`;
		return new Response(m3uBody, {
			status: 200,
			headers: {
				'Content-Type': 'audio/x-mpegurl; charset=utf-8',
				'Content-Disposition': `attachment; filename="${playlistBase}.m3u"`,
				'Cache-Control': 'no-store'
			}
		});
	}

	const contentType =
		VIDEO_MIME_TYPES[fileRow.extension.toLowerCase()] ?? 'application/octet-stream';
	const download = event.url.searchParams.get('download') === '1';

	const baseHeaders: Record<string, string> = {
		'Content-Type': contentType,
		'Accept-Ranges': 'bytes',
		'Cache-Control': 'no-store'
	};

	if (download) {
		baseHeaders['Content-Disposition'] = `attachment; filename="${safeName}"`;
	} else {
		baseHeaders['Content-Disposition'] = `inline; filename="${safeName}"`;
	}

	const rangeHeader = event.request.headers.get('range');
	if (rangeHeader) {
		const parsed = parseByteRangeHeader(rangeHeader, fileSize);
		if (parsed === 'unsatisfiable') {
			return new Response(null, {
				status: 416,
				headers: {
					'Content-Range': `bytes */${fileSize}`
				}
			});
		}

		if (parsed) {
			const chunkSize = parsed.end - parsed.start + 1;
			const headers = {
				...baseHeaders,
				'Content-Range': `bytes ${parsed.start}-${parsed.end}/${fileSize}`,
				'Content-Length': String(chunkSize)
			};

			if (isHead) {
				return new Response(null, { status: 206, headers });
			}

			const stream = fsSync.createReadStream(fileRow.filePath, {
				start: parsed.start,
				end: parsed.end
			});
			return new Response(nodeStreamToWebStream(stream), {
				status: 206,
				headers
			});
		}
	}

	const headers = {
		...baseHeaders,
		'Content-Length': String(fileSize)
	};

	if (isHead) {
		return new Response(null, { status: 200, headers });
	}

	const stream = fsSync.createReadStream(fileRow.filePath);
	return new Response(nodeStreamToWebStream(stream), {
		status: 200,
		headers
	});
}

export const GET: RequestHandler = (event) => handleStreamRequest(event, false);
export const HEAD: RequestHandler = (event) => handleStreamRequest(event, true);
