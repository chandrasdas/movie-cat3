import fs from 'node:fs/promises';
import path from 'node:path';

const DATA_ROOT = path.resolve(process.cwd(), 'data');
const CACHE_ROOT = path.join(DATA_ROOT, 'cache');
const POSTERS_DIR = path.join(CACHE_ROOT, 'posters');
const BACKDROPS_DIR = path.join(CACHE_ROOT, 'backdrops');

export async function ensureCacheDirs(): Promise<void> {
	await fs.mkdir(POSTERS_DIR, { recursive: true });
	await fs.mkdir(BACKDROPS_DIR, { recursive: true });
}

function guessExtension(contentType: string | null, url: string): string {
	const ct = (contentType ?? '').toLowerCase();
	if (ct.includes('png')) return '.png';
	if (ct.includes('webp')) return '.webp';
	if (ct.includes('gif')) return '.gif';
	if (ct.includes('jpeg') || ct.includes('jpg')) return '.jpg';

	const cleanUrl = url.split('?')[0].toLowerCase();
	if (cleanUrl.endsWith('.png')) return '.png';
	if (cleanUrl.endsWith('.webp')) return '.webp';
	if (cleanUrl.endsWith('.gif')) return '.gif';
	return '.jpg';
}

export function getCachedImagePath(kind: 'poster' | 'backdrop', filename: string): string {
	const safeName = path.basename(filename);
	const dir = kind === 'poster' ? POSTERS_DIR : BACKDROPS_DIR;
	return path.join(dir, safeName);
}

export async function downloadAndCacheImage(
	imageUrl: string,
	movieId: string,
	kind: 'poster' | 'backdrop' = 'poster'
): Promise<string | null> {
	if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) return null;

	try {
		await ensureCacheDirs();
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 12000);

		const res = await fetch(imageUrl, {
			signal: controller.signal,
			headers: {
				'User-Agent': 'MovieCatLocal/1.0 (Local Movie Catalog; offline image cacher)'
			}
		});
		clearTimeout(timeout);

		if (!res.ok) return null;
		const contentType = res.headers.get('content-type');
		if (contentType && !contentType.toLowerCase().startsWith('image/')) {
			return null;
		}

		const buffer = Buffer.from(await res.arrayBuffer());
		if (buffer.length < 256) return null;

		const ext = guessExtension(contentType, imageUrl);
		const filename = `${path.basename(movieId)}${ext}`;
		const destPath = getCachedImagePath(kind, filename);
		await fs.writeFile(destPath, buffer);
		return filename;
	} catch {
		return null;
	}
}

export async function deleteCachedImages(
	posterFile: string | null | undefined,
	backdropFile: string | null | undefined
): Promise<void> {
	const targets: string[] = [];
	if (posterFile) targets.push(getCachedImagePath('poster', posterFile));
	if (backdropFile) targets.push(getCachedImagePath('backdrop', backdropFile));

	await Promise.all(
		targets.map(async (target) => {
			try {
				await fs.unlink(target);
			} catch {
				// Ignore missing cache file
			}
		})
	);
}
