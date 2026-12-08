import type { RequestHandler } from './$types';
import { getScanProgressState, scanEmitter } from '#lib/server/scanner';
import { forbidIfRemote } from '#lib/server/security';
import type { ScanProgressState } from '#lib/shared/types';

export const GET: RequestHandler = (event) => {
	const denied = forbidIfRemote(event);
	if (denied) return denied;

	const encoder = new TextEncoder();
	let cleanup: (() => void) | null = null;

	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			const send = (state: ScanProgressState) => {
				try {
					controller.enqueue(encoder.encode(`data: ${JSON.stringify(state)}\n\n`));
				} catch {
					// Stream closed
				}
			};

			send(getScanProgressState());

			const onProgress = (state: ScanProgressState) => send(state);
			scanEmitter.on('progress', onProgress);

			const heartbeat = setInterval(() => {
				try {
					controller.enqueue(encoder.encode(': keepalive\n\n'));
				} catch {
					// Stream closed
				}
			}, 15000);

			cleanup = () => {
				clearInterval(heartbeat);
				scanEmitter.off('progress', onProgress);
			};
		},
		cancel() {
			cleanup?.();
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache',
			Connection: 'keep-alive'
		}
	});
};
